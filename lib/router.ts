import { MarqueeError } from './errors';
import { PROVIDER_LABELS } from './settings';
import type { ProviderId, Readiness } from './types';

export interface RouteDecision {
  chosen: ProviderId;
  /** Ready providers after the chosen one, in order: used if the chosen one fails. */
  fallbacks: ProviderId[];
}

/**
 * Pick which provider answers. Pure: readiness is measured by the caller.
 * The first ready provider in the user's order wins; the rest are fallbacks.
 */
export function route(order: ProviderId[], readiness: Partial<Record<ProviderId, Readiness>>): RouteDecision {
  const ready = order.filter((id) => readiness[id]?.ready === true);
  const [chosen, ...fallbacks] = ready;
  if (!chosen) throw new MarqueeError('no-provider', explainNoProvider(order, readiness));
  return { chosen, fallbacks };
}

function explainNoProvider(order: ProviderId[], readiness: Partial<Record<ProviderId, Readiness>>): string {
  const onDevice = readiness['on-device'];
  if (order.includes('on-device') && onDevice && !onDevice.ready) {
    if (onDevice.reason === 'needs-download') {
      return 'The on-device model needs a one-time download. Start it in Settings, or add a free API key.';
    }
    if (onDevice.reason === 'unsupported' || onDevice.reason === 'no-vision') {
      return 'This device cannot run Chrome’s built-in AI on images. Add a free API key in Settings (Gemini and Groq both have free tiers).';
    }
  }
  return 'No AI provider is set up. Add a free API key in Settings.';
}

/** Errors worth retrying on the next provider. A bad key or a cancel is not. */
export function shouldFallBack(err: MarqueeError): boolean {
  return ['rate-limit', 'quota', 'server', 'network', 'unsupported'].includes(err.code);
}

export function labelFor(id: ProviderId): string {
  return PROVIDER_LABELS[id];
}
