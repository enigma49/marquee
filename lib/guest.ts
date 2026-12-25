import { browser } from 'wxt/browser';
import { MarqueeError, toMarqueeError, type ErrorCode } from './errors';
import { openAIDelta, toOpenAIMessages } from './providers/openai-compatible';
import { sseData, textChunks } from './sse';
import type { Provider, StreamRequest } from './types';

/**
 * Marquee Free: the guest backend (`worker/`). No key: a Turnstile check buys a 24 h session
 * token, and the server picks the model and counts the daily quota.
 *
 * Keep the default in step with `wxt.config.ts`, which grants the host permission for it.
 */
export const GUEST_API_URL: string = (import.meta.env.WXT_GUEST_API_URL as string | undefined) ?? 'http://localhost:8787';

export const GUEST_LABEL = 'Marquee Free';

const INSTALL_KEY = 'guestInstallId';
const SESSION_KEY = 'guestSession';
/** Don't start a request on a token about to expire mid-answer. */
const EXPIRY_MARGIN_MS = 5 * 60_000;

interface StoredSession {
  token: string;
  expiresAt: number;
}

/** What the server says before the answer starts: who answers, and how many free answers are left today. */
export interface GuestInfo {
  provider: string;
  remaining: number;
}

/** Solves Turnstile and returns its token. Needs a page with a DOM, so the side panel registers it. */
export type TurnstileSolver = (signal: AbortSignal) => Promise<string>;

let solver: TurnstileSolver | null = null;
let pendingSession: Promise<string> | null = null;

export function setTurnstileSolver(fn: TurnstileSolver | null): void {
  solver = fn;
}

export async function installId(): Promise<string> {
  const got = await browser.storage.local.get(INSTALL_KEY);
  const existing = got[INSTALL_KEY];
  if (typeof existing === 'string' && existing) return existing;
  const id = crypto.randomUUID();
  await browser.storage.local.set({ [INSTALL_KEY]: id });
  return id;
}

async function cachedToken(now: number): Promise<string | null> {
  const got = await browser.storage.local.get(SESSION_KEY);
  const s = got[SESSION_KEY] as StoredSession | undefined;
  return s && s.expiresAt - EXPIRY_MARGIN_MS > now ? s.token : null;
}

export async function forgetSession(): Promise<void> {
  await browser.storage.local.remove(SESSION_KEY);
}

const SERVER_CODES: Record<string, ErrorCode> = {
  'rate-limit': 'rate-limit',
  busy: 'server',
  server: 'server',
  invalid: 'bad-request',
  turnstile: 'server',
  forbidden: 'unsupported',
  auth: 'server',
};

/**
 * Turn a worker error into a MarqueeError. The worker's messages are already written for
 * people, so they are shown as they are; the code decides whether to fall back.
 */
export async function guestError(res: Response): Promise<MarqueeError> {
  let code: string | undefined;
  let message: string | undefined;
  try {
    const body = (await res.json()) as { error?: { code?: unknown; message?: unknown } };
    if (typeof body.error?.code === 'string') code = body.error.code;
    if (typeof body.error?.message === 'string') message = body.error.message;
  } catch {
    // not JSON: fall through to the status
  }
  const mapped: ErrorCode = (code && SERVER_CODES[code]) || (res.status === 429 ? 'rate-limit' : res.status >= 500 ? 'server' : 'bad-request');
  return new MarqueeError(mapped, message ?? `${GUEST_LABEL} had a problem (${res.status}). Try again.`, GUEST_LABEL);
}

async function newSession(signal: AbortSignal): Promise<string> {
  if (!solver) throw new MarqueeError('unsupported', `${GUEST_LABEL} can only start from the side panel.`, GUEST_LABEL);
  const turnstileToken = await solver(signal);
  const res = await fetch(`${GUEST_API_URL}/v1/session`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ turnstileToken, installId: await installId() }),
  });
  if (!res.ok) throw await guestError(res);
  const body = (await res.json()) as Partial<StoredSession>;
  if (typeof body.token !== 'string' || typeof body.expiresAt !== 'number') {
    throw new MarqueeError('server', `${GUEST_LABEL} sent an unreadable session.`, GUEST_LABEL);
  }
  await browser.storage.local.set({ [SESSION_KEY]: { token: body.token, expiresAt: body.expiresAt } });
  return body.token;
}

/** A valid session token: the cached one, or a new one through Turnstile. */
export async function sessionToken(signal: AbortSignal, now = Date.now()): Promise<string> {
  const cached = await cachedToken(now);
  if (cached) return cached;
  // One Turnstile run at a time, even if two answers start together.
  pendingSession ??= newSession(signal).finally(() => {
    pendingSession = null;
  });
  return pendingSession;
}

/** Reads the server's leading `{"marquee": …}` event; null for any other payload. */
export function guestInfo(payload: string): GuestInfo | null {
  if (!payload.startsWith('{"marquee"')) return null;
  try {
    const m = (JSON.parse(payload) as { marquee?: { provider?: unknown; remaining?: unknown } }).marquee;
    if (typeof m?.provider !== 'string' || typeof m.remaining !== 'number') return null;
    return { provider: m.provider, remaining: m.remaining };
  } catch {
    return null;
  }
}

/** "Marquee Free · via Gemini · 39 left today" */
export function guestLabel(info: GuestInfo | undefined): string {
  if (!info) return GUEST_LABEL;
  return `${GUEST_LABEL} · via ${info.provider} · ${info.remaining} left today`;
}

export const guest: Provider = {
  id: 'guest',
  label: GUEST_LABEL,
  async *stream({ system, messages, signal, onInfo }: StreamRequest) {
    const body = JSON.stringify({ messages: toOpenAIMessages(system, messages) });
    let res: Response | null = null;
    try {
      // A 401 means the token went stale on the server (secret rotated, clock skew): get a new one once.
      for (let attempt = 0; attempt < 2; attempt++) {
        const token = await sessionToken(signal);
        res = await fetch(`${GUEST_API_URL}/v1/chat/completions`, {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body,
        });
        if (res.status !== 401) break;
        await forgetSession();
      }
    } catch (err) {
      throw toMarqueeError(err, GUEST_LABEL);
    }
    if (!res) throw new MarqueeError('server', `${GUEST_LABEL} did not answer.`, GUEST_LABEL);
    if (!res.ok || !res.body) throw await guestError(res);

    try {
      for await (const payload of sseData(textChunks(res.body))) {
        const info = guestInfo(payload);
        if (info) {
          onInfo?.(info);
          continue;
        }
        const delta = openAIDelta(payload);
        if (delta === null) return;
        if (delta) yield delta;
      }
    } catch (err) {
      throw toMarqueeError(err, GUEST_LABEL);
    }
  },
};
