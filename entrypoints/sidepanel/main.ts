import 'katex/dist/katex.min.css';
import './style.css';
import { browser, type Browser } from 'wxt/browser';
import { MarqueeError, toMarqueeError } from '@/lib/errors';
import { guestLabel, setTurnstileSolver, type GuestInfo } from '@/lib/guest';
import { turnstileFrameSolver } from '@/lib/turnstile-frame';
import { renderMarkdown } from '@/lib/markdown';
import { ASK_ERROR_KEY, PENDING_ASK_KEY, type RuntimeMessage, type SelectionAck } from '@/lib/messages';

const SITE_ACCESS = '<all_urls>';
const NO_SITE_ACCESS =
  'Marquee needs access to this site to snip or read it from the panel. Click again and choose Allow, or use the shortcut or the right-click menu, which work without it.';
import { MODES, modeById } from '@/lib/modes';
import { buildProvider, measureReadiness } from '@/lib/providers';
import { downloadOnDeviceModel, onDeviceReadiness } from '@/lib/providers/on-device';
import { labelFor, route, shouldFallBack } from '@/lib/router';
import {
  KEY_URLS,
  PROVIDER_LABELS,
  loadSettings,
  saveSettings,
  type CloudProviderId,
  type Settings,
} from '@/lib/settings';
import { DEFAULT_QUESTION, PAGE_QUESTION, SELECTION_QUESTION } from '@/lib/text';
import { needsVision, type ChatMessage, type PendingAsk, type ProviderId, type TextSource } from '@/lib/types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const el = {
  newChat: $<HTMLButtonElement>('new'),
  toggleSettings: $<HTMLButtonElement>('toggle-settings'),
  closeSettings: $<HTMLButtonElement>('close-settings'),
  chatView: $('chat-view'),
  settingsView: $('settings-view'),
  composer: $('composer'),
  home: $('home'),
  snip: $<HTMLButtonElement>('snip'),
  snipInline: $<HTMLButtonElement>('snip-inline'),
  shortcut: $('shortcut'),
  askPage: $<HTMLButtonElement>('ask-page'),
  setup: $('setup'),
  setupDeviceNote: $('setup-device-note'),
  setupDownload: $<HTMLButtonElement>('setup-download'),
  quickKey: $<HTMLFormElement>('quick-key'),
  quickKeyInput: $<HTMLInputElement>('quick-key-input'),
  engineNote: $('engine-note'),
  log: $<HTMLOListElement>('log'),
  modes: $('modes'),
  form: $<HTMLFormElement>('ask-form'),
  question: $<HTMLTextAreaElement>('question'),
  send: $<HTMLButtonElement>('send'),
  stop: $<HTMLButtonElement>('stop'),
  onDeviceEnabled: $<HTMLInputElement>('on-device-enabled'),
  guestEnabled: $<HTMLInputElement>('guest-enabled'),
  selectionButton: $<HTMLInputElement>('selection-button'),
  picked: $('picked'),
  pickedPreview: $('picked-preview'),
  pickedAsk: $<HTMLButtonElement>('picked-ask'),
  pickedClear: $<HTMLButtonElement>('picked-clear'),
  challenge: $('challenge'),
  onDeviceStatus: $('on-device-status'),
  download: $<HTMLButtonElement>('download-model'),
  providers: $('providers'),
  order: $<HTMLOListElement>('order'),
  saved: $('saved'),
};

const CLOUD: CloudProviderId[] = ['gemini', 'groq', 'openrouter', 'openai'];

const FOLLOW_UPS = [
  { label: 'Simpler', text: 'Explain that more simply.' },
  { label: 'Give an example', text: 'Give me a concrete example.' },
  { label: 'Go deeper', text: 'Go deeper on that.' },
];

const ICON = {
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>',
  retry: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.5"/><path d="M4 4v4.5h4.5"/></svg>',
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  cloud: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z"/></svg>',
};

let settings: Settings;
let convo: ChatMessage[] = [];
let controller: AbortController | null = null;
/** This panel's window: highlights from other windows aren't ours. */
let windowId: number | undefined;
/** Text highlighted on the page, waiting above the question box. */
let picked: TextSource | null = null;

// ---------- helpers ----------

function button(label: string, onClick: () => void, opts: { icon?: string; title?: string } = {}): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  if (opts.icon) b.innerHTML = opts.icon; // trusted constant markup only
  b.append(label);
  if (opts.title) b.title = opts.title;
  b.addEventListener('click', onClick);
  return b;
}

function scrollToEnd() {
  el.chatView.scrollTop = el.chatView.scrollHeight;
}

function setBusy(busy: boolean) {
  el.send.hidden = busy;
  el.stop.hidden = !busy;
  el.snip.disabled = busy;
  el.snipInline.disabled = busy;
  el.askPage.disabled = busy;
}

function autoGrow() {
  // Empty: back to one line. Measuring here can run while the panel is still opening and
  // has no width yet, which reads as a very tall box.
  if (!el.question.value) {
    el.question.style.height = '';
    return;
  }
  el.question.style.height = 'auto';
  el.question.style.height = `${Math.min(el.question.scrollHeight, 160)}px`;
}

// ---------- conversation ----------

function resetConversation() {
  controller?.abort();
  convo = [];
  el.log.replaceChildren();
  el.home.hidden = false;
  void refreshHome();
}

function appendUser(msg: ChatMessage) {
  el.home.hidden = true;
  const li = document.createElement('li');
  li.className = 'msg user';
  if (msg.image) {
    const img = document.createElement('img');
    img.src = msg.image;
    img.alt = 'Your snip';
    li.append(img);
  }
  if (msg.source) li.append(sourceChip(msg.source));
  const q = document.createElement('div');
  q.className = 'q';
  q.textContent = msg.text;
  li.append(q);
  el.log.append(li);
  scrollToEnd();
}

function sourceChip(source: TextSource): HTMLElement {
  const chip = document.createElement('div');
  chip.className = 'chip-src';
  const title = document.createElement('b');
  title.textContent = source.kind === 'page' ? `Page · ${source.pageTitle || source.pageUrl}` : 'Selected text';
  const text = document.createElement('span');
  text.textContent = source.text.slice(0, 400);
  chip.append(title, text);
  return chip;
}

interface Bubble {
  li: HTMLLIElement;
  body: HTMLDivElement;
  meta: HTMLDivElement;
}

function appendAssistant(): Bubble {
  el.home.hidden = true;
  el.log.querySelectorAll('.followups').forEach((f) => f.remove());
  const li = document.createElement('li');
  li.className = 'msg assistant';
  const body = document.createElement('div');
  body.className = 'body';
  body.innerHTML = '<span class="thinking" aria-label="Thinking"><i></i><i></i><i></i></span>';
  const meta = document.createElement('div');
  meta.className = 'meta';
  li.append(body, meta);
  el.log.append(li);
  scrollToEnd();
  return { li, body, meta };
}

function showError(bubble: Bubble, err: MarqueeError) {
  bubble.li.className = 'msg error';
  bubble.body.textContent = err.message;
  bubble.meta.replaceChildren();
  if (err.code === 'no-provider') {
    bubble.meta.append(button('Set up answers', () => resetConversation()));
  } else if (err.code === 'auth' || err.code === 'bad-request' || err.code === 'rate-limit') {
    bubble.meta.append(button('Open Settings', () => showSettings(true)));
  }
  scrollToEnd();
}

/** Ask the providers in order; fall back to the next on rate limits and outages. */
async function answer() {
  const bubble = appendAssistant();
  controller = new AbortController();
  const { signal } = controller;
  setBusy(true);

  try {
    const readiness = await measureReadiness(settings, needsVision(convo));
    const { chosen, fallbacks } = route(settings.order, readiness);
    const candidates = [chosen, ...fallbacks];
    const system = modeById(settings.modeId).prompt;
    const notes: string[] = [];

    for (const [i, id] of candidates.entries()) {
      let text = '';
      let info: GuestInfo | undefined;
      const onInfo = (i: GuestInfo) => {
        info = i;
      };
      let pending = false;
      const paint = () => {
        pending = false;
        if (text) bubble.body.innerHTML = renderMarkdown(text);
        scrollToEnd();
      };
      try {
        for await (const delta of buildProvider(id, settings).stream({ system, messages: convo, signal, onInfo })) {
          text += delta;
          if (!pending) {
            pending = true;
            requestAnimationFrame(paint);
          }
        }
        paint();
        convo.push({ role: 'assistant', text });
        finish(bubble, id, text, notes, info);
        return;
      } catch (raw) {
        const err = toMarqueeError(raw, labelFor(id));
        const next = candidates[i + 1];
        if (err.code !== 'aborted' && next && shouldFallBack(err)) {
          notes.push(`${labelFor(id)}: ${err.message}`);
          continue;
        }
        if (err.code === 'aborted' && text) {
          paint();
          convo.push({ role: 'assistant', text });
          finish(bubble, id, text, [...notes, 'Stopped early.'], info);
          return;
        }
        throw err;
      }
    }
  } catch (raw) {
    const err = toMarqueeError(raw);
    if (err.code === 'aborted') bubble.li.remove();
    else showError(bubble, err);
  } finally {
    controller = null;
    setBusy(false);
  }
}

function finish(bubble: Bubble, id: ProviderId, text: string, notes: string[], info?: GuestInfo) {
  const src = document.createElement('span');
  src.className = 'src';
  const local = id === 'on-device';
  src.innerHTML = local ? ICON.lock : ICON.cloud; // trusted constant markup
  src.append(local ? 'On this device · private' : id === 'guest' ? guestLabel(info) : labelFor(id));
  if (notes.length) src.title = `Fell back after:\n${notes.join('\n')}`;

  const copy = button('Copy', () => {
    navigator.clipboard.writeText(text).then(
      () => copy.replaceChildren('Copied'),
      () => copy.replaceChildren('Copy failed'),
    );
  }, { icon: ICON.copy });
  const retry = button('Retry', () => answerAgain(), { icon: ICON.retry, title: 'Answer again' });
  bubble.meta.replaceChildren(src, copy, retry);

  const follow = document.createElement('div');
  follow.className = 'followups';
  follow.append(...FOLLOW_UPS.map((f) => button(f.label, () => void ask({ role: 'user', text: f.text }))));
  bubble.li.append(follow);
  scrollToEnd();
}

/**
 * Replace the last answer (or the error shown in its place) with a new one, in the
 * current style. Does nothing mid-answer or before the first question.
 */
function answerAgain() {
  if (controller || convo.length === 0) return;
  if (convo.at(-1)?.role === 'assistant') convo.pop();
  const last = el.log.lastElementChild;
  if (last?.matches('.msg.assistant, .msg.error')) last.remove();
  void answer();
}

// ---------- highlighted text ----------

function showPicked(source: TextSource | null) {
  picked = source;
  el.picked.hidden = !source;
  el.pickedPreview.textContent = source ? source.text.slice(0, 240) : '';
  el.question.placeholder = source ? 'Ask about it, or press Enter' : 'Ask anything, or snip first';
}

/** Start a conversation about the highlight; handleAsk takes any question typed in the box. */
function askPicked() {
  if (!picked || controller) return;
  const source = picked;
  showPicked(null);
  void handleAsk({ id: crypto.randomUUID(), at: Date.now(), kind: 'text', source });
}

/**
 * The page script reports each finished highlight. Answering tells it this panel showed
 * it, so it doesn't also pop up its own button. Only the active tab of this window counts.
 */
function onPageMessage(raw: unknown, sender: Browser.runtime.MessageSender, sendResponse: (r: SelectionAck) => void) {
  const msg = raw as RuntimeMessage;
  if (msg.type !== 'selection:changed') return false;
  const tab = sender.tab;
  if (!tab || !tab.active || tab.windowId !== windowId || sender.frameId !== 0) return false;
  showPicked(
    msg.text
      ? { kind: 'selection', text: msg.text, pageTitle: tab.title ?? '', pageUrl: tab.url ?? '' }
      : null,
  );
  sendResponse({ shown: true });
  return false;
}

async function ask(msg: ChatMessage) {
  if (controller) return;
  convo.push(msg);
  appendUser(msg);
  await answer();
}

/** Start a fresh conversation from a snip, a selection or a page. */
async function handleAsk(pending: PendingAsk) {
  await browser.storage.session.remove(PENDING_ASK_KEY);
  showSettings(false);
  resetConversation();
  const typed = el.question.value.trim();
  el.question.value = '';
  autoGrow();
  if (pending.kind === 'snip') {
    await ask({ role: 'user', text: typed || DEFAULT_QUESTION, image: pending.image });
  } else {
    const fallback = pending.source.kind === 'page' ? PAGE_QUESTION : SELECTION_QUESTION;
    await ask({ role: 'user', text: typed || fallback, source: pending.source });
  }
}

async function activeTabId(): Promise<number | undefined> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab?.id;
}

async function requestFromBackground(type: 'snip:start' | 'page:read') {
  // A click in the side panel doesn't grant activeTab, so this needs the all-sites access the
  // manifest asks for. Someone can still turn it down to "on click" in Chrome's extension
  // settings; then ask for it back, while Chrome still counts this click as a gesture.
  let granted = false;
  try {
    const access = { origins: [SITE_ACCESS] };
    granted = (await browser.permissions.contains(access)) || (await browser.permissions.request(access));
  } catch {
    granted = false;
  }
  if (!granted) {
    flashError(NO_SITE_ACCESS);
    return;
  }
  const tabId = await activeTabId();
  if (tabId === undefined) return;
  const msg: RuntimeMessage = { type, tabId };
  // A failure is reported through session storage (the listener in init shows it), so the
  // reply is not shown again here.
  await browser.runtime.sendMessage(msg);
}

function flashError(message: string) {
  showSettings(false);
  void browser.storage.session.remove(ASK_ERROR_KEY);
  showError(appendAssistant(), new MarqueeError('unsupported', message));
}

// ---------- home: setup and status ----------

async function refreshHome() {
  const imageReady = await measureReadiness(settings, true);
  let ready: ProviderId | null = null;
  try {
    ready = route(settings.order, imageReady).chosen;
  } catch {
    ready = null;
  }

  el.setup.hidden = ready !== null;
  el.engineNote.classList.toggle('off', ready === null);
  el.engineNote.textContent = ready === null
    ? ''
    : ready === 'on-device'
      ? 'Ready · answers on this device, privately'
      : ready === 'guest'
        ? 'Ready · free answers from Marquee Free, no sign-up'
        : `Ready · answers from ${labelFor(ready)}`;

  if (ready === null) {
    const device = imageReady['on-device'];
    const reason = device && !device.ready ? device.reason : null;
    el.setupDownload.hidden = !(reason === 'needs-download' || reason === 'disabled');
    el.setupDownload.textContent = reason === 'disabled' ? 'Turn on' : 'Download';
    el.setupDeviceNote.textContent =
      reason === 'needs-download'
        ? 'One-time download of a few GB. Works offline afterwards.'
        : reason === 'disabled'
          ? 'Turned off in Settings.'
          : 'Not available on this computer or Chrome version yet. Use a free key below.';
  }
}

async function startDownload(status: HTMLElement, btn: HTMLButtonElement) {
  btn.disabled = true;
  try {
    await downloadOnDeviceModel((f) => {
      status.textContent = `Downloading… ${Math.round(f * 100)}%`;
    });
  } catch (err) {
    status.textContent = toMarqueeError(err).message;
  } finally {
    btn.disabled = false;
    void refreshHome();
    void refreshOnDeviceStatus();
  }
}

// ---------- modes ----------

function renderModes() {
  el.modes.replaceChildren(
    ...MODES.map((m) => {
      const b = button(m.label, async () => {
        const changed = settings.modeId !== m.id;
        settings.modeId = m.id;
        renderModes();
        // With an answer on screen, a new style re-writes it; otherwise it sets the next one.
        if (changed) answerAgain();
        await saveSettings(settings);
      });
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(m.id === settings.modeId));
      return b;
    }),
  );
}

// ---------- settings ----------

function showSettings(open: boolean) {
  el.settingsView.hidden = !open;
  el.chatView.hidden = open;
  el.composer.hidden = open;
  el.toggleSettings.setAttribute('aria-pressed', String(open));
  if (open) void refreshOnDeviceStatus();
  else void refreshHome();
}

let savedTimer: ReturnType<typeof setTimeout> | undefined;
async function persist() {
  await saveSettings(settings);
  el.saved.textContent = 'Saved';
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => (el.saved.textContent = ''), 1500);
}

function renderProviders() {
  el.providers.replaceChildren(
    ...CLOUD.map((id) => {
      const wrap = document.createElement('div');
      wrap.className = 'provider';
      wrap.innerHTML = `
        <div class="head"><strong></strong><span class="set"></span><a target="_blank" rel="noopener noreferrer">Get a key</a></div>
        <label>API key <input type="password" autocomplete="off" spellcheck="false"></label>
        <label>Model (must read images) <input type="text" autocomplete="off" spellcheck="false"></label>`;
      wrap.querySelector('strong')!.textContent = PROVIDER_LABELS[id];
      wrap.querySelector('a')!.href = KEY_URLS[id];
      const set = wrap.querySelector<HTMLSpanElement>('.set')!;
      set.textContent = settings.keys[id] ? 'Key saved' : '';
      const [key, model] = wrap.querySelectorAll('input');
      key!.id = `key-${id}`;
      key!.value = settings.keys[id];
      key!.addEventListener('change', () => {
        settings.keys[id] = key!.value.trim();
        set.textContent = settings.keys[id] ? 'Key saved' : '';
        void persist();
      });
      model!.id = `model-${id}`;
      model!.value = settings.models[id];
      model!.addEventListener('change', () => {
        settings.models[id] = model!.value.trim();
        void persist();
      });
      return wrap;
    }),
  );
}

function renderOrder() {
  el.order.replaceChildren(
    ...settings.order.map((id, i) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = PROVIDER_LABELS[id];
      const move = (delta: number) => {
        const j = i + delta;
        if (j < 0 || j >= settings.order.length) return;
        [settings.order[i], settings.order[j]] = [settings.order[j]!, settings.order[i]!];
        renderOrder();
        void persist();
      };
      const up = button('↑', () => move(-1), { title: `Move ${PROVIDER_LABELS[id]} up` });
      up.setAttribute('aria-label', `Move ${PROVIDER_LABELS[id]} up`);
      up.disabled = i === 0;
      const down = button('↓', () => move(1), { title: `Move ${PROVIDER_LABELS[id]} down` });
      down.setAttribute('aria-label', `Move ${PROVIDER_LABELS[id]} down`);
      down.disabled = i === settings.order.length - 1;
      li.append(name, up, down);
      return li;
    }),
  );
}

async function refreshOnDeviceStatus() {
  const image = await onDeviceReadiness(true);
  const text = image.ready ? image : await onDeviceReadiness(false);
  if (image.ready) {
    el.onDeviceStatus.textContent = 'Ready for snips and text. Answers stay on this computer.';
  } else if (image.reason === 'needs-download') {
    el.onDeviceStatus.textContent = 'Needs a one-time download of a few GB.';
  } else if (text.ready) {
    el.onDeviceStatus.textContent = 'Ready for selected text and pages. This Chrome can’t read snips with it yet.';
  } else {
    el.onDeviceStatus.textContent = 'Not available in this Chrome or on this computer.';
  }
  el.download.hidden = image.ready || image.reason !== 'needs-download';
}

async function shortcutLabel(): Promise<string> {
  const isMac = /Mac/i.test(navigator.userAgent);
  try {
    const cmd = (await browser.commands.getAll()).find((c) => c.name === 'start-snip');
    if (cmd?.shortcut) return cmd.shortcut;
  } catch {
    // fall through to the default
  }
  return isMac ? '⌥⇧S' : 'Alt+Shift+S';
}

// ---------- wiring ----------

async function init() {
  settings = await loadSettings();
  setTurnstileSolver(turnstileFrameSolver(el.challenge));
  el.onDeviceEnabled.checked = settings.onDeviceEnabled;
  el.guestEnabled.checked = settings.guestEnabled;
  renderModes();
  renderProviders();
  renderOrder();
  void refreshHome();
  void shortcutLabel().then((s) => (el.shortcut.textContent = s));

  el.snip.addEventListener('click', () => void requestFromBackground('snip:start'));
  el.snipInline.addEventListener('click', () => void requestFromBackground('snip:start'));
  el.askPage.addEventListener('click', () => void requestFromBackground('page:read'));
  el.newChat.addEventListener('click', () => {
    showSettings(false);
    resetConversation();
  });
  el.toggleSettings.addEventListener('click', () => showSettings(el.settingsView.hidden));
  el.closeSettings.addEventListener('click', () => showSettings(false));
  el.stop.addEventListener('click', () => controller?.abort());

  el.form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (picked) {
      askPicked();
      return;
    }
    const text = el.question.value.trim();
    if (!text || controller) return;
    el.question.value = '';
    autoGrow();
    void ask({ role: 'user', text });
  });
  el.question.addEventListener('input', autoGrow);
  el.question.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      el.form.requestSubmit();
    }
  });

  el.setupDownload.addEventListener('click', async () => {
    if (!settings.onDeviceEnabled) {
      settings.onDeviceEnabled = true;
      el.onDeviceEnabled.checked = true;
      await persist();
      void refreshHome();
      return;
    }
    void startDownload(el.setupDeviceNote, el.setupDownload);
  });
  el.quickKey.addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = el.quickKeyInput.value.trim();
    if (!key) return;
    settings.keys.gemini = key;
    el.quickKeyInput.value = '';
    await persist();
    renderProviders();
    void refreshHome();
  });

  el.onDeviceEnabled.addEventListener('change', async () => {
    settings.onDeviceEnabled = el.onDeviceEnabled.checked;
    await persist();
    void refreshOnDeviceStatus();
  });
  windowId = (await browser.windows.getCurrent()).id;
  browser.runtime.onMessage.addListener(onPageMessage);
  el.pickedAsk.addEventListener('click', askPicked);
  el.pickedClear.addEventListener('click', () => showPicked(null));
  el.selectionButton.checked = settings.selectionButton;
  el.selectionButton.addEventListener('change', async () => {
    settings.selectionButton = el.selectionButton.checked;
    await persist();
  });

  el.guestEnabled.addEventListener('change', async () => {
    settings.guestEnabled = el.guestEnabled.checked;
    await persist();
  });
  el.download.addEventListener('click', () => void startDownload(el.onDeviceStatus, el.download));

  browser.storage.session.onChanged.addListener((changes) => {
    const pending = changes[PENDING_ASK_KEY]?.newValue as PendingAsk | undefined;
    if (pending) void handleAsk(pending);
    const failure = changes[ASK_ERROR_KEY]?.newValue as { error: string } | undefined;
    if (failure) flashError(failure.error);
  });

  // Something asked while the panel was still opening.
  const stored = await browser.storage.session.get([PENDING_ASK_KEY, ASK_ERROR_KEY]);
  const pending = stored[PENDING_ASK_KEY] as PendingAsk | undefined;
  if (pending && Date.now() - pending.at < 60_000) void handleAsk(pending);
  else if (pending) void browser.storage.session.remove(PENDING_ASK_KEY);
  const failure = stored[ASK_ERROR_KEY] as { error: string; at: number } | undefined;
  if (failure && Date.now() - failure.at < 10_000) flashError(failure.error);
}

void init();
