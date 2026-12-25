import { describe, expect, it } from 'vitest';
import { fitWithin, rectFromPoints, selectionToImageRect } from '@/lib/crop';

describe('selectionToImageRect', () => {
  const viewport = { width: 1000, height: 800 };

  it('scales by the screenshot/viewport ratio (2x display)', () => {
    const image = { width: 2000, height: 1600 };
    expect(selectionToImageRect({ x: 10, y: 20, width: 100, height: 50 }, viewport, image)).toEqual({
      x: 20,
      y: 40,
      width: 200,
      height: 100,
    });
  });

  it('handles fractional scale from page zoom (1.25x)', () => {
    const image = { width: 1250, height: 1000 };
    expect(selectionToImageRect({ x: 3, y: 3, width: 101, height: 41 }, viewport, image)).toEqual({
      x: 4,
      y: 4,
      width: 126,
      height: 51,
    });
  });

  it('clamps a selection that runs off the edge', () => {
    const image = { width: 1000, height: 800 };
    expect(selectionToImageRect({ x: 950, y: 780, width: 200, height: 200 }, viewport, image)).toEqual({
      x: 950,
      y: 780,
      width: 50,
      height: 20,
    });
  });

  it('rejects a click-sized selection', () => {
    expect(selectionToImageRect({ x: 5, y: 5, width: 4, height: 30 }, viewport, viewport)).toBeNull();
  });

  it('rejects a selection entirely outside the image', () => {
    expect(selectionToImageRect({ x: 2000, y: 0, width: 50, height: 50 }, viewport, viewport)).toBeNull();
  });

  it('rejects a zero viewport instead of dividing by zero', () => {
    expect(selectionToImageRect({ x: 0, y: 0, width: 50, height: 50 }, { width: 0, height: 0 }, viewport)).toBeNull();
  });
});

describe('fitWithin', () => {
  it('leaves small images alone', () => {
    expect(fitWithin({ width: 800, height: 600 })).toEqual({ width: 800, height: 600 });
  });
  it('shrinks the longest side to the limit and keeps the aspect ratio', () => {
    expect(fitWithin({ width: 3200, height: 1000 }, 1600)).toEqual({ width: 1600, height: 500 });
  });
  it('never returns a zero dimension for a very thin strip', () => {
    expect(fitWithin({ width: 10000, height: 2 }, 1600)).toEqual({ width: 1600, height: 1 });
  });
});

describe('rectFromPoints', () => {
  it('normalises a drag up and to the left', () => {
    expect(rectFromPoints(100, 100, 40, 60)).toEqual({ x: 40, y: 60, width: 60, height: 40 });
  });
});
