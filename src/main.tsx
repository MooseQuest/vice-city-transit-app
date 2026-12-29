// SPDX-License-Identifier: MIT
import { render } from 'preact';
import { App } from './app';
import { initAnalytics, track } from './lib/analytics';
import { bufferEarlyErrors, initMonitoring } from './lib/monitoring';
import './styles.css';

// errors before Sentry loads (it waits for an idle moment) are kept and sent then
bufferEarlyErrors();

/**
 * Safari may run module scripts before the stylesheet has applied. Wait (briefly)
 * until our CSS is in effect so nothing measures an unstyled layout.
 */
function stylesApplied(): Promise<void> {
  const t0 = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      const ok = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() !== '';
      if (ok || Date.now() - t0 > 4000) resolve();
      else setTimeout(check, 16);
    };
    check();
  });
}

/** Run once the browser has a quiet moment (Safari has no requestIdleCallback). */
function whenIdle(fn: () => void): void {
  if ('requestIdleCallback' in window) window.requestIdleCallback(() => fn(), { timeout: 4000 });
  else setTimeout(fn, 1500);
}

void stylesApplied().then(() => {
  render(<App />, document.getElementById('app')!);
  // the static frame in index.html stood in until now
  document.getElementById('shell')?.remove();
  // analytics and error monitoring wait until the map is up and the page is idle
  whenIdle(() => {
    void initMonitoring();
    void initAnalytics().then(() => track('app_loaded', { standalone: matchMedia('(display-mode: standalone)').matches }));
  });
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* offline support is optional */
    });
  });
}
