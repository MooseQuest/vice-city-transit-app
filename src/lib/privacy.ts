// SPDX-License-Identifier: MIT
// The visitor's privacy choices, shared by analytics (PostHog) and error
// monitoring (Sentry): the Settings switch, Do Not Track and Global Privacy
// Control. When any of them says no, neither one sends anything.
import { load } from './storage';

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

/** True when the visitor allows anonymous analytics and error reports. */
export function telemetryAllowed(): boolean {
  return !analyticsOptedOut() && !privacySignal();
}
