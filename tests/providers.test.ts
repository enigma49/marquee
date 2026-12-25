import { describe, expect, it } from 'vitest';
import { errorFromHttp } from '@/lib/errors';
import { geminiDelta, splitDataUrl, toGeminiContents } from '@/lib/providers/gemini';
import { toDelta } from '@/lib/providers/on-device';
import { openAIDelta, toOpenAIMessages } from '@/lib/providers/openai-compatible';
import { mergeSettings } from '@/lib/settings';
import { stripThinking } from '@/lib/text';

const IMG = 'data:image/jpeg;base64,QUJD';

describe('OpenAI-compatible', () => {
  it('sends the image as an image_url part on the snip message only', () => {
    const msgs = toOpenAIMessages('sys', [
      { role: 'user', text: 'what is this', image: IMG },
      { role: 'assistant', text: 'a cat' },
      { role: 'user', text: 'sure?' },
    ]);
    expect(msgs[0]).toEqual({ role: 'system', content: 'sys' });
    expect(msgs[1]!.content).toEqual([
      { type: 'text', text: 'what is this' },
      { type: 'image_url', image_url: { url: IMG } },
    ]);
    expect(msgs[3]!.content).toBe('sure?');
  });

  it('reads deltas, empty deltas and [DONE]', () => {
    expect(openAIDelta('{"choices":[{"delta":{"content":"Hi"}}]}')).toBe('Hi');
    expect(openAIDelta('{"choices":[{"delta":{}}]}')).toBe('');
    expect(openAIDelta(' [DONE] ')).toBeNull();
  });

  it('turns a mid-stream error object into an error', () => {
    expect(() => openAIDelta('{"error":{"message":"overloaded"}}')).toThrow('overloaded');
  });
});

describe('Gemini', () => {
  it('splits data URLs', () => {
    expect(splitDataUrl(IMG)).toEqual({ mimeType: 'image/jpeg', data: 'QUJD' });
    expect(() => splitDataUrl('https://x/y.png')).toThrow();
  });

  it('maps roles and inlines the image', () => {
    const c = toGeminiContents([
      { role: 'user', text: 'q', image: IMG },
      { role: 'assistant', text: 'a' },
    ]);
    expect(c[0]).toEqual({
      role: 'user',
      parts: [{ text: 'q' }, { inline_data: { mime_type: 'image/jpeg', data: 'QUJD' } }],
    });
    expect(c[1]!.role).toBe('model');
  });

  it('drops thought parts and joins text parts', () => {
    const payload = JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: 'An' }, { text: 'swer' }] } }],
    });
    expect(geminiDelta(payload)).toBe('Answer');
  });

  it('reports a blocked prompt', () => {
    expect(() => geminiDelta('{"promptFeedback":{"blockReason":"SAFETY"}}')).toThrow(/SAFETY/);
  });
});

describe('on-device chunks', () => {
  it('handles cumulative chunks', () => {
    expect(toDelta('Hel', 'Hello')).toBe('lo');
  });
  it('handles delta chunks', () => {
    expect(toDelta('Hel', 'lo')).toBe('lo');
    expect(toDelta('', 'Hi')).toBe('Hi');
  });
});

describe('errorFromHttp', () => {
  it('classifies by status and keeps the provider message', () => {
    const e = errorFromHttp('Groq', 429, '{"error":{"message":"slow down"}}');
    expect(e.code).toBe('rate-limit');
    expect(e.message).toContain('slow down');
  });
  it('reads Gemini’s array-wrapped errors', () => {
    expect(errorFromHttp('Gemini', 400, '[{"error":{"message":"bad model"}}]').message).toContain('bad model');
  });
  it('maps auth failures', () => {
    expect(errorFromHttp('OpenAI', 401, 'nope').code).toBe('auth');
  });
});

describe('mergeSettings', () => {
  it('fills new fields and appends providers missing from a saved order', () => {
    const s = mergeSettings({ order: ['groq'], keys: { groq: 'k' } as never });
    expect(s.order).toEqual(['groq', 'on-device', 'gemini', 'openrouter', 'openai', 'guest']);
    expect(s.keys.groq).toBe('k');
    expect(s.keys.gemini).toBe('');
    expect(s.onDeviceEnabled).toBe(true);
  });
  it('drops unknown provider ids from an old saved order', () => {
    expect(mergeSettings({ order: ['bogus' as never, 'openai'] }).order[0]).toBe('openai');
  });
});

describe('stripThinking', () => {
  it('removes finished and still-streaming think blocks', () => {
    expect(stripThinking('<think>hmm</think>\nAnswer')).toBe('Answer');
    expect(stripThinking('<think>still going')).toBe('');
  });
});
