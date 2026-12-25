export interface AnswerMode {
  id: string;
  label: string;
  prompt: string;
}

const BASE =
  'You help a person understand something on a web page: a crop of their screen, ' +
  'text they selected, or the text of the whole page. Read it carefully before answering. ' +
  'If it is unreadable or does not contain what they ask about, say so plainly. ' +
  'Use Markdown. Write maths in LaTeX between $ or $$.';

export const MODES: AnswerMode[] = [
  {
    id: 'explain',
    label: 'Explain',
    prompt: `${BASE} Explain what it shows and answer any question in it. Be clear and well organised; prefer short paragraphs and lists over walls of text.`,
  },
  {
    id: 'quick',
    label: 'Quick',
    prompt: `${BASE} Give the direct answer first, in at most three sentences. No preamble.`,
  },
  {
    id: 'steps',
    label: 'Step by step',
    prompt: `${BASE} Work through it step by step so the person can follow and learn the method, then state the result.`,
  },
  {
    id: 'code',
    label: 'Code',
    // The style stays selected between snips, so it must still help when the snip has no code.
    prompt: `${BASE} If it contains code, a stack trace or a technical error: say what is wrong, then give one corrected code block and a one-line reason. If it contains none, don't say so; answer the question about it plainly, as a technical reader would want.`,
  },
];

export const DEFAULT_MODE_ID = 'explain';

export function modeById(id: string): AnswerMode {
  return MODES.find((m) => m.id === id) ?? MODES[0]!;
}
