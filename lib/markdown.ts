import DOMPurify from 'dompurify';
import { Marked } from 'marked';
import markedKatex from 'marked-katex-extension';
import { stripThinking } from './text';

const md = new Marked(markedKatex({ throwOnError: false, nonStandard: true }));

// Model output is untrusted: every link opens in a new tab and can't reach back into the panel.
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

export function renderMarkdown(text: string): string {
  const html = md.parse(stripThinking(text), { async: false }) as string;
  return DOMPurify.sanitize(html);
}
