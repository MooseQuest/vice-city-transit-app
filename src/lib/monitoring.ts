// SPDX-License-Identifier: MIT
// Error and performance monitoring (Sentry). Off entirely when the visitor
// opts out in Settings or their browser sends Do Not Track or Global Privacy
// Control. When on, it collects no IP address or user details, no headers,
// cookies or query strings, and no session replay.
import { APP_VERSION, SENTRY_DSN, isProductionHost } from '../config';
import { telemetryAllowed } from './privacy';

type SentryModule = typeof import('./sentry-lite');
let sentry: SentryModule | null = null;
let starting = false;

/**
 * Sentry loads once the page is idle, after the first paint. Errors before
 * then are kept here (a few at most) and sent when it starts, so loading it
 * later loses nothing.
 */
const early: unknown[] = [];
const keep = (e: Event) => {
  if (early.length >= 10) return;
  early.push(e instanceof PromiseRejectionEvent ? e.reason : (e as ErrorEvent).error ?? (e as ErrorEvent).message);
};
export function bufferEarlyErrors(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('error', keep);
  window.addEventListener('unhandledrejection', keep);
}
function stopBuffering(): void {
  window.removeEventListener('error', keep);
  window.removeEventListener('unhandledrejection', keep);
}

export function monitoringAllowed(): boolean {
  return !!SENTRY_DSN && isProductionHost() && telemetryAllowed();
}

export async function initMonitoring(): Promise<void> {
  if (sentry || starting || !monitoringAllowed()) return;
  starting = true;
  try {
    const Sentry = await import('./sentry-lite');
    if (!monitoringAllowed()) return; // switched off while the SDK was loading
    Sentry.init({
      dsn: SENTRY_DSN,
      release: `vice-city-web@${APP_VERSION}`,
      environment: 'production',
      integrations: [Sentry.browserTracingIntegration()],
      // keep well inside the free tier
      tracesSampleRate: 0.1,
      tracePropagationTargets: [],
      // no IP address (sessions and events), user details, headers, cookies, query strings or bodies
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, urlQueryParams: false, httpBodies: [] },
      beforeSend(event) {
        if (event.request?.headers) delete event.request.headers;
        if (event.user) delete event.user;
        return event;
      },
    });
    sentry = Sentry;
    // from here Sentry's own handlers catch errors; send the ones from before it loaded
    stopBuffering();
    for (const e of early.splice(0)) Sentry.captureException(e);
  } catch {
    /* monitoring must never break the app */
  } finally {
    starting = false;
  }
}

/** Stop sending right away, for example when the visitor switches analytics off. */
export async function stopMonitoring(): Promise<void> {
  const s = sentry;
  sentry = null;
  try {
    await s?.close();
  } catch {
    /* ignore */
  }
}
