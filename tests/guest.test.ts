import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { MarqueeError } from '@/lib/errors';
import { GUEST_API_URL, guest, guestError, guestInfo, guestLabel, installId, setTurnstileSolver } from '@/lib/guest';
import { measureReadiness } from '@/lib/providers';
import { route, shouldFallBack } from '@/lib/router';
import { DEFAULT_SETTINGS, mergeSettings } from '@/lib/settings';

function sse(...payloads: string[]): Response {
  const body = payloads.map((p) => `data: ${p}\n\n`).join('');
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
}

function jsonRes(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const META = '{"marquee":{"provider":"Gemini","remaining":39}}';
const delta = (t: string) => JSON.stringify({ choices: [{ delta: { content: t } }] });

async function collect(gen: AsyncGenerator<string>): Promise<string> {
  let out = '';
  for await (const d of gen) out += d;
  return out;
}

const req = (onInfo?: (i: { provider: string; remaining: number }) => void) => ({
  system: 'sys',
  messages: [{ role: 'user' as const, text: 'hi' }],
  signal: new AbortController().signal,
  onInfo,
});

describe('guestInfo', () => {
  it('reads the leading meta event and ignores everything else', () => {
    expect(guestInfo(META)).toEqual({ provider: 'Gemini', remaining: 39 });
    expect(guestInfo(delta('x'))).toBeNull();
    expect(guestInfo('[DONE]')).toBeNull();
    expect(guestInfo('{"marquee":{"provider":1}}')).toBeNull();
  });

  it('labels the answer with the provider and what is left', () => {
    expect(guestLabel({ provider: 'Groq', remaining: 3 })).toBe('Marquee Free · via Groq · 3 left today');
    expect(guestLabel(undefined)).toBe('Marquee Free');
  });
});

describe('guestError', () => {
  it('keeps the server’s wording and maps codes so used-up and busy fall back', async () => {
    const used = await guestError(jsonRes(429, { error: { code: 'rate-limit', message: 'You’ve used today’s free answers.' } }));
    expect(used.code).toBe('rate-limit');
    expect(used.message).toBe('You’ve used today’s free answers.');
    expect(shouldFallBack(used)).toBe(true);

    const busy = await guestError(jsonRes(503, { error: { code: 'busy', message: 'All busy.' } }));
    expect(busy.code).toBe('server');
    expect(shouldFallBack(busy)).toBe(true);

    const invalid = await guestError(jsonRes(400, { error: { code: 'invalid', message: 'Too big.' } }));
    expect(invalid.code).toBe('bad-request');
    expect(shouldFallBack(invalid)).toBe(false);
  });

  it('falls back to the status when the body is not JSON', async () => {
    const err = await guestError(new Response('Bad gateway', { status: 502 }));
    expect(err.code).toBe('server');
  });
});

describe('guest provider', () => {
  let solver: ReturnType<typeof vi.fn<(s: AbortSignal) => Promise<string>>>;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fakeBrowser.reset();
    solver = vi.fn(async () => 'turnstile-token');
    setTurnstileSolver(solver);
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setTurnstileSolver(null);
  });

  const session = (token: string) => jsonRes(200, { token, expiresAt: Date.now() + 24 * 3600_000 });

  it('gets a session through Turnstile, streams the answer and reports the meta event', async () => {
    fetchMock.mockResolvedValueOnce(session('tok-1')).mockResolvedValueOnce(sse(META, delta('Hel'), delta('lo'), '[DONE]'));
    const onInfo = vi.fn();

    expect(await collect(guest.stream(req(onInfo)))).toBe('Hello');
    expect(onInfo).toHaveBeenCalledWith({ provider: 'Gemini', remaining: 39 });

    const [sessionUrl, sessionInit] = fetchMock.mock.calls[0]!;
    expect(sessionUrl).toBe(`${GUEST_API_URL}/v1/session`);
    expect(JSON.parse(sessionInit.body)).toEqual({ turnstileToken: 'turnstile-token', installId: await installId() });

    const [chatUrl, chatInit] = fetchMock.mock.calls[1]!;
    expect(chatUrl).toBe(`${GUEST_API_URL}/v1/chat/completions`);
    expect(chatInit.headers.Authorization).toBe('Bearer tok-1');
    // Messages only: the server picks the model, token limit and temperature.
    expect(Object.keys(JSON.parse(chatInit.body))).toEqual(['messages']);
  });

  it('reuses the session for the next answer instead of running Turnstile again', async () => {
    fetchMock
      .mockResolvedValueOnce(session('tok-1'))
      .mockResolvedValueOnce(sse(delta('a'), '[DONE]'))
      .mockResolvedValueOnce(sse(delta('b'), '[DONE]'));
    await collect(guest.stream(req()));
    await collect(guest.stream(req()));
    expect(solver).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[2]![1].headers.Authorization).toBe('Bearer tok-1');
  });

  it('on a 401 drops the token, gets a new session and retries once', async () => {
    fetchMock
      .mockResolvedValueOnce(session('stale'))
      .mockResolvedValueOnce(jsonRes(401, { error: { code: 'auth', message: 'Session expired.' } }))
      .mockResolvedValueOnce(session('fresh'))
      .mockResolvedValueOnce(sse(delta('ok'), '[DONE]'));
    expect(await collect(guest.stream(req()))).toBe('ok');
    expect(solver).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[3]![1].headers.Authorization).toBe('Bearer fresh');
  });

  it('gives up after the second 401', async () => {
    fetchMock
      .mockResolvedValueOnce(session('a'))
      .mockResolvedValueOnce(jsonRes(401, { error: { code: 'auth', message: 'Session expired.' } }))
      .mockResolvedValueOnce(session('b'))
      .mockResolvedValueOnce(jsonRes(401, { error: { code: 'auth', message: 'Session expired.' } }));
    await expect(collect(guest.stream(req()))).rejects.toBeInstanceOf(MarqueeError);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('keeps the same install id across answers', async () => {
    expect(await installId()).toBe(await installId());
    expect(await installId()).toMatch(/^[A-Za-z0-9-]{8,64}$/);
  });

  it('cannot start a session without a page to run Turnstile in', async () => {
    setTurnstileSolver(null);
    await expect(collect(guest.stream(req()))).rejects.toMatchObject({ code: 'unsupported' });
  });
});

describe('routing with Marquee Free', () => {
  beforeEach(() => fakeBrowser.reset());

  it('answers with Marquee Free when there is no on-device model and no key', async () => {
    const s = { ...DEFAULT_SETTINGS, onDeviceEnabled: false };
    expect(route(s.order, await measureReadiness(s, true)).chosen).toBe('guest');
  });

  it('uses the person’s own key before the shared free quota', async () => {
    const s = { ...DEFAULT_SETTINGS, onDeviceEnabled: false, keys: { ...DEFAULT_SETTINGS.keys, groq: 'k' } };
    const { chosen, fallbacks } = route(s.order, await measureReadiness(s, true));
    expect(chosen).toBe('groq');
    expect(fallbacks).toEqual(['guest']);
  });

  it('moves a saved retired Gemini default to the alias, but keeps a model the person typed', () => {
    expect(mergeSettings({ models: { ...DEFAULT_SETTINGS.models, gemini: 'gemini-2.5-flash' } }).models.gemini).toBe('gemini-3.5-flash-lite');
    expect(mergeSettings({ models: { ...DEFAULT_SETTINGS.models, gemini: 'gemini-3.5-flash' } }).models.gemini).toBe('gemini-3.5-flash');
  });

  it('adds Marquee Free, switched on, to settings saved before it existed', () => {
    const s = mergeSettings({ order: ['gemini', 'on-device', 'groq', 'openrouter', 'openai'] });
    expect(s.order.at(-1)).toBe('guest');
    expect(s.guestEnabled).toBe(true);
    expect(s.selectionButton).toBe(true);
    expect(mergeSettings({ selectionButton: false }).selectionButton).toBe(false);
  });
});
