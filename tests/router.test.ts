import { describe, expect, it } from 'vitest';
import { MarqueeError } from '@/lib/errors';
import { route, shouldFallBack } from '@/lib/router';
import type { ProviderId, Readiness } from '@/lib/types';

const order: ProviderId[] = ['on-device', 'gemini', 'groq', 'openrouter', 'openai'];
const ready: Readiness = { ready: true };
const noKey: Readiness = { ready: false, reason: 'no-key' };

describe('route', () => {
  it('prefers the on-device model when it is ready', () => {
    const r = route(order, { 'on-device': ready, gemini: ready, groq: noKey });
    expect(r).toEqual({ chosen: 'on-device', fallbacks: ['gemini'] });
  });

  it('skips on-device when it needs a download and uses the next keyed provider', () => {
    const r = route(order, {
      'on-device': { ready: false, reason: 'needs-download' },
      gemini: noKey,
      groq: ready,
      openai: ready,
    });
    expect(r).toEqual({ chosen: 'groq', fallbacks: ['openai'] });
  });

  it('respects the user order', () => {
    const r = route(['openai', 'groq'], { openai: ready, groq: ready });
    expect(r.chosen).toBe('openai');
  });

  it('explains the download when nothing else is set up', () => {
    expect(() => route(order, { 'on-device': { ready: false, reason: 'needs-download' } })).toThrow(/one-time download/);
  });

  it('explains unsupported devices', () => {
    try {
      route(order, { 'on-device': { ready: false, reason: 'unsupported' } });
      expect.unreachable();
    } catch (e) {
      expect((e as MarqueeError).code).toBe('no-provider');
      expect((e as Error).message).toMatch(/free tiers/);
    }
  });
});

describe('shouldFallBack', () => {
  it('moves on for rate limits and outages', () => {
    expect(shouldFallBack(new MarqueeError('rate-limit', ''))).toBe(true);
    expect(shouldFallBack(new MarqueeError('server', ''))).toBe(true);
    expect(shouldFallBack(new MarqueeError('unsupported', ''))).toBe(true);
  });
  it('stops for a bad key or a user cancel', () => {
    expect(shouldFallBack(new MarqueeError('auth', ''))).toBe(false);
    expect(shouldFallBack(new MarqueeError('aborted', ''))).toBe(false);
  });
});
