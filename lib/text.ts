/** Hide a reasoning model's <think> block, including one that is still streaming. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trimStart();
}

/** Questions sent when the person hasn't typed one. */
export const DEFAULT_QUESTION = 'Help me with what I snipped.';
export const SELECTION_QUESTION = 'Explain this.';
export const PAGE_QUESTION = 'Summarize this page: the main points first, then anything worth acting on.';
