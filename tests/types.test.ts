import { describe, expect, it } from 'vitest';
import { toGeminiContents } from '@/lib/providers/gemini';
import { toOpenAIMessages } from '@/lib/providers/openai-compatible';
import { MAX_SOURCE_CHARS, needsVision, promptText, type ChatMessage } from '@/lib/types';

const selection: ChatMessage = {
  role: 'user',
  text: 'Explain this.',
  source: { kind: 'selection', text: 'E = mc^2', pageTitle: 'Physics', pageUrl: 'https://example.com/p' },
};

describe('promptText', () => {
  it('passes a plain question through unchanged', () => {
    expect(promptText({ role: 'user', text: 'hi' })).toBe('hi');
  });

  it('appends selected text with where it came from', () => {
    const t = promptText(selection);
    expect(t.startsWith('Explain this.')).toBe(true);
    expect(t).toContain('Text selected on the web page "Physics" (https://example.com/p)');
    expect(t).toContain('E = mc^2');
  });

  it('labels a whole page and caps its length', () => {
    const long = 'x'.repeat(MAX_SOURCE_CHARS + 500);
    const t = promptText({
      role: 'user',
      text: 'Summarize',
      source: { kind: 'page', text: long, pageTitle: 'T', pageUrl: 'u' },
    });
    expect(t).toContain('The web page "T"');
    expect(t.split('x').length - 1).toBe(MAX_SOURCE_CHARS);
  });

  it('is what every provider sends', () => {
    expect(toOpenAIMessages('s', [selection])[1]!.content).toBe(promptText(selection));
    expect(toGeminiContents([selection])[0]!.parts[0]).toEqual({ text: promptText(selection) });
  });
});

describe('needsVision', () => {
  it('is true only when a message carries an image', () => {
    expect(needsVision([selection])).toBe(false);
    expect(needsVision([selection, { role: 'user', text: 'q', image: 'data:image/jpeg;base64,AA' }])).toBe(true);
  });
});
