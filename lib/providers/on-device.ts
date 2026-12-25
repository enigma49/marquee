import { MarqueeError, toMarqueeError } from '../errors';
import { needsVision, promptText, type ChatMessage, type Provider, type Readiness } from '../types';

/*
 * Chrome's built-in Prompt API (Gemini Nano). It runs locally: no key, no cost, nothing
 * leaves the machine. Available only on supported hardware, after a one-time model download,
 * and image input depends on the Chrome version. So every call checks first and the router
 * falls back to a cloud provider when it is not ready.
 *
 * Typed loosely on purpose: the API is new and its TypeScript types are not in lib.dom yet.
 */

type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

interface LMContentPart {
  type: 'text' | 'image';
  value: string | Blob;
}
interface LMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | LMContentPart[];
}
interface LMSession {
  promptStreaming(input: LMMessage[], opts?: { signal?: AbortSignal }): ReadableStream<string>;
  destroy(): void;
}
interface LMCreateOptions {
  expectedInputs: Array<{ type: 'text' | 'image'; languages?: string[] }>;
  expectedOutputs: Array<{ type: 'text'; languages: string[] }>;
  initialPrompts?: LMMessage[];
  signal?: AbortSignal;
  monitor?: (m: EventTarget) => void;
}
interface LanguageModelStatic {
  availability(opts: Omit<LMCreateOptions, 'initialPrompts' | 'signal' | 'monitor'>): Promise<Availability>;
  create(opts: LMCreateOptions): Promise<LMSession>;
}

const TEXT_IO = {
  expectedInputs: [{ type: 'text' as const, languages: ['en'] }],
  expectedOutputs: [{ type: 'text' as const, languages: ['en'] }],
};
const IMAGE_IO = {
  ...TEXT_IO,
  expectedInputs: [...TEXT_IO.expectedInputs, { type: 'image' as const }],
};
const ioFor = (withImage: boolean) => (withImage ? IMAGE_IO : TEXT_IO);
const AVAILABILITY_TIMEOUT_MS = 2500;

function api(): LanguageModelStatic | undefined {
  return (globalThis as { LanguageModel?: LanguageModelStatic }).LanguageModel;
}

/** Whether the on-device model can answer now; `withImage` asks about image input too. */
export async function onDeviceReadiness(withImage = true): Promise<Readiness> {
  const lm = api();
  if (!lm) return { ready: false, reason: 'unsupported' };
  try {
    // availability() has been seen never to settle (headless Chrome, some managed devices).
    // Treat silence as "not available" so the panel can offer a key instead of hanging.
    const a = await Promise.race([
      lm.availability(ioFor(withImage)),
      new Promise<'unavailable'>((resolve) => setTimeout(() => resolve('unavailable'), AVAILABILITY_TIMEOUT_MS)),
    ]);
    if (a === 'available') return { ready: true };
    if (a === 'downloadable' || a === 'downloading') return { ready: false, reason: 'needs-download' };
    return { ready: false, reason: withImage ? 'no-vision' : 'unsupported' };
  } catch {
    // Older builds throw when image input is requested at all.
    return { ready: false, reason: withImage ? 'no-vision' : 'unsupported' };
  }
}

/**
 * Start (or join) the one-time model download. Must be called from a click:
 * Chrome requires a user gesture to begin downloading.
 */
export async function downloadOnDeviceModel(onProgress: (fraction: number) => void): Promise<void> {
  const lm = api();
  if (!lm) throw new MarqueeError('unsupported', 'This Chrome does not have the built-in AI.');
  const session = await lm.create({
    ...TEXT_IO,
    monitor(m) {
      m.addEventListener('downloadprogress', (e) => onProgress((e as ProgressEvent).loaded));
    },
  });
  session.destroy();
}

async function toLMMessage(m: ChatMessage): Promise<LMMessage> {
  if (!m.image) return { role: m.role, content: promptText(m) };
  const blob = await (await fetch(m.image)).blob();
  return {
    role: m.role,
    content: [
      { type: 'text', value: promptText(m) },
      { type: 'image', value: blob },
    ],
  };
}

/**
 * Chrome has shipped both behaviours: chunks that are the whole answer so far, and chunks
 * that are only the new text. Turn either into deltas.
 */
export function toDelta(sofar: string, chunk: string): string {
  return chunk.startsWith(sofar) && sofar.length > 0 ? chunk.slice(sofar.length) : chunk;
}

export const onDevice: Provider = {
  id: 'on-device',
  label: 'On device',
  async *stream({ system, messages, signal }) {
    const lm = api();
    if (!lm) throw new MarqueeError('unsupported', 'On-device AI is not available.', 'On device');

    const history = await Promise.all(messages.slice(0, -1).map(toLMMessage));
    const last = messages.at(-1);
    if (!last) return;

    let session: LMSession | undefined;
    try {
      session = await lm.create({
        ...ioFor(needsVision(messages)),
        signal,
        initialPrompts: [{ role: 'system', content: system }, ...history],
      });
      const reader = session.promptStreaming([await toLMMessage(last)], { signal }).getReader();
      let sofar = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        const delta = toDelta(sofar, value);
        sofar += delta;
        if (delta) yield delta;
      }
    } catch (err) {
      // A NotSupportedError here means this build can't take the image after all.
      if (err instanceof DOMException && err.name === 'NotSupportedError') {
        throw new MarqueeError('unsupported', 'The on-device model cannot read this image.', 'On device');
      }
      throw toMarqueeError(err, 'On device');
    } finally {
      session?.destroy();
    }
  },
};
