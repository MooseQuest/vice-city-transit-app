import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyticsOptedOut, privacySignal, telemetryAllowed } from '../src/lib/privacy';

function stubStorage(values: Record<string, string> = {}) {
  const m = new Map(Object.entries(values));
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  });
}

describe('privacy choices (analytics and error monitoring)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('allows telemetry when nothing says no', () => {
    stubStorage();
    vi.stubGlobal('navigator', {});
    expect(telemetryAllowed()).toBe(true);
  });

  it('honors Global Privacy Control and Do Not Track', () => {
    stubStorage();
    vi.stubGlobal('navigator', { globalPrivacyControl: true });
    expect(privacySignal()).toBe(true);
    expect(telemetryAllowed()).toBe(false);
    vi.stubGlobal('navigator', { doNotTrack: '1' });
    expect(telemetryAllowed()).toBe(false);
  });

  it('honors the Settings switch', () => {
    stubStorage({ 'vct:analyticsOptOut': 'true' });
    vi.stubGlobal('navigator', {});
    expect(analyticsOptedOut()).toBe(true);
    expect(telemetryAllowed()).toBe(false);
  });
});
