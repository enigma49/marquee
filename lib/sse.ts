/**
 * Split a server-sent-events byte stream into the payload of each `data:` field.
 *
 * Handles chunk boundaries anywhere (mid-line, mid-CRLF), multi-line data fields,
 * and comment/keep-alive lines. It does not interpret the payload: callers decide
 * what `[DONE]` or JSON means for their provider.
 */
export async function* sseData(chunks: AsyncIterable<string>): AsyncGenerator<string> {
  let buffer = '';
  let data: string[] = [];

  const flushEvent = function* () {
    if (data.length > 0) yield data.join('\n');
    data = [];
  };

  for await (const chunk of chunks) {
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.search(/\r\n|\r|\n/)) !== -1) {
      // A lone \r at the very end might be the first half of \r\n; wait for more.
      if (buffer[nl] === '\r' && nl === buffer.length - 1) break;
      const line = buffer.slice(0, nl);
      const skip = buffer.startsWith('\r\n', nl) ? 2 : 1;
      buffer = buffer.slice(nl + skip);

      if (line === '') {
        yield* flushEvent();
      } else if (line.startsWith(':')) {
        // comment / keep-alive
      } else if (line.startsWith('data:')) {
        data.push(line.slice(line.startsWith('data: ') ? 6 : 5));
      }
    }
  }
  // Stream ended without a trailing blank line.
  if (buffer.startsWith('data:')) data.push(buffer.slice(buffer.startsWith('data: ') ? 6 : 5));
  yield* flushEvent();
}

/** Decode a fetch Response body into text chunks. */
export async function* textChunks(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        const tail = decoder.decode();
        if (tail) yield tail;
        return;
      }
      // stream: true keeps a multi-byte character split across chunks intact.
      yield decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}
