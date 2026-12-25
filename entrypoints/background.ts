import { browser, type Browser } from 'wxt/browser';
import { fitWithin, selectionToImageRect, type Rect, type Size } from '@/lib/crop';
import {
  ASK_ERROR_KEY,
  BLOCKED_PAGE_ERROR,
  PENDING_ASK_KEY,
  type RuntimeMessage,
  type StartResult,
} from '@/lib/messages';
import { MAX_SOURCE_CHARS, type PendingAsk } from '@/lib/types';

const MENU_SNIP = 'marquee-snip';
const MENU_SELECTION = 'marquee-selection';
const MENU_PAGE = 'marquee-page';

export default defineBackground(() => {
  browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

  browser.runtime.onInstalled.addListener(() => {
    browser.contextMenus.removeAll(() => {
      browser.contextMenus.create({ id: MENU_SELECTION, title: 'Ask Marquee about “%s”', contexts: ['selection'] });
      browser.contextMenus.create({ id: MENU_SNIP, title: 'Snip an area with Marquee', contexts: ['page', 'image', 'link', 'selection'] });
      browser.contextMenus.create({ id: MENU_PAGE, title: 'Ask Marquee about this page', contexts: ['page'] });
    });
  });

  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (tab?.id === undefined) return;
    openPanel(tab);
    if (info.menuItemId === MENU_SNIP) void startSnip(tab.id);
    if (info.menuItemId === MENU_PAGE) void readPage(tab.id);
    if (info.menuItemId === MENU_SELECTION && info.selectionText) void askAboutSelection(tab, info.selectionText);
  });

  browser.commands.onCommand.addListener((command, tab) => {
    if (command !== 'start-snip' || tab?.id === undefined) return;
    openPanel(tab);
    void startSnip(tab.id);
  });

  browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    const msg = raw as RuntimeMessage;
    if (msg.type === 'snip:start') {
      startSnip(msg.tabId).then(sendResponse);
      return true; // keep the channel open for the async reply
    }
    if (msg.type === 'page:read') {
      readPage(msg.tabId).then(sendResponse);
      return true;
    }
    if (msg.type === 'snip:selected' && sender.tab) {
      void captureSnip(sender.tab, msg.rect, msg.viewport);
    }
    if (msg.type === 'selection:ask' && sender.tab) {
      // The button click's gesture carries through this message, so the panel may open.
      openPanel(sender.tab);
      void askAboutSelection(sender.tab, msg.text);
    }
    // selection:changed is for an open side panel to answer; with none open the sender
    // gets no reply, which is how it knows to show its own button.
    return false;
  });
});

/**
 * Open the side panel. Chrome only allows this inside the user's gesture, so it is
 * called synchronously from the click/shortcut handler and never after an await.
 */
function openPanel(tab: Browser.tabs.Tab) {
  browser.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
}

async function handOver(ask: PendingAsk) {
  await browser.storage.session.set({ [PENDING_ASK_KEY]: ask });
}

function askAboutSelection(tab: Browser.tabs.Tab, text: string) {
  return handOver({
    id: crypto.randomUUID(),
    at: Date.now(),
    kind: 'text',
    source: {
      kind: 'selection',
      text: text.slice(0, MAX_SOURCE_CHARS),
      pageTitle: tab.title ?? '',
      pageUrl: tab.url ?? '',
    },
  });
}

async function fail(error: string): Promise<StartResult> {
  await browser.storage.session.set({ [ASK_ERROR_KEY]: { error, at: Date.now() } });
  return { ok: false, error };
}

async function startSnip(tabId: number): Promise<StartResult> {
  try {
    await browser.scripting.executeScript({ target: { tabId }, files: ['/snip.js'] });
    return { ok: true };
  } catch {
    return fail(BLOCKED_PAGE_ERROR);
  }
}

/** Read the visible text of the page. Runs only on the person's request, on the one tab. */
async function readPage(tabId: number): Promise<StartResult> {
  try {
    const [result] = await browser.scripting.executeScript({
      target: { tabId },
      func: (max: number) => {
        const main = document.querySelector('main, article, [role="main"]') as HTMLElement | null;
        const text = (main?.innerText || document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
        return { text: text.slice(0, max), title: document.title, url: location.href };
      },
      args: [MAX_SOURCE_CHARS],
    });
    const page = result?.result as { text: string; title: string; url: string } | undefined;
    if (!page?.text) return fail('This page has no readable text. Try snipping it instead.');
    await handOver({
      id: crypto.randomUUID(),
      at: Date.now(),
      kind: 'text',
      source: { kind: 'page', text: page.text, pageTitle: page.title, pageUrl: page.url },
    });
    return { ok: true };
  } catch {
    return fail(BLOCKED_PAGE_ERROR);
  }
}

async function captureSnip(tab: Browser.tabs.Tab, selection: Rect, viewport: Size) {
  try {
    const shot = await browser.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    await handOver({
      id: crypto.randomUUID(),
      at: Date.now(),
      kind: 'snip',
      image: await cropToJpeg(shot, selection, viewport),
      pageUrl: tab.url ?? '',
      pageTitle: tab.title ?? '',
    });
  } catch (err) {
    await fail(err instanceof Error ? err.message : 'Could not capture the page.');
  }
}

async function cropToJpeg(screenshotDataUrl: string, selection: Rect, viewport: Size): Promise<string> {
  const bitmap = await createImageBitmap(await (await fetch(screenshotDataUrl)).blob());
  const src = selectionToImageRect(selection, viewport, bitmap);
  if (!src) throw new Error('That snip was too small. Drag a bigger box.');

  const out = fitWithin(src);
  const canvas = new OffscreenCanvas(out.width, out.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not process the snip.');
  ctx.drawImage(bitmap, src.x, src.y, src.width, src.height, 0, 0, out.width, out.height);
  bitmap.close();

  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
  return `data:image/jpeg;base64,${toBase64(new Uint8Array(await blob.arrayBuffer()))}`;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}
