#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Opens the deployed site in a real browser engine and reports what a visitor
// gets: response headers, anything injected into the HTML by the host, CSP
// violations, console errors, and whether the map actually drew.
// Telemetry requests are intercepted so checks do not count as visits.
//
//   VCT_BROWSER=webkit VCT_URL=https://vicecity.moosequest.app node scripts/live-check.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const url = process.env.VCT_URL || 'https://vicecity.moosequest.app/';
const engineName = process.env.VCT_BROWSER || 'webkit';
const outDir = 'test-results';
mkdirSync(outDir, { recursive: true });
const browser = await { chromium, firefox, webkit }[engineName].launch();
console.log(`== ${engineName} ${browser.version()} -> ${url}`);
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  userAgent:
    engineName === 'webkit'
      ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
      : undefined,
});
await ctx.addInitScript(() => {
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => {
    window.__csp.push(`${e.effectiveDirective} blocked ${e.blockedURI || 'inline'} at ${e.sourceFile || ''}:${e.lineNumber || ''} sample=${(e.sample || '').slice(0, 80)}`);
  });
});
await ctx.route(/i\.posthog\.com|ingest\.(us\.)?sentry\.io/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text().slice(0, 300)}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
page.on('requestfailed', (r) => logs.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));

const res = await page.goto(url, { waitUntil: 'load' });
console.log(`status ${res.status()}`);
const h = res.headers();
for (const k of ['content-type', 'content-security-policy', 'cache-control', 'server', 'cf-cache-status', 'x-content-type-options']) console.log(`  ${k}: ${h[k] ?? '(none)'}`);
const html = await res.text();
const scripts = [...html.matchAll(/<script[^>]*>/g)].map((m) => m[0]);
console.log(`  html bytes ${html.length}; script tags: ${scripts.join(' | ')}`);
if (/cdn-cgi|cloudflareinsights|rocket|__cf/i.test(html)) console.log('  NOTE: host-injected markup found in HTML');
await page.waitForTimeout(5000);

const diag = await page.evaluate(() => {
  const map = document.querySelector('.map');
  const r = map?.getBoundingClientRect();
  const bbox = (el) => { try { const b = el.getBBox(); return [Math.round(b.width), Math.round(b.height)]; } catch { return null; } };
  const water = [...document.querySelectorAll('path.m-water')].map(bbox).filter(Boolean).sort((a, b) => b[0] * b[1] - a[0] * a[1]);
  const lines = [...document.querySelectorAll('path.m-line')];
  const css = [...document.styleSheets].map((s) => { try { return `${s.href || 'inline'}:${s.cssRules.length}`; } catch { return `${s.href}:blocked`; } });
  return {
    title: document.title,
    appChildren: document.getElementById('app')?.children.length,
    map: r && [Math.round(r.width), Math.round(r.height)],
    leaflet: !!document.querySelector('.leaflet-container'),
    mapPane: document.querySelector('.leaflet-map-pane')?.style.transform,
    water: water[0],
    lines: lines.length,
    lineBox: lines[0] && bbox(lines[0]),
    stylesheets: css,
    sw: navigator.serviceWorker?.controller ? 'controlled' : 'not controlled',
    csp: window.__csp,
  };
});
console.log('  diagnostics:', JSON.stringify(diag, null, 1));
console.log('  console:\n   ' + (logs.join('\n   ') || '(none)'));
await page.screenshot({ path: join(outDir, `live-${engineName}.png`), caret: 'initial' });

// second visit: now served through the service worker
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(3000);
const again = await page.evaluate(() => ({ lines: document.querySelectorAll('path.m-line').length, sw: navigator.serviceWorker?.controller ? 'controlled' : 'not controlled', csp: window.__csp }));
console.log('  reload:', JSON.stringify(again));
await page.screenshot({ path: join(outDir, `live-${engineName}-reload.png`), caret: 'initial' });
// a missing file should be a 404, not the app page (see public/404.html)
const missing = await page.request.get(new URL('/assets/vct-live-check-missing.js', url).href);
const missingType = missing.headers()['content-type'] || '';
console.log(`  missing asset: ${missing.status()} ${missingType}${missing.status() === 200 && missingType.includes('text/html') ? '  NOTE: answered with a page' : ''}`);
await browser.close();
const ok = diag.leaflet && diag.lines >= 15 && diag.water && diag.water[0] > 100 && again.lines >= 15;
console.log(ok ? 'RESULT: map drawn' : 'RESULT: MAP NOT DRAWN');
process.exit(ok ? 0 : 1);
