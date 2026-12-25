import { MarqueeError } from './errors';
import { GUEST_API_URL, GUEST_LABEL, type TurnstileSolver } from './guest';

/** How long an invisible check may take before we give up. A visible one waits for the person. */
const INVISIBLE_TIMEOUT_MS = 20_000;
const INTERACTIVE_TIMEOUT_MS = 3 * 60_000;

interface FrameMessage {
  source: 'marquee-turnstile';
  type: 'token' | 'interactive' | 'error' | 'expired';
  token?: string;
}

function isFrameMessage(data: unknown): data is FrameMessage {
  return typeof data === 'object' && data !== null && (data as { source?: unknown }).source === 'marquee-turnstile';
}

/**
 * Run Turnstile in a frame of the worker's `/v1/turnstile` page. Turnstile can't run on a
 * chrome-extension:// page, so the worker hosts it and posts the token back to this origin.
 *
 * `host` stays collapsed while the check is invisible (most people) and is shown only when
 * Turnstile asks the person to click.
 */
export function turnstileFrameSolver(host: HTMLElement): TurnstileSolver {
  const workerOrigin = new URL(GUEST_API_URL).origin;

  return (signal) =>
    new Promise<string>((resolve, reject) => {
      const frame = document.createElement('iframe');
      frame.title = 'Security check';
      frame.src = `${GUEST_API_URL}/v1/turnstile?origin=${encodeURIComponent(location.origin)}`;
      let timer = setTimeout(() => done(new MarqueeError('server', `The ${GUEST_LABEL} security check timed out. Try again.`, GUEST_LABEL)), INVISIBLE_TIMEOUT_MS);

      const onMessage = (e: MessageEvent) => {
        // Only the frame we made, from the worker's origin.
        if (e.origin !== workerOrigin || e.source !== frame.contentWindow || !isFrameMessage(e.data)) return;
        const msg = e.data;
        if (msg.type === 'token' && typeof msg.token === 'string') done(msg.token);
        else if (msg.type === 'interactive') {
          host.classList.add('open');
          clearTimeout(timer);
          timer = setTimeout(() => done(new MarqueeError('server', `The ${GUEST_LABEL} security check timed out. Try again.`, GUEST_LABEL)), INTERACTIVE_TIMEOUT_MS);
        } else if (msg.type === 'error' || msg.type === 'expired') {
          done(new MarqueeError('server', `The ${GUEST_LABEL} security check didn’t pass. Try again.`, GUEST_LABEL));
        }
      };
      const onAbort = () => done(new DOMException('Aborted', 'AbortError'));

      function done(result: string | Error) {
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        signal.removeEventListener('abort', onAbort);
        frame.remove();
        host.classList.remove('open');
        if (typeof result === 'string') resolve(result);
        else reject(result);
      }

      if (signal.aborted) return onAbort();
      window.addEventListener('message', onMessage);
      signal.addEventListener('abort', onAbort);
      frame.addEventListener('error', () => done(new MarqueeError('network', `Could not reach ${GUEST_LABEL}.`, GUEST_LABEL)));
      host.append(frame);
    });
}
