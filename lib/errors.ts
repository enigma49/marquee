export type ErrorCode =
  | 'no-provider'
  | 'auth'
  | 'rate-limit'
  | 'quota'
  | 'too-large'
  | 'bad-request'
  | 'server'
  | 'network'
  | 'aborted'
  | 'unsupported';

/** One error type for every provider, so the UI never parses provider wording. */
export class MarqueeError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly provider?: string,
  ) {
    super(message);
    this.name = 'MarqueeError';
  }
}

/** Map an HTTP failure to a code from the status first; the body text is only a hint. */
export function errorFromHttp(provider: string, status: number, bodyText: string): MarqueeError {
  const detail = extractMessage(bodyText);
  const suffix = detail ? ` (${detail})` : '';
  if (status === 401 || status === 403) {
    return new MarqueeError('auth', `${provider} rejected the API key. Check it in Settings.${suffix}`, provider);
  }
  if (status === 402) {
    return new MarqueeError('quota', `${provider} account has no credit left.${suffix}`, provider);
  }
  if (status === 413) {
    return new MarqueeError('too-large', `The snip is too large for ${provider}. Try a smaller area.`, provider);
  }
  if (status === 429) {
    return new MarqueeError('rate-limit', `${provider} is rate limiting you. Wait a moment or switch provider.${suffix}`, provider);
  }
  if (status >= 500) {
    return new MarqueeError('server', `${provider} had a server error (${status}). Try again.`, provider);
  }
  return new MarqueeError('bad-request', `${provider} refused the request (${status}).${suffix}`, provider);
}

function extractMessage(bodyText: string): string {
  try {
    const parsed: unknown = JSON.parse(bodyText);
    const body = Array.isArray(parsed) ? parsed[0] : parsed;
    const msg = (body as { error?: { message?: unknown } | string })?.error;
    const text = typeof msg === 'string' ? msg : msg?.message;
    return typeof text === 'string' ? text.slice(0, 200) : '';
  } catch {
    return bodyText.trim().slice(0, 200);
  }
}

export function toMarqueeError(err: unknown, provider?: string): MarqueeError {
  if (err instanceof MarqueeError) return err;
  if (err instanceof DOMException && err.name === 'AbortError') {
    return new MarqueeError('aborted', 'Stopped.', provider);
  }
  if (err instanceof TypeError) {
    return new MarqueeError('network', `Could not reach ${provider ?? 'the provider'}. Check your connection.`, provider);
  }
  return new MarqueeError('server', err instanceof Error ? err.message : String(err), provider);
}
