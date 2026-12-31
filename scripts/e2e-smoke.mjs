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
import { mkdirSync } from 'node:fs';
import { chromium, devices, firefox, webkit } from 'playwright';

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
const engines = { chromium, webkit, firefox };
const engineName = process.env.VCT_BROWSER || 'chromium';
// VCT_BROWSER_PATH runs a browser installed elsewhere (a machine with a different Playwright build)
const browser = await engines[engineName].launch(process.env.VCT_BROWSER_PATH ? { executablePath: process.env.VCT_BROWSER_PATH } : {});
const shotDir = join(root, 'test-results');
mkdirSync(shotDir, { recursive: true });
console.log(`browser: ${engineName} ${browser.version()}`);
const problems = [];
let passed = 0;

async function check(name, ctxOpts, fn, expected = null) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  let listening = true;
  page.on('console', (m) => {
    if (!listening) return;
    if (expected && expected.test(m.text())) return; // an error this check provokes on purpose
    if (m.type() === 'error') problems.push(`${name}: console error: ${m.text()}`);
    else if (m.type() === 'warning' && /security|policy|refused|blocked/i.test(m.text())) problems.push(`${name}: console warning: ${m.text()}`);
  });
  page.on('pageerror', (e) => listening && !(expected && expected.test(e.message)) && problems.push(`${name}: page error: ${e.message}`));
  try {
    await fn(page);
    passed++;
    console.log(`ok   ${name}`);
  } catch (e) {
    problems.push(`${name}: ${e.message.split('\n')[0]}`);
    console.log(`FAIL ${name}`);
  } finally {
    listening = false; // screenshots inject styles of their own, which the CSP blocks
    // caret: 'initial' stops Playwright injecting a caret-hiding <style>, which our CSP (rightly) blocks
    await page.screenshot({ path: join(shotDir, `${engineName}-${name.replace(/[^a-z0-9]+/gi, '-')}.png`), caret: 'initial' }).catch(() => {});
    await ctx.close();
  }
}

const desktop = { viewport: { width: 1366, height: 860 } };
const phone = { ...devices['iPhone 13'] };

async function mapDiagnostics(p) {
  return p.evaluate(() => {
    const map = document.querySelector('.map');
    const r = map?.getBoundingClientRect();
    const water = [...document.querySelectorAll('path.m-water')];
    const lines = [...document.querySelectorAll('path.m-line')];
    const bbox = (el) => { try { const b = el.getBBox(); return [Math.round(b.width), Math.round(b.height)]; } catch { return 'n/a'; } };
    const svg = document.querySelector('.leaflet-pane svg');
    const cs = water[0] ? getComputedStyle(water[0]) : null;
    return {
      map: r && [Math.round(r.width), Math.round(r.height)],
      mapPane: document.querySelector('.leaflet-map-pane')?.style.transform,
      svg: svg && { w: svg.getAttribute('width'), h: svg.getAttribute('height'), vb: svg.getAttribute('viewBox'), t: svg.style.transform },
      water: water.length,
      waterBox: water.map(bbox).filter(Array.isArray).sort((a, b) => b[0] * b[1] - a[0] * a[1])[0],
      waterD: water[0]?.getAttribute('d')?.slice(0, 60),
      waterFill: cs && [cs.fill, cs.fillOpacity, cs.display, cs.visibility],
      lines: lines.length,
      lineBox: lines[0] && bbox(lines[0]),
      bg: map && getComputedStyle(map).backgroundColor,
      labels: document.querySelectorAll('.m-label').length,
    };
  });
}

await check('home renders map and panel', desktop, async (p) => {
  await p.goto(base + '/');
  await p.waitForSelector('.leaflet-container');
  await p.waitForSelector('text=Get directions');
  await p.waitForTimeout(800);
  const d = await mapDiagnostics(p);
  console.log('     map diagnostics:', JSON.stringify(d));
  if (d.lines < 15) throw new Error(`expected transit lines on the map, got ${d.lines}`);
  if (!d.map || d.map[0] < 300 || d.map[1] < 300) throw new Error(`map container too small: ${d.map}`);
  if (!Array.isArray(d.waterBox) || d.waterBox[0] < 100) throw new Error(`water is not drawn: ${JSON.stringify(d.waterBox)}`);
  if (!Array.isArray(d.lineBox) || d.lineBox[0] + d.lineBox[1] < 50) throw new Error(`transit lines have no size: ${JSON.stringify(d.lineBox)}`);
});

await check('map draws when the stylesheet arrives late (Safari)', desktop, async (p) => {
  // Safari can run the app before CSS applies. Serve an empty stylesheet first,
  // then attach the real one, and make sure the map still draws.
  let cssUrl = '';
  await p.route(/\/assets\/style-[^/]+\.css$/, (r) => {
    cssUrl = r.request().url();
    return r.fulfill({ status: 200, contentType: 'text/css', body: '' });
  });
  await p.goto(base + '/');
  await p.waitForTimeout(1200);
  await p.unroute(/\/assets\/style-[^/]+\.css$/);
  await p.addStyleTag({ url: cssUrl + '?late=1' });
  await p.waitForSelector('path.m-line', { timeout: 8000 });
  await p.waitForTimeout(800);
  const d = await mapDiagnostics(p);
  if (!Array.isArray(d.waterBox) || d.waterBox[0] < 100) throw new Error(`water is not drawn: ${JSON.stringify(d.waterBox)}`);
  if (!Array.isArray(d.lineBox) || d.lineBox[0] + d.lineBox[1] < 50) throw new Error(`transit lines have no size: ${JSON.stringify(d.lineBox)}`);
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

await check('ETA from the stop sign is picked and used', desktop, async (p) => {
  // an entered ETA counts once the game clock is running
  await p.goto(base + '/#/settings');
  await p.selectOption('select[aria-label="Time on your HUD, hour"]', '14');
  await p.click('button:has-text("Set clock")');
  await p.waitForSelector('.form-ok');
  await p.goto(base + '/#/directions?from=district:ocean-beach&to=district:downtown');
  await p.click('.itin-card >> nth=0');
  await p.waitForSelector('.step-ride');
  await p.selectOption('.eta-entry select[aria-label$=", hour"] >> nth=0', '14');
  await p.selectOption('.eta-entry select[aria-label$=", minute"] >> nth=0', '10');
  await p.click('.eta-entry button:has-text("Use") >> nth=0');
  await p.waitForSelector('text=from the ETA you entered');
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
  await p.selectOption('select[aria-label="Game time now, hour"]', '13');
  await p.selectOption('select[aria-label="Game time now, minute"]', '52');
  await p.selectOption('select[aria-label="ETA shown, hour"]', '14');
  await p.selectOption('select[aria-label="ETA shown, minute"]', '10');
  await p.click('button:has-text("Save report")');
  await p.waitForSelector('.form-ok');
  const saved = await p.locator('.obs-list').innerText();
  if (!/seen 13:52, ETA 14:10/.test(saved)) throw new Error('saved report does not show 13:52 and 14:10');
});

await check('settings clock runs', desktop, async (p) => {
  await p.goto(base + '/#/settings?focus=clock');
  // the HUD time is picked, not typed: phones have no colon on the number pad
  await p.selectOption('select[aria-label="Time on your HUD, hour"]', '19');
  if ((await p.inputValue('select[aria-label="Time on your HUD, minute"]')) !== '0') throw new Error('picking the hour should fill in :00');
  await p.selectOption('select[aria-label="Time on your HUD, minute"]', '6');
  await p.click('button:has-text("Set clock")');
  await p.waitForSelector('.clock-chip:not(.is-unset)');
  const ok = await p.locator('.form-ok').innerText();
  if (!/19:0[67]/.test(ok)) throw new Error(`clock should run from 19:06, got: ${ok}`);
});

await check('story chapter is asked once and fades places that open later', desktop, async (p) => {
  await p.goto(base + '/');
  await p.waitForSelector('.story-card');
  await p.click('.story-card [role=radio]:has-text("Chapter 2")');
  await p.click('.story-card [role=radio]:has-text("Standard Edition")');
  await p.click('.story-card button:has-text("Done")');
  await p.waitForSelector('.story-card', { state: 'detached' });
  await p.reload();
  await p.waitForSelector('text=Get directions');
  if (await p.$('.story-card')) throw new Error('the story question came back after it was answered');
  // zoom in until the in-game places show; banks open in Chapter 3, so they are faded
  for (let i = 0; i < 4; i++) {
    await p.click('.leaflet-control-zoom-in');
    await p.waitForTimeout(300);
  }
  await p.waitForSelector('.m-show-pois .m-poi-wrap', { state: 'attached' });
  const n = await p.evaluate(() => ({ all: document.querySelectorAll('.m-poi-wrap').length, closed: document.querySelectorAll('.m-poi-wrap.is-closed').length }));
  if (n.all < 200 || n.closed < 20 || n.closed >= n.all) throw new Error(`unexpected in-game places on the map: ${JSON.stringify(n)}`);
  await p.goto(base + '/#/places?cat=bank');
  await p.waitForSelector('.places-list .row.is-closed');
  await p.click('.places-list .row >> nth=0');
  await p.waitForSelector('.place-detail .tag:has-text("From Chapter 3")');
  await p.click('button:has-text("Directions here")');
  await p.waitForSelector('.notice-closed');
  // moving on to Chapter 3 opens the banks
  await p.goto(base + '/#/settings?focus=story');
  await p.click('[role=radio]:has-text("Chapter 3")');
  await p.goto(base + '/#/places?cat=bank');
  await p.waitForSelector('.places-list .row');
  if (await p.$('.places-list .row.is-closed')) throw new Error('banks still look closed in Chapter 3');
  // WebKit notes on the reload that the page is not cross-origin isolated
}, /not cross-origin isolated/i);

await check('holiday themes follow the date and can be turned off', desktop, async (p) => {
  const theme = () =>
    p.evaluate(() => {
      const water = document.querySelector('path.m-water');
      return {
        holiday: document.documentElement.dataset.holiday || null,
        fill: water ? getComputedStyle(water).fill : '',
        pattern: !!document.querySelector('.leaflet-pane svg pattern#m-holiday-water .hp-motifs > *'),
        garland: getComputedStyle(document.querySelector('.topbar'), '::after').backgroundImage,
      };
    });
  // Christmas Eve: the winter theme
  await p.clock.setFixedTime(new Date(2026, 11, 24, 12));
  await p.goto(base + '/');
  await p.waitForSelector('path.m-water');
  let t = await theme();
  if (t.holiday !== 'winter' || !t.fill.includes('m-holiday-water') || !t.pattern || !/winter[^/]*\.svg/.test(t.garland)) throw new Error(`no winter theme on Christmas Eve: ${JSON.stringify(t)}`);
  // the setting turns it off, and it stays off
  await p.goto(base + '/#/settings');
  await p.waitForSelector('text=Now showing: Winter holidays.');
  await p.click('label.toggle:has-text("Holiday themes") input');
  t = await theme();
  if (t.holiday || t.fill.includes('url(') || t.pattern || t.garland !== 'none') throw new Error(`theme still on after turning it off: ${JSON.stringify(t)}`);
  await p.reload();
  await p.waitForSelector('path.m-water');
  if ((await theme()).holiday) throw new Error('the holiday setting did not stick');
  await p.click('label.toggle:has-text("Holiday themes") input');
  // an ordinary day has no theme, and ?holiday= previews one
  await p.clock.setFixedTime(new Date(2027, 5, 10, 12));
  await p.goto(base + '/');
  await p.waitForSelector('path.m-water');
  if ((await theme()).holiday) throw new Error('a theme showed on an ordinary day');
  await p.goto(base + '/?holiday=halloween#/');
  await p.waitForSelector('path.m-water');
  t = await theme();
  if (t.holiday !== 'halloween' || !t.pattern) throw new Error(`?holiday=halloween did not preview: ${JSON.stringify(t)}`);
}, /not cross-origin isolated/i);

await check('the what\'s-new card shows during its five days and stays closed', desktop, async (p) => {
  await p.clock.setFixedTime(new Date(2026, 11, 24, 12));
  await p.goto(base + '/');
  // it waits for the story question to be answered or skipped
  await p.waitForSelector('.story-card');
  if (await p.$('.announce')) throw new Error('the card showed alongside the story question');
  await p.click('.story-card button:has-text("Skip")');
  await p.waitForSelector('.announce:has-text("In-game places and holiday themes")');
  await p.click('.announce a:has-text("Holiday themes")');
  await p.waitForSelector('label.toggle:has-text("Holiday themes")');
  await p.goto(base + '/');
  await p.waitForSelector('text=Get directions');
  if (await p.$('.announce')) throw new Error('the card came back after it was used');
  // after its last day nobody sees it
  await p.clock.setFixedTime(new Date(2026, 11, 28, 9));
  await p.evaluate(() => localStorage.removeItem('vct:announce:places-holidays'));
  await p.goto(base + '/#/lines');
  await p.goto(base + '/');
  await p.waitForSelector('text=Get directions');
  if (await p.$('.announce')) throw new Error('the card showed after its last day');
  // WebKit notes on each new page load that the page is not cross-origin isolated
}, /not cross-origin isolated/i);

await check('the official Leonida map, traced, in every style; the game map; and Rockstar\'s own map', desktop, async (p) => {
  const base_ = () =>
    p.evaluate(() => {
      const n = (sel) => document.querySelectorAll(sel).length;
      const shown = (sel) => [...document.querySelectorAll(sel)].filter((e) => getComputedStyle(e).display !== 'none').length;
      const land = document.querySelector('path.m-land');
      const label = document.querySelector('.m-label span');
      return {
        style: document.querySelector('.map')?.getAttribute('data-style'),
        zoom: Number(document.querySelector('.map')?.getAttribute('data-zoom')),
        water: n('path.m-water'),
        land: n('path.m-land'),
        green: n('path.m-green'),
        urban: n('path.m-urban'),
        sand: n('path.m-sand'),
        shallow: n('path.m-shallow-area'),
        // far out the coastline is the land's own outline; close in, the tiles draw it apart
        coastline: n('path.m-coastline') + n('path.m-land-coarse'),
        highway: n('path.m-rd-highway'),
        major: n('path.m-rd-major'),
        minorShown: shown('path.m-rd-minor'),
        deep: n('path.m-deep'),
        surf: n('path.m-surf'),
        waterNames: [...document.querySelectorAll('.m-label-water span')].map((e) => e.textContent),
        roadNames: n('.m-label-road'),
        features: n('.m-feature-wrap'),
        landFill: land ? land.style.fill || '' : '',
        terrain: n('pattern#m-terrain circle'),
        caps: label ? getComputedStyle(label).textTransform : '',
        image: n('.m-official-tiles img'),
        credit: document.querySelector('.leaflet-control-attribution')?.textContent || '',
        landPane: (() => { const el = document.querySelector('.leaflet-land-pane'); return el ? getComputedStyle(el).display : ''; })(),
      };
    });
  await p.goto(base + '/#/settings');
  await p.waitForSelector('path.m-land', { state: 'attached' });
  let b = await base_();
  // the whole state far out: land, green, built-up land, sand, shallows, a shoreline, the main roads, depth and surf
  if (!b.water || !b.land || !b.green || !b.urban || !b.sand || !b.shallow || !b.coastline || !b.highway || !b.major || !b.deep || b.surf < 10) throw new Error(`official map layers missing: ${JSON.stringify(b)}`);
  if (!b.waterNames.includes('Catalan Bay') || !b.waterNames.includes('Atlantic Ocean') || b.roadNames < 10 || b.features < 20) throw new Error(`map names or features missing: ${JSON.stringify(b)}`);
  if (b.landFill.includes('m-terrain')) throw new Error('the game texture shows outside the game style');
  // closer in, the full trace comes in tiles, side streets and all
  await p.mouse.move(900, 450);
  for (let i = 0; i < 6 && b.zoom < 1.5; i++) { await p.mouse.wheel(0, -200); await p.waitForTimeout(500); b = await base_(); }
  await p.waitForFunction(() => [...document.querySelectorAll('path.m-rd-minor')].some((e) => getComputedStyle(e).display !== 'none'), null, { timeout: 8000 });
  await p.click('.style-grid [role=radio]:has-text("Game map")');
  await p.waitForSelector('.map[data-style="game"]');
  await p.waitForSelector('text=It is not taken from the game.');
  b = await base_();
  if (!b.landFill.includes('m-terrain') || b.terrain < 50 || b.caps !== 'uppercase') throw new Error(`game style not drawn: ${JSON.stringify(b)}`);
  // Rockstar's own map, when the build has its tiles: the image, its credit, and our map out of the way
  const official = await p.$('.style-grid [role=radio]:has-text("Official map")');
  if (official) {
    await official.click();
    await p.waitForSelector('.map[data-style="official"]');
    await p.waitForSelector('.m-official-tiles img', { state: 'attached', timeout: 8000 });
    await p.waitForSelector('text=The map and its labels are Rockstar\'s');
    b = await base_();
    if (!b.credit.includes('Rockstar Games') || b.landPane !== 'none') throw new Error(`official map style not drawn: ${JSON.stringify(b)}`);
    await p.click('.style-grid [role=radio]:has-text("Standard")');
  }
  // the map's style button steps through them all and back
  const styles = ['maps', 'poster', 'dark', 'game', ...(official ? ['official'] : [])];
  await p.click('.style-grid [role=radio]:has-text("' + (official ? 'Official map' : 'Game map') + '")');
  for (const want of styles) {
    await p.click('.map-tool');
    const got = await p.getAttribute('.map', 'data-style');
    if (got !== want) throw new Error(`style button went to ${got}, expected ${want}`);
  }
});

await check('a travel mode that is off is called out and turned back on', desktop, async (p) => {
  // Downtown to Ocean Beach: with buses off this used to come back as a 4.5 km walk
  await p.goto(base + '/#/directions?from=place:ogm-pay-n-spray-008&to=place:ogm-landmark-007');
  await p.waitForSelector('.itin-card', { timeout: 15000 });
  if (await p.$('.notice-modes')) throw new Error('mode notice showed with every mode on');
  await p.click('.chips .chip:has-text("Bus")');
  await p.waitForSelector('.notice-modes:has-text("Bus is off")');
  const walks = await p.$$eval('.itin-card', (cards) => cards.map((c) => c.textContent || ''));
  if (walks.some((t) => /Walk only/.test(t) && /4\.\d km/.test(t))) throw new Error(`a long walk was offered with buses off: ${walks.join(' | ')}`);
  await p.goto(base + '/');
  await p.waitForSelector('.notice-modes:has-text("Bus is off")');
  await p.click('.notice-modes button:has-text("Turn it on")');
  await p.waitForSelector('.notice-modes', { state: 'detached' });
  await p.goto(base + '/#/directions?from=place:ogm-pay-n-spray-008&to=place:ogm-landmark-007');
  await p.waitForSelector('.itin-card .badge-bus', { timeout: 15000 });
  // WebKit notes on each new page load that the page is not cross-origin isolated
}, /not cross-origin isolated/i);

await check('Leonida beyond Vice City: towns, regional lines and stations, and trips there', desktop, async (p) => {
  await p.goto(base + '/');
  await p.waitForSelector('path.m-land', { state: 'attached' });
  const seen = await p.evaluate(() => ({
    towns: document.querySelectorAll('.m-label-town').length,
    offLines: document.querySelectorAll('path.m-line-off').length,
    regionalStops: document.querySelectorAll('.m-station-regional').length,
    land: document.querySelectorAll('path.m-land').length,
  }));
  if (seen.towns < 15 || seen.offLines !== 3 || seen.regionalStops < 5 || !seen.land) throw new Error(`Leonida not drawn: ${JSON.stringify(seen)}`);
  // zoomed all the way out, the county names show
  for (let i = 0; i < 6; i++) { await p.click('.leaflet-control-zoom-out'); await p.waitForTimeout(250); }
  await p.waitForSelector('.m-zoomed-out .m-label-county:not(.m-declutter) span', { timeout: 5000 });
  // a town is a destination like any neighborhood
  await p.goto(base + '/#/directions');
  await p.fill('#from', 'downtown');
  await p.click('.sb-opt >> nth=0');
  await p.fill('#to', 'port gellhorn');
  await p.waitForSelector('.sb-opt:has-text("Town - Kelly County")');
  await p.click('.sb-opt:has-text("Town - Kelly County")');
  await p.waitForSelector('.itin-card', { timeout: 15000 });
  const lines = await p.$$eval('.itin-card .badge', (els) => els.map((e) => e.textContent || ''));
  if (!lines.some((t) => /SL|AM/.test(t))) throw new Error(`no regional line in the trips to Port Gellhorn: ${lines.join(', ')}`);
});

await check('in-game places are found and routed to', desktop, async (p) => {
  await p.goto(base + '/#/directions');
  await p.fill('#from', 'little cuba');
  await p.click('.sb-opt >> nth=0');
  await p.fill('#to', 'ammu-nation');
  await p.waitForSelector('.sb-opt:has-text("Gun store")');
  await p.click('.sb-opt:has-text("Gun store") >> nth=0');
  await p.waitForSelector('.itin-card', { timeout: 15000 });
});

await check('a malformed link still opens the app', desktop, async (p) => {
  // #/% used to throw in the router before the first render and leave a blank page
  await p.goto(base + '/#/%');
  await p.waitForSelector('.leaflet-container');
  await p.waitForSelector('text=Get directions');
});

await check('page titles name the line, never raw text from the link', desktop, async (p) => {
  await p.goto(base + '/#/line/1050');
  await p.waitForSelector('.strip-stop');
  if (!/^1050 .+ - VCT$/.test(await p.title())) throw new Error(`line title: ${await p.title()}`);
  await p.goto(base + '/#/stop/%3Cb%3Ehello%3C%2Fb%3E');
  await p.waitForTimeout(300);
  const t = await p.title();
  if (t.includes('hello') || t.includes('<')) throw new Error(`stop title echoes the link: ${t}`);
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

/** Where the drawn network sits relative to the part of the map the panel leaves clear. */
async function networkFraming(p) {
  return p.evaluate(() => {
    const rects = [...document.querySelectorAll('path.m-line:not(.m-mode-regional):not(.m-mode-rail)')]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width + r.height > 0);
    const net = {
      l: Math.min(...rects.map((r) => r.left)),
      t: Math.min(...rects.map((r) => r.top)),
      r: Math.max(...rects.map((r) => r.right)),
      b: Math.max(...rects.map((r) => r.bottom)),
    };
    const map = document.querySelector('.map').getBoundingClientRect();
    const panel = document.querySelector('.panel').getBoundingClientRect();
    const clear = panel.width >= map.width * 0.9
      ? { l: map.left, r: map.right, t: map.top, b: panel.top }
      : { l: panel.right, r: map.right, t: map.top, b: map.bottom };
    return { top: net.t - clear.t, bottom: clear.b - net.b, left: net.l - clear.l, right: clear.r - net.r };
  });
}

function assertCentered(g, label) {
  const tol = 12;
  if (Math.min(g.top, g.bottom, g.left, g.right) < -2) throw new Error(`${label}: network is clipped ${JSON.stringify(g)}`);
  if (Math.abs(g.top - g.bottom) > tol || Math.abs(g.left - g.right) > tol) throw new Error(`${label}: network is off-center ${JSON.stringify(g)}`);
}

await check('phone first load centers the network above the sheet', { ...phone, viewport: { width: 390, height: 560 } }, async (p) => {
  await p.goto(base + '/');
  await p.waitForSelector('path.m-line');
  await p.waitForTimeout(500);
  assertCentered(await networkFraming(p), 'first load');
  // iOS Safari settles its toolbars after load, which grows the viewport
  await p.setViewportSize({ width: 390, height: 664 });
  await p.waitForTimeout(1000); // Safari animates the sheet to its new height first
  assertCentered(await networkFraming(p), 'after the toolbar resize');
  // zoom and pan still work under the view-sized pan limit
  // Leaflet disables a zoom button at the limit (aria-disabled), and Playwright
  // waits for disabled controls, so only click while the button is enabled.
  const zoom = async (dir, times) => {
    for (let i = 0; i < times; i++) {
      const btn = p.locator(`.leaflet-control-zoom-${dir}`);
      if ((await btn.getAttribute('aria-disabled')) === 'true') break;
      await btn.click();
      await p.waitForTimeout(350); // let the zoom animation land
    }
  };
  await zoom('in', 2);
  await p.mouse.move(200, 200);
  await p.mouse.down();
  await p.mouse.move(380, 380, { steps: 8 });
  await p.mouse.up();
  await zoom('out', 8); // all the way out, under the view-sized pan limit
  await p.waitForTimeout(400);
  if ((await p.locator('.leaflet-control-zoom-out').getAttribute('aria-disabled')) !== 'true') throw new Error('could not zoom all the way out');
  const d = await mapDiagnostics(p);
  if (!Array.isArray(d.lineBox) || d.lineBox[0] + d.lineBox[1] < 50) throw new Error(`transit lines lost after zoom and pan: ${JSON.stringify(d.lineBox)}`);
});

await check('phone sheet drags between peek, half and full', phone, async (p) => {
  await p.goto(base + '/');
  await p.waitForSelector('.app.sheet-half');
  const drag = async (dy) => {
    const h = await p.locator('.sheet-handle').boundingBox();
    const x = h.x + h.width / 2, y = h.y + h.height / 2;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x, y + dy, { steps: 10 });
    await p.mouse.up();
    await p.waitForTimeout(400);
  };
  await drag(-260);
  await p.waitForSelector('.app.sheet-full', { timeout: 2000 });
  await drag(500);
  await p.waitForSelector('.app.sheet-peek', { timeout: 2000 });
  await p.click('.sheet-handle');
  await p.waitForSelector('.app.sheet-half', { timeout: 2000 });
  // the page itself never scrolls; only the sheet and the map move
  const scroll = await p.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth]);
  if (scroll[0] > 0 || scroll[1] > 0) throw new Error(`the page scrolls: ${scroll}`);
});

await check('phone trip is framed above the sheet', phone, async (p) => {
  await p.goto(base + '/#/directions?from=place:sahara-arena&to=district:ocean-beach');
  await p.waitForSelector('.itin-card');
  await p.click('.itin-card >> nth=0');
  await p.waitForSelector('.step-ride');
  await p.waitForTimeout(1500); // the fit glides once the sheet settles
  const r = await p.evaluate(() => {
    const map = document.querySelector('.map').getBoundingClientRect();
    const sheetTop = document.querySelector('.panel').getBoundingClientRect().top;
    const legs = [...document.querySelectorAll('path.m-itin-ride, path.m-itin-walk')].map((e) => e.getBoundingClientRect()).filter((b) => b.width + b.height > 0);
    return { legs: legs.length, inView: legs.filter((b) => b.top >= map.top - 2 && b.bottom <= sheetTop + 2 && b.left >= map.left - 2 && b.right <= map.right + 2).length, scrollTop: document.querySelector('.panel-body').scrollTop };
  });
  if (!r.legs || r.inView !== r.legs) throw new Error(`trip is not fully in the visible map: ${JSON.stringify(r)}`);
  if (r.scrollTop !== 0) throw new Error(`the trip should open at its summary, panel is scrolled to ${r.scrollTop}`);
});

await check('phone form fields never trigger iOS zoom', phone, async (p) => {
  for (const url of ['/', '/#/directions', '/#/settings', '/#/report?stop=st-downtown']) {
    await p.goto(base + url);
    await p.waitForSelector('input, select');
    const small = await p.evaluate(() => [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]), select, textarea')].map((e) => parseFloat(getComputedStyle(e).fontSize)).filter((f) => f < 16));
    if (small.length) throw new Error(`${url}: form text below 16px makes iOS zoom in: ${small}`);
  }
});

await check('district names do not overlap', phone, async (p) => {
  await p.goto(base + '/');
  await p.waitForSelector('.m-label span');
  for (let step = 0; step < 3; step++) {
    await p.waitForTimeout(600);
    const clash = await p.evaluate(() => {
      const r = [...document.querySelectorAll('.m-label:not(.m-declutter) span')].map((e) => ({ t: e.textContent, b: e.getBoundingClientRect() }));
      for (let i = 0; i < r.length; i++)
        for (let j = i + 1; j < r.length; j++) {
          const a = r[i].b, b = r[j].b;
          const w = Math.min(a.right, b.right) - Math.max(a.left, b.left) - 2, h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) - 4;
          if (w > 0 && h > 0) return `${r[i].t} / ${r[j].t}`;
        }
      return null;
    });
    if (clash) throw new Error(`labels overlap at zoom step ${step}: ${clash}`);
    await p.click('.leaflet-control-zoom-in');
  }
});

await check('trip options are drawn on the map and can be picked there', phone, async (p) => {
  await p.goto(base + '/#/directions?from=place:vcia&to=district:washington-beach');
  await p.waitForSelector('.itin-card');
  await p.waitForSelector('.m-opt');
  await p.waitForTimeout(800);
  const cards = await p.locator('.itin-card').count();
  const bubbles = await p.locator('.m-opt').count();
  if (cards < 2) throw new Error(`expected several options for this trip, got ${cards}`);
  if (bubbles !== cards) throw new Error(`${cards} options but ${bubbles} bubbles on the map`);
  if ((await p.locator('.m-opt.is-on').count()) !== 1) throw new Error('exactly one option should be shown in color');
  if ((await p.locator('path.m-alt').count()) < 1) throw new Error('the other options should be drawn in gray');
  // every line in a bubble carries its mode symbol
  const lines = await p.locator('.m-opt .m-opt-line').count();
  const symbols = await p.locator('.m-opt .m-opt-line svg').count();
  if (!lines || symbols !== lines) throw new Error(`bubble lines ${lines}, symbols ${symbols}`);
  // first tap previews another option, the second opens it
  await p.locator('.m-opt:not(.is-on)').first().click();
  await p.waitForTimeout(300);
  const previewed = await p.evaluate(() => document.querySelector('.itin-card.is-preview')?.closest('li')?.dataset.i);
  if (previewed !== '1') throw new Error(`tapping option 2 on the map should preview it, previewed ${previewed}`);
  if (/[?&]i=/.test(p.url())) throw new Error('the first tap should only preview');
  await p.locator('.m-opt.is-on').click();
  await p.waitForSelector('.step-ride');
  if (!/[?&]i=1/.test(p.url())) throw new Error(`the second tap should open option 2: ${p.url()}`);
  // the open trip labels each ride with its mode symbol and line
  await p.waitForTimeout(500);
  const rides = await p.locator('.step-ride').count();
  const chips = await p.locator('.m-leg').count();
  const chipSymbols = await p.locator('.m-leg svg').count();
  if (chips !== rides || chipSymbols !== rides) throw new Error(`rides ${rides}, chips ${chips}, chip symbols ${chipSymbols}`);
});

await check('every line badge shows its mode symbol', desktop, async (p) => {
  await p.goto(base + '/#/directions?from=place:vcia&to=district:washington-beach');
  await p.waitForSelector('.itin-card .badge');
  const missing = await p.evaluate(() => [...document.querySelectorAll('.badge')].filter((b) => !b.querySelector('svg')).map((b) => b.textContent));
  if (missing.length) throw new Error(`badges without a symbol: ${missing.join(', ')}`);
});

await check('desktop first load centers the network beside the panel', desktop, async (p) => {
  await p.goto(base + '/');
  await p.waitForSelector('path.m-line');
  await p.waitForTimeout(500);
  assertCentered(await networkFraming(p), 'desktop');
});

await check('app repairs itself when its script is answered with a page (just after a deploy)', desktop, async (p) => {
  // Right after a deploy an edge server can answer the new script with the page
  // itself (text/html). The boot script should fetch it again and reload once.
  let served = 0;
  await p.route(/\/assets\/index-[^/]+\.js$/, async (r) => {
    if (served++ === 0) return r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>VCT</title>' });
    return r.continue();
  });
  await p.goto(base + '/');
  await p.waitForSelector('path.m-line', { timeout: 15000 });
  if (served < 2) throw new Error(`the script should have been fetched again, got ${served} request(s)`);
  // Chromium reports the bad script as a console error, WebKit as a page error;
  // WebKit also notes on the reload that the page is not cross-origin isolated
}, /Failed to load module script|MIME type|Failed to load resource|module script|not cross-origin isolated/i);

await check('PDF and static files are served', desktop, async (p) => {
  for (const path of ['/manifest.webmanifest', '/favicon.svg', '/og.png', '/.well-known/security.txt', ...(process.env.VCT_SKIP_PDF ? [] : ['/maps/vct-1050.pdf'])]) {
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
