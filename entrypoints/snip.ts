import { browser } from 'wxt/browser';
import { MIN_SNIP_CSS_PX, rectFromPoints } from '@/lib/crop';
import type { RuntimeMessage } from '@/lib/messages';

/*
 * The selection overlay. Injected on demand (never on every page), drawn inside a closed
 * shadow root so the page's CSS can't touch it, and removed before the screenshot is
 * taken so it never appears in the snip.
 */
export default defineUnlistedScript(() => {
  const w = window as typeof window & { __marqueeSnipActive?: boolean };
  if (w.__marqueeSnipActive) return;
  w.__marqueeSnipActive = true;

  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      .layer { position: fixed; inset: 0; cursor: crosshair; background: rgba(8, 10, 20, .45); user-select: none; }
      .layer.dragging { background: transparent; }
      /* The "marching ants" border: two dashed gradients scrolling in opposite directions. */
      .box {
        position: fixed; display: none; border-radius: 2px;
        box-shadow: 0 0 0 100vmax rgba(8, 10, 20, .45);
        background:
          linear-gradient(90deg, #fff 50%, #2f5bff 0) top / 12px 2px repeat-x,
          linear-gradient(90deg, #fff 50%, #2f5bff 0) bottom / 12px 2px repeat-x,
          linear-gradient(0deg, #fff 50%, #2f5bff 0) left / 2px 12px repeat-y,
          linear-gradient(0deg, #fff 50%, #2f5bff 0) right / 2px 12px repeat-y;
        animation: ants .6s linear infinite;
      }
      @keyframes ants {
        to { background-position: 12px 0, -12px 100%, 0 -12px, 100% 12px; }
      }
      .size {
        position: absolute; right: 0; bottom: -28px; padding: 3px 8px; border-radius: 6px;
        background: #2f5bff; color: #fff; font: 600 12px/1.4 system-ui, sans-serif; white-space: nowrap;
      }
      .hint {
        position: fixed; top: 16px; left: 50%; transform: translateX(-50%);
        display: flex; gap: 10px; align-items: center; padding: 9px 14px; border-radius: 999px;
        background: #0b0d14; color: #fff; font: 500 14px/1.3 system-ui, sans-serif;
        box-shadow: 0 6px 24px rgba(0, 0, 0, .35); pointer-events: none;
      }
      .hint b { color: #9db1ff; font-weight: 600; }
      kbd { font: 600 12px system-ui, sans-serif; padding: 2px 6px; border-radius: 4px; background: #262b3d; }
      @media (prefers-reduced-motion: reduce) { .box { animation: none; } }
    </style>
    <div class="layer">
      <div class="box"><span class="size"></span></div>
      <div class="hint"><b>Marquee</b> Drag around what you want to ask about <kbd>Esc</kbd></div>
    </div>`;
  document.documentElement.append(host);

  const layer = root.querySelector<HTMLDivElement>('.layer')!;
  const box = root.querySelector<HTMLDivElement>('.box')!;
  const size = root.querySelector<HTMLSpanElement>('.size')!;
  let start: { x: number; y: number } | null = null;

  const cleanup = () => {
    host.remove();
    removeEventListener('keydown', onKey, true);
    w.__marqueeSnipActive = false;
  };

  const send = (msg: RuntimeMessage) => browser.runtime.sendMessage(msg).catch(() => {});

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    cleanup();
    void send({ type: 'snip:cancelled' });
  };
  addEventListener('keydown', onKey, true);

  layer.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    start = { x: e.clientX, y: e.clientY };
    layer.setPointerCapture(e.pointerId);
    layer.classList.add('dragging');
    box.style.display = 'block';
    draw(e);
  });

  layer.addEventListener('pointermove', (e) => {
    if (start) draw(e);
  });

  layer.addEventListener('pointerup', async (e) => {
    if (!start) return;
    const rect = rectFromPoints(start.x, start.y, e.clientX, e.clientY);
    start = null;
    if (rect.width < MIN_SNIP_CSS_PX || rect.height < MIN_SNIP_CSS_PX) {
      // A click rather than a drag: reset and let them try again.
      box.style.display = 'none';
      layer.classList.remove('dragging');
      return;
    }
    cleanup();
    // Let the browser paint the page without the overlay before the screenshot.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    void send({
      type: 'snip:selected',
      rect,
      viewport: { width: innerWidth, height: innerHeight },
    });
  });

  function draw(e: PointerEvent) {
    if (!start) return;
    const r = rectFromPoints(start.x, start.y, e.clientX, e.clientY);
    Object.assign(box.style, {
      left: `${r.x}px`,
      top: `${r.y}px`,
      width: `${r.width}px`,
      height: `${r.height}px`,
    });
    size.textContent = `${Math.round(r.width)} × ${Math.round(r.height)}`;
  }
});
