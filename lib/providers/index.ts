import { guest } from '../guest';
import type { CloudProviderId, Settings } from '../settings';
import type { Provider, ProviderId, Readiness } from '../types';
import { gemini } from './gemini';
import { onDevice, onDeviceReadiness } from './on-device';
import { openAICompatible } from './openai-compatible';

const OPENAI_STYLE: Record<Exclude<CloudProviderId, 'gemini'>, { label: string; url: string; headers?: Record<string, string> }> = {
  groq: { label: 'Groq', url: 'https://api.groq.com/openai/v1/chat/completions' },
  openrouter: {
    label: 'OpenRouter',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    headers: { 'X-Title': 'Marquee' },
  },
  openai: { label: 'OpenAI', url: 'https://api.openai.com/v1/chat/completions' },
};

export function buildProvider(id: ProviderId, s: Settings): Provider {
  if (id === 'on-device') return onDevice;
  if (id === 'guest') return guest;
  if (id === 'gemini') return gemini(s.keys.gemini.trim(), s.models.gemini.trim());
  const cfg = OPENAI_STYLE[id];
  return openAICompatible({
    id,
    label: cfg.label,
    url: cfg.url,
    apiKey: s.keys[id].trim(),
    model: s.models[id].trim(),
    extraHeaders: cfg.headers,
  });
}

export async function measureReadiness(s: Settings, withImage: boolean): Promise<Record<ProviderId, Readiness>> {
  const cloud = (id: CloudProviderId): Readiness =>
    s.keys[id].trim() ? { ready: true } : { ready: false, reason: 'no-key' };
  return {
    'on-device': s.onDeviceEnabled ? await onDeviceReadiness(withImage) : { ready: false, reason: 'disabled' },
    // Always ready when on: whether the server can take the request is only known by asking,
    // and a "busy" or "used up" answer falls back to the next provider.
    guest: s.guestEnabled ? { ready: true } : { ready: false, reason: 'disabled' },
    gemini: cloud('gemini'),
    groq: cloud('groq'),
    openrouter: cloud('openrouter'),
    openai: cloud('openai'),
  };
}
