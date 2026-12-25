import { errorFromHttp, MarqueeError, toMarqueeError } from '../errors';
import { sseData, textChunks } from '../sse';
import { promptText, type ChatMessage, type Provider } from '../types';

type Part = { text: string } | { inline_data: { mime_type: string; data: string } };

/** Split a base64 data URL into its MIME type and payload. */
export function splitDataUrl(dataUrl: string): { mimeType: string; data: string } {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl);
  if (!match) throw new MarqueeError('bad-request', 'The snip image is not a base64 data URL.');
  return { mimeType: match[1]!, data: match[2]! };
}

export function toGeminiContents(messages: ChatMessage[]) {
  return messages.map((m) => {
    const parts: Part[] = [{ text: promptText(m) }];
    if (m.image) {
      const { mimeType, data } = splitDataUrl(m.image);
      parts.push({ inline_data: { mime_type: mimeType, data } });
    }
    return { role: m.role === 'assistant' ? 'model' : 'user', parts };
  });
}

export function geminiDelta(payload: string): string {
  const json = JSON.parse(payload) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    promptFeedback?: { blockReason?: string };
  };
  if (json.promptFeedback?.blockReason) {
    throw new MarqueeError('bad-request', `Gemini declined to answer (${json.promptFeedback.blockReason}).`, 'Gemini');
  }
  const parts = json.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((p) => !p.thought)
    .map((p) => p.text ?? '')
    .join('');
}

export function gemini(apiKey: string, model: string): Provider {
  const label = 'Gemini';
  return {
    id: 'gemini',
    label,
    async *stream({ system, messages, signal }) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
      let res: Response;
      try {
        res = await fetch(url, {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: toGeminiContents(messages),
            generationConfig: { temperature: 0.3 },
          }),
        });
      } catch (err) {
        throw toMarqueeError(err, label);
      }
      if (!res.ok || !res.body) throw errorFromHttp(label, res.status, await res.text().catch(() => ''));

      try {
        for await (const payload of sseData(textChunks(res.body))) {
          const delta = geminiDelta(payload);
          if (delta) yield delta;
        }
      } catch (err) {
        throw toMarqueeError(err, label);
      }
    },
  };
}
