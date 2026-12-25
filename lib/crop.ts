export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Smallest snip we accept, in CSS pixels. Anything smaller is almost always a stray click. */
export const MIN_SNIP_CSS_PX = 8;

/** Longest side we send to a model. Bigger images cost tokens and rarely read better. */
export const MAX_UPLOAD_SIDE = 1600;

/**
 * Map a selection made in CSS pixels onto the captured screenshot.
 *
 * The scale comes from screenshot width / viewport width rather than devicePixelRatio,
 * because page zoom changes devicePixelRatio but the capture is always of the viewport.
 * Returns null when the selection is too small or lies outside the image.
 */
export function selectionToImageRect(selection: Rect, viewport: Size, image: Size): Rect | null {
  if (viewport.width <= 0 || viewport.height <= 0) return null;
  if (selection.width < MIN_SNIP_CSS_PX || selection.height < MIN_SNIP_CSS_PX) return null;

  const sx = image.width / viewport.width;
  const sy = image.height / viewport.height;

  const left = clamp(Math.round(selection.x * sx), 0, image.width);
  const top = clamp(Math.round(selection.y * sy), 0, image.height);
  const right = clamp(Math.round((selection.x + selection.width) * sx), 0, image.width);
  const bottom = clamp(Math.round((selection.y + selection.height) * sy), 0, image.height);

  const width = right - left;
  const height = bottom - top;
  if (width < 1 || height < 1) return null;
  return { x: left, y: top, width, height };
}

/** Scale a size down (never up) so its longest side is at most `maxSide`. */
export function fitWithin(size: Size, maxSide = MAX_UPLOAD_SIDE): Size {
  const longest = Math.max(size.width, size.height);
  if (longest <= maxSide) return { ...size };
  const k = maxSide / longest;
  return {
    width: Math.max(1, Math.round(size.width * k)),
    height: Math.max(1, Math.round(size.height * k)),
  };
}

/** Normalise a drag from any direction into a rect with positive width and height. */
export function rectFromPoints(ax: number, ay: number, bx: number, by: number): Rect {
  return {
    x: Math.min(ax, bx),
    y: Math.min(ay, by),
    width: Math.abs(bx - ax),
    height: Math.abs(by - ay),
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
