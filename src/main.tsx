// SPDX-License-Identifier: MIT
import { render } from 'preact';
import { App } from './app';
import { initAnalytics, track } from './lib/analytics';
import { initMonitoring } from './lib/monitoring';
import './styles.css';

void initMonitoring();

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

void stylesApplied().then(() => render(<App />, document.getElementById('app')!));
// analytics after first paint
setTimeout(() => {
  void initAnalytics().then(() => track('app_loaded', { standalone: matchMedia('(display-mode: standalone)').matches }));
}, 0);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* offline support is optional */
    });
  });
}
