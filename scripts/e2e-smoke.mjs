#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// End-to-end smoke test: serves dist/ with the production security headers
// from public/_headers and drives the main flows in Chromium. Fails on any
// console error, page error or CSP violation.
//
//   npm run build && npm run test:e2e
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { chromium, devices } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const headersFile = readFileSync(join(root, 'public/_headers'), 'utf8');
const globalHeaders = {};
let inGlobal = false;
for (const line of headersFile.split('\n')) {
  if (/^\/\*\s*$/.test(line)) { inGlobal = true; continue; }
  if (/^\S/.test(line)) inGlobal = false;
  const m = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(line);
  if (inGlobal && m) globalHeaders[m[1]] = m[2];
}
// HSTS and upgrade-insecure-requests do not make sense on http://localhost
delete globalHeaders['Strict-Transport-Security'];
globalHeaders['Content-Security-Policy'] = globalHeaders['Content-Security-Policy'].replace('; upgrade-insecure-requests', '');

const server = await preview({ root, preview: { port: 4180, strictPort: true, headers: globalHeaders }, logLevel: 'error' });
const base = 'http://localhost:4180';
const browser = await chromium.launch();
const problems = [];
let passed = 0;

async function check(name, ctxOpts, fn) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`${name}: console error: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`${name}: page error: ${e.message}`));
  try {
    await fn(page);
    passed++;
    console.log(`ok   ${name}`);
  } catch (e) {
    problems.push(`${name}: ${e.message.split('\n')[0]}`);
    console.log(`FAIL ${name}`);
  } finally {
    await ctx.close();
  }
}

const desktop = { viewport: { width: 1366, height: 860 } };
const phone = { ...devices['iPhone 13'] };

await check('home renders map and panel', desktop, async (p) => {
  await p.goto(base + '/');
  await p.waitForSelector('.leaflet-container');
  await p.waitForSelector('text=Get directions');
  const lines = await p.locator('path.m-line').count();
  if (lines < 15) throw new Error(`expected transit lines on the map, got ${lines}`);
});

await check('search and plan a trip', desktop, async (p) => {
  await p.goto(base + '/#/directions');
  await p.fill('#from', 'airport');
  await p.click('.sb-opt >> nth=0');
  await p.fill('#to', 'washington beach');
  await p.click('.sb-opt >> nth=0');
  await p.waitForSelector('.itin-card');
  const n = await p.locator('.itin-card').count();
  if (n < 1) throw new Error('no itineraries');
  await p.click('.itin-card >> nth=0');
  await p.waitForSelector('.step-ride');
  await p.waitForSelector('path.m-itin-ride');
});

await check('deep link to a line', desktop, async (p) => {
  await p.goto(base + '/#/line/1050');
  await p.waitForSelector('.strip-stop');
  const n = await p.locator('.strip-stop').count();
  if (n < 20) throw new Error(`1050 should list its stops, got ${n}`);
});

await check('ferry trip to Dalton Island', desktop, async (p) => {
  await p.goto(base + '/#/directions?from=district:ocean-beach&to=district:dalton-island');
  await p.waitForSelector('.itin-card');
  const txt = await p.locator('.itin-list').innerText();
  if (!/F\b/.test(txt)) throw new Error('expected the ferry in the options');
});

await check('report form validates and saves', desktop, async (p) => {
  await p.goto(base + '/#/report?stop=st-downtown');
  await p.click('button:has-text("Save report")');
  await p.waitForSelector('.form-error');
  await p.click('.chip-radio >> nth=0');
  await p.fill('input[placeholder="13:52"]', '13:52');
  await p.fill('input[placeholder="14:10"]', '14:10');
  await p.click('button:has-text("Save report")');
  await p.waitForSelector('.form-ok');
});

await check('settings clock runs', desktop, async (p) => {
  await p.goto(base + '/#/settings?focus=clock');
  await p.fill('input[placeholder="14:05"]', '09:30');
  await p.click('button:has-text("Set clock")');
  await p.waitForSelector('.clock-chip:not(.is-unset)');
});

await check('bad deep links fail safely', desktop, async (p) => {
  await p.goto(base + '/#/line/%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E');
  await p.waitForSelector('text=was not found');
  await p.goto(base + '/#/directions?from=pt:99999,1&to=place:%3Cscript%3E');
  await p.waitForSelector('.directions');
});

await check('mobile layout and sheet', phone, async (p) => {
  await p.goto(base + '/');
  await p.waitForSelector('.nav-item');
  await p.click('.nav-item:has-text("Lines")');
  await p.waitForSelector('.row');
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  if (overflow) throw new Error('horizontal overflow on phone');
});

await check('PDF and static files are served', desktop, async (p) => {
  for (const path of ['/manifest.webmanifest', '/favicon.svg', '/og.png', '/.well-known/security.txt', '/maps/vct-1050.pdf']) {
    const r = await p.request.get(base + path);
    if (!r.ok()) throw new Error(`${path} -> ${r.status()}`);
  }
});

await browser.close();
await new Promise((r) => server.httpServer.close(r));
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n` + problems.map((x) => ' - ' + x).join('\n'));
  process.exit(1);
}
console.log(`\nall ${passed} checks passed`);
