// SPDX-License-Identifier: MIT
import { render } from 'preact';
import { App } from './app';
import { initAnalytics, track } from './lib/analytics';
import { initMonitoring } from './lib/monitoring';
import './styles.css';

void initMonitoring();
render(<App />, document.getElementById('app')!);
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
