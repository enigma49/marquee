import type { Rect, Size } from './crop';

/** Messages between the page overlay, the background worker and the side panel. */
export type RuntimeMessage =
  | { type: 'snip:start'; tabId: number }
  | { type: 'page:read'; tabId: number }
  | { type: 'snip:selected'; rect: Rect; viewport: Size }
  | { type: 'snip:cancelled' }
  /** From the page: the highlight changed (empty text: it was cleared). An open panel answers. */
  | { type: 'selection:changed'; text: string }
  /** From the page's floating button: ask about this highlight. */
  | { type: 'selection:ask'; text: string };

/** The side panel's reply to selection:changed. No reply means no panel is showing it. */
export interface SelectionAck {
  shown: true;
}

/** Highlights shorter than this are treated as a stray click, not a selection. */
export const MIN_SELECTION_CHARS = 2;

export type StartResult = { ok: true } | { ok: false; error: string };

/** Where the latest question is handed to the side panel. Session storage survives panel reloads. */
export const PENDING_ASK_KEY = 'pendingAsk';
export const ASK_ERROR_KEY = 'askError';

export const BLOCKED_PAGE_ERROR =
  'Chrome doesn’t let extensions read this page (chrome:// pages and the Web Store are blocked). Try it on a normal website.';
