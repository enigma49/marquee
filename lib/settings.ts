import { browser } from 'wxt/browser';
import { DEFAULT_MODE_ID } from './modes';
import type { ProviderId } from './types';

/** Providers the person brings their own key for. */
export type CloudProviderId = Exclude<ProviderId, 'on-device' | 'guest'>;

export interface Settings {
  onDeviceEnabled: boolean;
  /** Marquee Free, the keyless guest service. */
  guestEnabled: boolean;
  /** Show the floating "Ask Marquee" button next to highlighted text when the panel is closed. */
  selectionButton: boolean;
  /** Tried in this order; the first ready one answers. */
  order: ProviderId[];
  keys: Record<CloudProviderId, string>;
  models: Record<CloudProviderId, string>;
  modeId: string;
}

/**
 * Model names are defaults, not promises: providers rename and retire models often,
 * so every one is editable in Settings. Each must accept image input.
 */
export const DEFAULT_SETTINGS: Settings = {
  onDeviceEnabled: true,
  guestEnabled: true,
  selectionButton: true,
  // Marquee Free after the person's own keys: a key they pasted is used before the shared
  // free quota. With no keys those providers are not ready, so Marquee Free answers.
  order: ['on-device', 'gemini', 'groq', 'openrouter', 'openai', 'guest'],
  keys: { groq: '', gemini: '', openrouter: '', openai: '' },
  models: {
    groq: 'meta-llama/llama-4-scout-17b-16e-instruct',
    gemini: 'gemini-3.5-flash-lite',
    openrouter: 'google/gemma-3-27b-it:free',
    openai: 'gpt-4.1-mini',
  },
  modeId: DEFAULT_MODE_ID,
};

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  'on-device': 'On this device (Chrome built-in AI)',
  guest: 'Marquee Free',
  gemini: 'Google Gemini',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  openai: 'OpenAI',
};

export const KEY_URLS: Record<CloudProviderId, string> = {
  gemini: 'https://aistudio.google.com/apikey',
  groq: 'https://console.groq.com/keys',
  openrouter: 'https://openrouter.ai/keys',
  openai: 'https://platform.openai.com/api-keys',
};

export const STORAGE_KEY = 'settings';

/**
 * Old defaults the provider has since retired. Saved settings hold every model name, so a
 * new default alone never reaches someone who installed earlier. Only an exact old
 * default is replaced; a model the person typed themselves is left alone.
 */
const RETIRED_DEFAULTS: Partial<Record<CloudProviderId, Record<string, string>>> = {
  gemini: { 'gemini-2.5-flash': DEFAULT_SETTINGS.models.gemini },
};

function upgradeRetiredModels(models: Record<CloudProviderId, string>): Record<CloudProviderId, string> {
  const out = { ...models };
  for (const [id, map] of Object.entries(RETIRED_DEFAULTS) as [CloudProviderId, Record<string, string>][]) {
    const replacement = map[out[id]];
    if (replacement) out[id] = replacement;
  }
  return out;
}

/** Merge stored settings over defaults so new fields added later always have a value. */
export function mergeSettings(stored: Partial<Settings> | undefined): Settings {
  const s = stored ?? {};
  const known = new Set<ProviderId>(DEFAULT_SETTINGS.order);
  const order = (s.order ?? []).filter((id) => known.has(id));
  for (const id of DEFAULT_SETTINGS.order) if (!order.includes(id)) order.push(id);
  return {
    onDeviceEnabled: s.onDeviceEnabled ?? DEFAULT_SETTINGS.onDeviceEnabled,
    guestEnabled: s.guestEnabled ?? DEFAULT_SETTINGS.guestEnabled,
    selectionButton: s.selectionButton ?? DEFAULT_SETTINGS.selectionButton,
    order,
    keys: { ...DEFAULT_SETTINGS.keys, ...s.keys },
    models: upgradeRetiredModels({ ...DEFAULT_SETTINGS.models, ...s.models }),
    modeId: s.modeId ?? DEFAULT_SETTINGS.modeId,
  };
}

export async function loadSettings(): Promise<Settings> {
  const got = await browser.storage.local.get(STORAGE_KEY);
  return mergeSettings(got[STORAGE_KEY] as Partial<Settings> | undefined);
}

export async function saveSettings(settings: Settings): Promise<void> {
  await browser.storage.local.set({ [STORAGE_KEY]: settings });
}
