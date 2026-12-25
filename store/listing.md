# Chrome Web Store listing: Marquee

Everything to paste into the Chrome Web Store developer dashboard, in the order the
dashboard asks for it. Images are in `store/images/`.

---

## Store listing tab

**Name** (from the manifest, 75 characters at most)

```
Marquee – Screenshot AI: Snip, Ask & Solve Anything
```

**Summary** (from the manifest, 132 characters at most)

```
Snip any part of a page or highlight text and ask AI. Explain, summarize, translate or solve it. Free, with no sign-up.
```

**Description**

```
Snip any part of a web page, or highlight text, and ask AI about it. The answer appears in a side panel next to the page, so you never lose your place.

THREE WAYS TO ASK
• Snip an area: press Alt+Shift+S (⌥⇧S on a Mac) or click Snip, then drag a box around a question, chart, diagram, maths problem or error message.
• Highlight text: select any text and click the Ask Marquee button that appears beside it.
• Summarize a page: get the main points of a long article, thread or document.

ANSWERS THE WAY YOU WANT THEM
• Explain: what it shows, in short paragraphs and lists.
• Quick: the direct answer in three sentences or fewer.
• Step by step: maths and homework worked through so you can follow the method.
• Code: what's wrong in code, a stack trace or an error, with a fixed version.
Click a different style after an answer to have it rewritten, ask follow-up questions, or tap Simpler, Give an example or Go deeper. Maths is shown properly, with formulas and equations.

FREE, THREE WAYS
Marquee uses the first of these that can answer, in an order you choose:
1. On your computer: where Chrome's built-in AI is available, answers are worked out on your own machine and your snip never leaves it.
2. Your own key: add a free Google Gemini or Groq key, or an OpenRouter or OpenAI key. Requests go straight from your browser to that company.
3. Marquee Free: up to 40 answers a day with nothing to set up. No account needed.
Every answer is labelled with where it came from.

PRIVATE BY DESIGN
• No account, no ads, no analytics, no tracking. Nothing is sold.
• Marquee looks at a page only when you snip it, highlight text on it or ask for a summary.
• Chats aren't saved; closing the panel clears them.
• Marquee Free passes your question to an AI provider and keeps none of it, only a daily count of answers.
Full privacy policy: https://marquee-wine-psi.vercel.app/privacy.html

Works in Chrome and Brave. Chrome doesn't let extensions read its own pages (such as settings or the Web Store), so those can't be snipped.
```

**Category**: Productivity → Tools. (Education is the alternative if students turn out to be the main audience.)

**Language**: English

**Images**

| Slot | File | Size |
|---|---|---|
| Store icon | `public/icon/128.png` | 128×128 |
| Screenshot 1 | `store/images/1-snip.png` | 1280×800 |
| Screenshot 2 | `store/images/2-highlight.png` | 1280×800 |
| Screenshot 3 | `store/images/3-steps.png` | 1280×800 |
| Screenshot 4 | `store/images/4-code.png` | 1280×800 |
| Screenshot 5 | `store/images/5-free.png` | 1280×800 |
| Small promo tile | `store/images/promo-440x280.png` | 440×280 |
| Marquee promo tile | `store/images/marquee-1400x560.png` | 1400×560 |

The screenshots are the real extension, with real answers from Marquee Free, on sample
pages from `store/demo-pages/`. Regenerate them with `store/capture.mjs` then
`store/compose.mjs` (each file says how to run it).

**Official URL**: none until there's a domain. **Homepage URL**: `https://marquee-wine-psi.vercel.app/`.
**Support URL**: `https://marquee-wine-psi.vercel.app/#faq`, or the contact email once there is one.

---

## Privacy practices tab

**Single purpose**

```
Marquee answers questions about what is on the web page you are looking at: an area you snip, text you highlight, or the whole page when you ask for a summary. Answers appear in the side panel.
```

**Permission justifications**

| Permission | Justification to paste |
|---|---|
| `sidePanel` | Marquee's answers and chat are shown in the side panel next to the page the user is asking about. |
| `activeTab` | When the user presses the snip shortcut or uses the right-click menu, Marquee captures the visible part of that tab so the user can choose the area to ask about. |
| `scripting` | Injects the snip overlay (the box the user drags) and, when asked, reads the page's visible text for a summary. Only on the user's request, on the current tab. |
| `storage` | Stores the user's settings, any API keys they choose to add, and a random install ID used for the free answer allowance, all in the browser. |
| `contextMenus` | Adds "Ask Marquee about…", "Snip an area with Marquee" and "Ask Marquee about this page" to the right-click menu. |
| Host permission `<all_urls>` | Shows the "Ask Marquee" button next to text the user highlights on any site, and lets the panel's Snip and Summarize buttons work on the page the user is on (clicks inside a side panel do not grant activeTab). Page content is read only when the user highlights text, snips or asks for a summary. |
| Host permissions for the AI providers and our server | Sends the user's question to the answer source they use: their own key's provider (Google, Groq, OpenRouter, OpenAI) or Marquee Free. |

**Remote code**: No. All code is in the package. (The Marquee Free security check runs in a
page hosted by our server, framed by the side panel; it isn't code executed by the extension.)

**Data usage** (tick these)

- **Website content**: yes. Snips, highlighted text and page text are sent to the chosen AI
  source to answer the user's question.
- **Location**: yes, IP address. Marquee Free uses the connection's IP address, stored only
  as a keyed hash, to enforce the per-network daily limit.
- Everything else (personally identifiable information, health, financial, authentication,
  personal communications, user activity, web history): **no**.

Then tick all three certifications: not sold to third parties; not used or transferred for
purposes unrelated to the single purpose; not used to determine creditworthiness or for
lending.

**Privacy policy URL**: `https://marquee-wine-psi.vercel.app/privacy.html`

---

## Before submitting

- [x] Guest backend live at https://marquee-guest.marquee-guest.workers.dev; the zip is built
      with `WXT_GUEST_API_URL=https://marquee-guest.marquee-guest.workers.dev npm run zip`.
- [x] Website live at https://marquee-wine-psi.vercel.app (personal Vercel). When a domain is
      mapped, swap it in for that address everywhere above.
- [x] Privacy policy names Hamza Shaikh, contact shaikhhamza157@gmail.com.
- [ ] Rotate the Turnstile secret and the Gemini key (both were pasted in chat), then set the
      new values with `worker/set-secret.sh <NAME>`.
- [ ] Upload a draft to get the extension's store ID, then set the worker's
      `ALLOWED_ORIGINS` to `chrome-extension://<that id>` and redeploy.
- [ ] Bump the version in `package.json` if the draft package was already uploaded.
