// SPDX-License-Identifier: MIT
// Product analytics (PostHog). Anonymous, no cookies, respects Do Not Track
// and Global Privacy Control, and can be switched off in Settings.
import type { PostHog } from 'posthog-js';
import { APP_VERSION, POSTHOG_HOST, POSTHOG_KEY, isProductionHost } from '../config';
import { load, save } from './storage';
import { virtualUrl } from './virtual-url';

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
    // Web Vitals ship inside posthog-js; bundle them so nothing loads from PostHog's CDN (blocked by our CSP)
    await import('posthog-js/dist/web-vitals');
    const mod = await import('posthog-js');
    const posthog = mod.default;
    posthog.init(POSTHOG_KEY, {
      api_host: POSTHOG_HOST,
      // record hash routes (#/line/1050) as real paths (/line/1050) on every event,
      // so Web analytics shows each view as its own page
      before_send: (event) => {
        if (event?.properties) {
          const url = virtualUrl(location.href);
          event.properties.$current_url = url;
          try {
            event.properties.$pathname = new URL(url).pathname;
          } catch {
            /* keep PostHog's value */
          }
        }
        return event;
      },
      capture_performance: { web_vitals: true, web_vitals_attribution: false, network_timing: false },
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
  // $current_url and $pathname are set in before_send (virtualUrl)
  track('$pageview');
}

export function setAnalyticsOptOut(out: boolean): void {
  save('analyticsOptOut', out);
  if (out && ph) ph.opt_out_capturing();
  if (!out) void initAnalytics();
}
