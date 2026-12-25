# Marquee

Snip any part of a web page, or highlight text, and ask AI about it. The answer appears in
Chrome's side panel next to the page.

Website and privacy policy: https://marquee-wine-psi.vercel.app

![Snip a chart and ask about it](store/images/1-snip.png)

## What it does

- **Snip an area**: press Alt+Shift+S (⌥⇧S on a Mac), then drag a box around a question,
  chart, diagram, maths problem or error message.
- **Highlight text**: select text and click the Ask Marquee button that appears beside it.
- **Summarize a page**: from the panel or the right-click menu.
- Four answer styles (Explain, Quick, Step by step, Code); click another style to have the
  last answer rewritten. Follow-up questions, maths rendered with KaTeX.

## Where answers come from

Marquee tries these in the order set in Settings and labels every answer with its source:

1. **On your computer**: Chrome's built-in AI (Gemini Nano) where available. Nothing leaves
   the machine.
2. **Your own key**: Google Gemini, Groq, OpenRouter or OpenAI. Keys stay in the browser
   and requests go straight to that provider.
3. **Marquee Free**: a small hosted backend that gives up to 40 answers a day with no
   sign-up. It isn't part of this repository; builds point at it with `WXT_GUEST_API_URL`
   (default `http://localhost:8787`), and the switch in Settings turns it off.

## Build it

Needs Node 20 or later.

```sh
npm install
npm run dev        # Chrome with the extension loaded, reloading on change
npm run build      # production build in .output/chrome-mv3
npm test           # unit tests (vitest)
npm run check      # typecheck
```

To load a build by hand: open `chrome://extensions`, turn on Developer mode, click
**Load unpacked** and choose `.output/chrome-mv3`.

## Layout

| Path | What's there |
|---|---|
| `entrypoints/background.ts` | Shortcut, right-click menu, opening the panel, page capture |
| `entrypoints/snip.ts` | The overlay you drag the box on |
| `entrypoints/selection.content.ts` | The Ask Marquee button next to highlighted text |
| `entrypoints/sidepanel/` | The panel: chat, answer styles, settings |
| `lib/providers/` | On-device, Gemini, OpenAI-compatible (Groq, OpenRouter, OpenAI) |
| `lib/guest.ts` | The Marquee Free client |
| `lib/router.ts` | Picks the first ready answer source and falls through on errors |
| `site/` | The website, a static page deployed as is |
| `store/` | Chrome Web Store listing text, images and the scripts that make them |

## Licence

MIT. See [LICENSE](LICENSE).
