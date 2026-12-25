import { errorFromHttp, MarqueeError, toMarqueeError } from '../errors';
import { sseData, textChunks } from '../sse';
import { promptText, type ChatMessage, type Provider, type ProviderId, type StreamRequest } from '../types';

interface OpenAIConfig {
  id: ProviderId;
  label: string;
  url: string;
  apiKey: string;
  model: string;
  extraHeaders?: Record<string, string>;
}

type OpenAIContent = string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;

export function toOpenAIMessages(system: string, messages: ChatMessage[]) {
  return [
    { role: 'system' as const, content: system as OpenAIContent },
    ...messages.map((m) => ({
      role: m.role,
      content: (m.image
        ? [
            { type: 'text', text: promptText(m) },
            { type: 'image_url', image_url: { url: m.image } },
          ]
        : promptText(m)) as OpenAIContent,
    })),
  ];
}

/** Pull the text delta out of one streamed chunk; null for `[DONE]`. */
export function openAIDelta(payload: string): string | null {
  if (payload.trim() === '[DONE]') return null;
  const json = JSON.parse(payload) as {
    choices?: Array<{ delta?: { content?: string | null } }>;
    error?: { message?: string };
  };
  // Some providers report mid-stream failures as an error object in a data line.
  if (json.error) throw new MarqueeError('server', json.error.message ?? 'The provider reported an error.');
  return json.choices?.[0]?.delta?.content ?? '';
}

export function openAICompatible(cfg: OpenAIConfig): Provider {
  return {
    id: cfg.id,
    label: cfg.label,
    async *stream({ system, messages, signal }: StreamRequest) {
      let res: Response;
      try {
        res = await fetch(cfg.url, {
          method: 'POST',
          signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.apiKey}`,
            ...cfg.extraHeaders,
          },
          body: JSON.stringify({
            model: cfg.model,
            messages: toOpenAIMessages(system, messages),
            stream: true,
            temperature: 0.3,
          }),
        });
      } catch (err) {
        throw toMarqueeError(err, cfg.label);
      }
      if (!res.ok || !res.body) throw errorFromHttp(cfg.label, res.status, await res.text().catch(() => ''));

      try {
        for await (const payload of sseData(textChunks(res.body))) {
          const delta = openAIDelta(payload);
          if (delta === null) return;
          if (delta) yield delta;
        }
      } catch (err) {
        throw toMarqueeError(err, cfg.label);
      }
    },
  };
}
