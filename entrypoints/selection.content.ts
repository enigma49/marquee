import { browser } from 'wxt/browser';
import { MIN_SELECTION_CHARS, type RuntimeMessage, type SelectionAck } from '@/lib/messages';
import { STORAGE_KEY, mergeSettings, type Settings } from '@/lib/settings';
import { MAX_SOURCE_CHARS } from '@/lib/types';

/*
 * Highlights on the page. Each finished highlight is offered to the side panel; if a panel
 * in this window shows it, that's all. If none does (the panel is closed), a small
 * "Ask Marquee" button appears beside the highlight and opens the panel with it.
 *
 * Kept small on purpose: it runs on every page. No page text is read or sent until the
 * person highlights something, and nothing leaves the browser until they ask.
 */
export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main(ctx) {
    // Only the top page: a highlight inside an ad or embed frame is rarely what anyone means.
    if (window.top !== window) return;

    let buttonEnabled = true;
    void browser.storage.local.get(STORAGE_KEY).then((got) => {
      buttonEnabled = mergeSettings(got[STORAGE_KEY] as Partial<Settings> | undefined).selectionButton;
    });
    browser.storage.local.onChanged.addListener((changes) => {
      const next = changes[STORAGE_KEY]?.newValue as Partial<Settings> | undefined;
      if (next) buttonEnabled = mergeSettings(next).selectionButton;
      if (!buttonEnabled) hideButton();
    });

    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;display:none;';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        button {
          all: initial; display: inline-flex; align-items: center; gap: 6px; cursor: pointer;
          padding: 6px 10px 6px 7px; border-radius: 999px; background: #2f5bff; color: #fff;
          font: 600 13px/1.2 system-ui, sans-serif; box-shadow: 0 4px 16px rgba(0, 0, 0, .25);
        }
        button:hover { background: #2448d8; }
        button:focus-visible { outline: 2px solid #9db1ff; outline-offset: 2px; }
        svg { width: 16px; height: 16px; flex: none; }
      </style>
      <button type="button" title="Ask Marquee about the highlighted text">
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <rect x="6.5" y="6.5" width="15" height="15" rx="2" fill="none" stroke="#fff" stroke-width="2.6" stroke-dasharray="3.4 2.6"/>
          <path d="M23 15.5c.5 2.9 2 4.4 4.9 4.9-2.9.5-4.4 2-4.9 4.9-.5-2.9-2-4.4-4.9-4.9 2.9-.5 4.4-2 4.9-4.9z" fill="#fff"/>
        </svg>
        Ask Marquee
      </button>`;
    const button = root.querySelector('button')!;
    let shownText = '';
    let lastSent = '';

    function hideButton() {
      host.style.display = 'none';
      shownText = '';
    }

    function showButton(text: string, rect: DOMRect) {
      if (!host.isConnected) document.documentElement.append(host);
      shownText = text;
      host.style.display = 'block';
      // Below the end of the highlight, kept inside the window.
      const x = Math.min(Math.max(rect.right - 60, 8), innerWidth - 140);
      const below = rect.bottom + 8;
      const y = below + 36 > innerHeight ? Math.max(rect.top - 40, 8) : below;
      host.style.left = `${x}px`;
      host.style.top = `${y}px`;
    }

    /** The highlighted text and where it ends, or null for none, a stray click or a text field. */
    function currentSelection(): { text: string; rect: DOMRect } | null {
      const sel = getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
      // Someone typing in an editor doesn't want a button following their cursor.
      const node = sel.anchorNode;
      const el = node instanceof Element ? node : node?.parentElement;
      if (el?.closest('input, textarea, [contenteditable=""], [contenteditable="true"]')) return null;
      const text = sel.toString().trim();
      if (text.length < MIN_SELECTION_CHARS) return null;
      const rects = sel.getRangeAt(0).getClientRects();
      const rect = rects[rects.length - 1] ?? sel.getRangeAt(0).getBoundingClientRect();
      return { text: text.slice(0, MAX_SOURCE_CHARS), rect };
    }

    async function offer() {
      const picked = currentSelection();
      if (!picked) {
        hideButton();
        // Tell the panel once that the highlight is gone, not on every click.
        if (lastSent !== '') {
          lastSent = '';
          void send({ type: 'selection:changed', text: '' });
        }
        return;
      }
      lastSent = picked.text;
      const ack = await send({ type: 'selection:changed', text: picked.text });
      if (ack?.shown) {
        hideButton();
        return;
      }
      // Still the same highlight after the round trip? Then offer the button.
      if (buttonEnabled && currentSelection()?.text === picked.text) showButton(picked.text, picked.rect);
    }

    async function send(msg: RuntimeMessage): Promise<SelectionAck | undefined> {
      try {
        return (await browser.runtime.sendMessage(msg)) as SelectionAck | undefined;
      } catch {
        // No listener answered: no panel is open. Also thrown once the extension reloads.
        return undefined;
      }
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void offer(), 120);
    };

    // A finished highlight: mouse released, or keyboard selection (Shift+arrows, Ctrl+A).
    ctx.addEventListener(document, 'mouseup', (e) => {
      if (e.composedPath().includes(host)) return;
      soon();
    });
    ctx.addEventListener(document, 'keyup', (e) => {
      if (e.shiftKey || e.key === 'Shift' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a')) soon();
    });
    // Cleared by a click elsewhere: tell the panel too.
    ctx.addEventListener(document, 'selectionchange', () => {
      if (getSelection()?.isCollapsed) soon();
    });
    ctx.addEventListener(window, 'scroll', hideButton, { passive: true, capture: true });
    ctx.addEventListener(document, 'keydown', (e) => {
      if (e.key === 'Escape') hideButton();
    });

    // Keep the highlight: pressing the button would otherwise clear it first.
    button.addEventListener('mousedown', (e) => e.preventDefault());
    button.addEventListener('click', () => {
      const text = shownText;
      hideButton();
      if (text) void send({ type: 'selection:ask', text });
    });

    ctx.onInvalidated(() => host.remove());
  },
});
