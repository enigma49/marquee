import { describe, expect, it } from 'vitest';
import { sseData } from '@/lib/sse';

async function collect(chunks: string[]): Promise<string[]> {
  async function* gen() {
    yield* chunks;
  }
  const out: string[] = [];
  for await (const d of sseData(gen())) out.push(d);
  return out;
}

describe('sseData', () => {
  it('yields each data payload', async () => {
    expect(await collect(['data: a\n\ndata: b\n\n'])).toEqual(['a', 'b']);
  });

  it('survives chunks split mid-line and mid-CRLF', async () => {
    expect(await collect(['da', 'ta: hel', 'lo\r', '\n\r\n', 'data: x\r\n\r\n'])).toEqual(['hello', 'x']);
  });

  it('joins multi-line data fields with newlines', async () => {
    expect(await collect(['data: one\ndata: two\n\n'])).toEqual(['one\ntwo']);
  });

  it('ignores comments and other fields', async () => {
    expect(await collect([': keep-alive\nevent: message\nid: 3\ndata: ok\n\n'])).toEqual(['ok']);
  });

  it('flushes a final event with no trailing blank line', async () => {
    expect(await collect(['data: last'])).toEqual(['last']);
  });

  it('accepts data: without a space', async () => {
    expect(await collect(['data:[DONE]\n\n'])).toEqual(['[DONE]']);
  });
});
