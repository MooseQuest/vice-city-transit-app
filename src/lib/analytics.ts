// SPDX-License-Identifier: MIT
// Product analytics (PostHog). Anonymous, no cookies, respects Do Not Track
// and Global Privacy Control, and can be switched off in Settings.
import type { PostHog } from 'posthog-js';
import { APP_VERSION, POSTHOG_HOST, POSTHOG_KEY, isProductionHost } from '../config';
import { load, save } from './storage';

let ph: PostHog | null = null;
let queue: [string, Record<string, unknown> | undefined][] = [];
let started = false;

export function analyticsOptedOut(): boolean {
  return load<boolean>('analyticsOptOut', false);
}

export function privacySignal(): boolean {
  try {
    const n = navigator as Navigator & { globalPrivacyControl?: boolean; doNotTrack?: string };
    return n.globalPrivacyControl === true || n.doNotTrack === '1';
  } catch {
    return false;
  }
}

export function analyticsActive(): boolean {
  return !!POSTHOG_KEY && isProductionHost() && !analyticsOptedOut() && !privacySignal();
}

export async function initAnalytics(): Promise<void> {
  if (started || !analyticsActive()) return;
  started = true;
  try {
    const mod = await import('posthog-js');
    const posthog = mod.default;
    posthog.init(POSTHOG_KEY, {
      api_host: POSTHOG_HOST,
      persistence: 'localStorage',
      person_profiles: 'identified_only',
      autocapture: true,
      capture_pageview: false,
      capture_pageleave: true,
      respect_dnt: true,
      disable_session_recording: true,
      disable_surveys: true,
      disable_external_dependency_loading: true,
      advanced_disable_feature_flags: true,
      loaded: (p) => p.register({ app: 'vice-city-web', app_version: APP_VERSION }),
    });
    ph = posthog;
    for (const [e, p] of queue) ph.capture(e, p);
    queue = [];
  } catch {
    /* analytics must never break the app */
  }
}

export function track(event: string, props?: Record<string, unknown>): void {
  if (!analyticsActive()) return;
  if (ph) ph.capture(event, props);
  else if (queue.length < 50) queue.push([event, props]);
}

export function trackPageview(): void {
  track('$pageview', { $current_url: location.href });
}

export function setAnalyticsOptOut(out: boolean): void {
  save('analyticsOptOut', out);
  if (out && ph) ph.opt_out_capturing();
  if (!out) void initAnalytics();
}
