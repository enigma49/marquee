import { defineConfig } from 'wxt';

// The config runs in Node; this avoids pulling in @types/node for one variable.
declare const process: { env: Record<string, string | undefined> };

// Marquee Free's server. Keep the default in step with GUEST_API_URL in lib/guest.ts.
// Set WXT_GUEST_API_URL in the environment for a build against the deployed worker.
const guestUrl = new URL(process.env.WXT_GUEST_API_URL ?? 'http://localhost:8787');
// Match patterns can't name a port, so this grants the host on any port.
const guestHost = `${guestUrl.protocol}//${guestUrl.hostname}/*`;

export default defineConfig({
  manifest: {
    // The store ranks on the title, so the brand carries the words people search for.
    name: 'Marquee – Screenshot AI: Snip, Ask & Solve Anything',
    short_name: 'Marquee',
    // The store's summary line: 132 characters at most.
    description: 'Snip any part of a page or highlight text and ask AI. Explain, summarize, translate or solve it. Free, with no sign-up.',
    permissions: ['activeTab', 'scripting', 'storage', 'sidePanel', 'contextMenus'],
    // All sites: the "Ask Marquee" button beside a highlight runs on every page (PO's choice,
    // 2026-12-25), and the panel's Snip and Summarize buttons need the page too, since clicks
    // inside the side panel don't grant activeTab. Then Marquee Free and the key providers.
    host_permissions: [
      '<all_urls>',
      guestHost,
      'https://api.groq.com/*',
      'https://generativelanguage.googleapis.com/*',
      'https://openrouter.ai/*',
      'https://api.openai.com/*',
    ],
    action: { default_title: 'Open Marquee' },
    commands: {
      'start-snip': {
        suggested_key: { default: 'Alt+Shift+S' },
        description: 'Snip part of the page',
      },
    },
  },
});
