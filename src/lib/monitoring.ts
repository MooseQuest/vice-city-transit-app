// SPDX-License-Identifier: MIT
// Error and performance monitoring (Sentry). No PII, no session replay.
import { APP_VERSION, SENTRY_DSN, isProductionHost } from '../config';
import { analyticsOptedOut } from './analytics';

export async function initMonitoring(): Promise<void> {
  if (!SENTRY_DSN || !isProductionHost()) return;
  try {
    const Sentry = await import('@sentry/browser');
    Sentry.init({
      dsn: SENTRY_DSN,
      release: `vice-city-web@${APP_VERSION}`,
      environment: 'production',
      integrations: [Sentry.browserTracingIntegration()],
      // keep well inside the free tier
      tracesSampleRate: analyticsOptedOut() ? 0 : 0.1,
      tracePropagationTargets: [],
      beforeSend(event) {
        if (event.request?.headers) delete event.request.headers;
        return event;
      },
    });
  } catch {
    /* monitoring must never break the app */
  }
}
