export type ProviderId = 'on-device' | 'guest' | 'groq' | 'gemini' | 'openrouter' | 'openai';

/** Text the person pointed at: a selection, or the readable text of the whole page. */
export interface TextSource {
  kind: 'selection' | 'page';
  text: string;
  pageTitle: string;
  pageUrl: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  /** JPEG data URL. Only ever on the first user message of a conversation. */
  image?: string;
  /** Only ever on the first user message of a conversation. */
  source?: TextSource;
}

export interface StreamRequest {
  system: string;
  messages: ChatMessage[];
  signal: AbortSignal;
  /** Marquee Free only: who is answering and how many free answers are left today. */
  onInfo?: (info: { provider: string; remaining: number }) => void;
}

/** Why a provider can or cannot take a request right now. */
export type Readiness =
  | { ready: true }
  | { ready: false; reason: 'no-key' | 'disabled' | 'unsupported' | 'needs-download' | 'no-vision' };

export interface Provider {
  id: ProviderId;
  label: string;
  /** Yields text deltas. Throws MarqueeError. */
  stream(req: StreamRequest): AsyncGenerator<string>;
}

/** Something the person asked about, handed from the background to the side panel. */
export type PendingAsk =
  | { id: string; at: number; kind: 'snip'; image: string; pageUrl: string; pageTitle: string }
  | { id: string; at: number; kind: 'text'; source: TextSource };

/** Cap on page or selection text sent to a model. Keeps requests inside free-tier limits. */
export const MAX_SOURCE_CHARS = 24_000;

/**
 * The text a provider actually receives for a message: the question, followed by the
 * selection or page text it refers to. Every provider uses this, so they all see the same thing.
 */
export function promptText(m: ChatMessage): string {
  if (!m.source) return m.text;
  const what = m.source.kind === 'page' ? 'The web page' : 'Text selected on the web page';
  const body = m.source.text.slice(0, MAX_SOURCE_CHARS);
  return `${m.text}\n\n${what} "${m.source.pageTitle}" (${m.source.pageUrl}):\n"""\n${body}\n"""`;
}

/** True when any message carries an image, so only image-capable providers can answer. */
export function needsVision(messages: ChatMessage[]): boolean {
  return messages.some((m) => m.image);
}
