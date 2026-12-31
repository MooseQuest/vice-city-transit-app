#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Prints poster-style PDF maps (one per line plus a system map) into
// public/maps/ using the Chromium that ships with Playwright.
//
//   npm run data && npm run pdfs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POSTER, lineView, posterMapSvg } from '../src/shared/poster-svg.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { chromium } = (() => {
  try {
    return require('playwright');
  } catch {
    return require('/opt/node-tools/node_modules/playwright');
  }
})();

const net = JSON.parse(readFileSync(join(root, 'src/generated/network.json'), 'utf8'));
// the traced official map's whole-state copy, for the land and roads under the lines (npm run data writes it)
const base = JSON.parse(readFileSync(join(root, 'public/basemap/coarse.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const outDir = join(root, 'public/maps');
mkdirSync(outDir, { recursive: true });
const only = process.argv.slice(2);
const stopById = new Map(net.stops.map((s) => [s.id, s]));
const lineById = new Map(net.lines.map((l) => [l.id, l]));
const today = new Date().toISOString().slice(0, 10);

const MODE_LABEL = { bus: 'Metro Bus', metro: 'Metro Train', mover: 'Metro Mule', ferry: 'Ferry', rail: 'Amloco Intercity Rail', regional: 'Regional Bus' };
const MODE_PATHS = {
  bus: 'M6 4h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM4 11h16M8 18v2M16 18v2M7.5 14.5h.01M16.5 14.5h.01',
  metro: 'M7 3h10a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM4 10h16M8 21l2-4M16 21l-2-4M8 13.5h.01M16 13.5h.01',
  mover: 'M5 6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v9H5zM5 11h14M9 19l-2 2M15 19l2 2M3 19h18',
  ferry: 'M3 17c2 1.5 4 1.5 6 0s4-1.5 6 0 4 1.5 6 0M5 14l1-5h12l1 5M9 9V5h6v4',
  rail: 'M6 3h12v12H6zM6 9h12M8 19l-2 2M16 19l2 2M4 21h16M9 15v2M15 15v2',
  regional: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10H4zM4 11h16M7 19a1.5 1.5 0 1 0 0-3M17 19a1.5 1.5 0 1 0 0-3',
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = (mode, color = 'currentColor') => `<svg viewBox="0 0 24 24" class="ic"><path d="${MODE_PATHS[mode] || MODE_PATHS.bus}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const badge = (l, cls = '') => `<span class="badge ${cls}" style="background:${l.color};color:${l.textColor}">${l.mode !== 'bus' ? icon(l.mode, l.textColor) : ''}${esc(l.short)}</span>`;

function gameDuration(m) {
  m = Math.round(m);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')} min` : `${h} h`;
}
function realDuration(gm) {
  const s = Math.round(gm * 6);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
function endToEndMinutes(l) {
  let t = 0;
  for (let i = 1; i < l.stopIds.length; i++) {
    const ex = l.segmentMinutes?.[i];
    if (ex != null) { t += ex; continue; }
    const a = l.stopDist[i - 1], b = l.stopDist[i];
    const meters = a == null || b == null ? 60 * net.scaleMetersPerUnit : Math.abs(b - a) * net.scaleMetersPerUnit;
    t += (meters / (l.speedKmh / 3.6) + l.dwellSec) / 6;
  }
  return t;
}

const CSS = `
@page { size: 8.5in 11in; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: 'Helvetica Neue', Helvetica, Arial, 'Liberation Sans', 'DejaVu Sans', sans-serif; color: ${POSTER.ink}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { width: 8.5in; height: 11in; padding: 0.35in 0.4in 0.3in; background: #F3EEE9; display: flex; flex-direction: column; page-break-after: always; overflow: hidden; }
.frame { flex: 1; display: flex; flex-direction: column; background: #EFE9E3; border: 6px solid #2E3E5C; border-radius: 6px; overflow: hidden; }
.top { display: flex; align-items: flex-start; justify-content: space-between; padding: 14px 18px 8px; }
.kicker { font-size: 11px; letter-spacing: .12em; text-transform: uppercase; font-weight: 700; color: #5d5650; }
h1 { font-size: 26px; line-height: 1.1; margin: 2px 0 0; font-weight: 800; }
.brand { text-align: right; font-weight: 800; color: #3B5A9A; font-size: 15px; line-height: 1.1; }
.brand small { display: block; font-weight: 600; font-size: 9.5px; color: #6b6058; letter-spacing: .05em; }
.map { flex: 1; display: flex; align-items: center; justify-content: center; padding: 0 12px; }
.band { display: flex; align-items: center; gap: 16px; padding: 12px 18px; background: #F7F3EF; border-top: 2px solid #d9cec5; }
.roundel { width: 58px; height: 58px; border-radius: 999px; background: #3B5A9A; display: flex; align-items: center; justify-content: center; flex: none; }
.roundel .ic { width: 34px; height: 34px; }
.band-title { font-size: 30px; font-weight: 800; letter-spacing: -.01em; line-height: 1; }
.band-sub { font-size: 13px; color: #4b443f; margin-top: 4px; }
.badge { display: inline-flex; align-items: center; gap: 3px; font-weight: 800; border-radius: 5px; padding: 3px 6px; font-size: 12px; line-height: 1; white-space: nowrap; }
.badge .ic { width: 12px; height: 12px; }
.badge.big { font-size: 24px; padding: 6px 10px; border-radius: 8px; }
.badge.big .ic { width: 22px; height: 22px; }
.legend { display: flex; gap: 14px; padding: 6px 18px 10px; font-size: 10px; color: #4b443f; background: #F7F3EF; flex-wrap: wrap; }
.legend span { display: inline-flex; align-items: center; gap: 5px; }
.lg-dot { width: 10px; height: 10px; border-radius: 999px; border: 2.5px solid #333; background: #fff; display: inline-block; }
.lg-sq { width: 11px; height: 11px; border-radius: 3px; border: 2.5px solid #333; background: #fff; display: inline-block; }
.foot { font-size: 8.5px; color: #6b6058; padding-top: 6px; display: flex; justify-content: space-between; gap: 12px; }
.cols { columns: 2; column-gap: 28px; padding: 6px 18px 12px; flex: 1; }
.cols.three { columns: 3; column-gap: 18px; }
.stop { break-inside: avoid; display: flex; align-items: flex-start; gap: 8px; position: relative; padding: 3px 0 3px 22px; font-size: 11.5px; min-height: 22px; }
.stop::before { content: ''; position: absolute; left: 7px; top: 0; bottom: 0; width: 5px; background: var(--c); }
.stop .d { position: absolute; left: 3px; top: 6px; width: 13px; height: 13px; border-radius: 999px; background: #fff; border: 3px solid var(--c); }
.stop.tp .d { border-radius: 3px; }
.stop .n { font-weight: 600; flex: 1; }
.stop.end .n { font-weight: 800; }
.stop .num { color: #8a7f76; font-size: 9.5px; width: 16px; text-align: right; flex: none; padding-top: 2px; }
.x { display: inline-flex; gap: 2px; flex-wrap: wrap; }
.x .badge { font-size: 9px; padding: 2px 4px; }
.x .badge .ic { width: 9px; height: 9px; }
.info { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; padding: 10px 18px 4px; }
.info div { background: #F7F3EF; border-radius: 6px; padding: 7px 9px; font-size: 10px; color: #5d5650; }
.info b { display: block; font-size: 14px; color: ${POSTER.ink}; margin-top: 2px; }
.note { font-size: 10.5px; color: #4b443f; padding: 4px 18px; }
.sectitle { font-size: 12px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; padding: 10px 18px 4px; color: #5d5650; }
.leg2 { columns: 2; column-gap: 24px; padding: 4px 18px; }
.leg2 div { display: flex; align-items: center; gap: 8px; font-size: 12px; padding: 4px 0; break-inside: avoid; }
.offmap { font-size: 9px; color: #8a7f76; }
`;

function footer(page, pages) {
  return `<div class="foot"><span>Unofficial fan-made map for Grand Theft Auto VI. Not affiliated with or endorsed by Rockstar Games or Take-Two Interactive. Transit data by VCT contributors, CC BY 4.0. Land and roads traced from the official Leonida map (Rockstar Games).</span><span>vicecity.moosequest.app &middot; support@moosequest.net &middot; v${pkg.version} &middot; ${today} &middot; ${page}/${pages}</span></div>`;
}

function legendRow() {
  return `<div class="legend"><span><i class="lg-dot"></i> Stop</span><span><i class="lg-sq"></i> Timepoint or station</span><span><i class="lg-dot" style="border-color:#1D1A18"></i> Transfer</span><span>Stop names marked "-&nbsp;A, B, C" are placeholders until confirmed in game</span></div>`;
}

function linePages(l) {
  const mapW = 744, mapH = 640;
  const view = lineView(net, l, 36, mapW / mapH);
  const svg = posterMapSvg(net, { view, width: mapW, height: mapH, focusLine: l.id, base });
  const ids = l.stopIds;
  const t = endToEndMinutes(l);
  const termini = l.loop ? `${l.termini[0]} &middot; ${l.termini[1]} (loop)` : `${esc(l.termini[0])} &#8644; ${esc(l.termini[1])}`;
  const p1 = `<div class="page"><div class="frame">
    <div class="top"><div><div class="kicker">Vice City Transit &middot; ${esc(MODE_LABEL[l.mode])}</div><h1>${esc(l.name)}</h1></div><div class="brand">VCT<small>VICE-DALE COUNTY TRANSIT GUIDE</small></div></div>
    <div class="map">${svg}</div>
    ${legendRow()}
    <div class="band"><div class="roundel">${icon(l.mode, '#fff')}</div>${badge(l, 'big')}<div><div class="band-title">${termini}</div><div class="band-sub">${ids.length} stops &middot; about ${gameDuration(t)} end to end in game (${realDuration(t)} real) &middot; every ~${gameDuration(l.headwayMin)} (estimate)</div></div></div>
  </div>${footer(1, 2)}</div>`;
  const many = ids.length > 40;
  const stops = ids
    .map((id, i) => {
      const s = stopById.get(id);
      const others = s.lines.filter((x) => x !== l.id).map((x) => badge(lineById.get(x))).join('');
      const end = i === 0 || i === ids.length - 1;
      return `<div class="stop${end ? ' end' : ''}${s.timepoint || s.kind !== 'bus' ? ' tp' : ''}" style="--c:${l.color}"><span class="d"></span><span class="num">${i + 1}</span><span class="n">${esc(s.name)}${s.offmap ? ` <span class="offmap">${esc(s.region || '')}</span>` : ''}</span><span class="x">${others}</span></div>`;
    })
    .join('');
  const p2 = `<div class="page"><div class="frame">
    <div class="top"><div><div class="kicker">${esc(MODE_LABEL[l.mode])} ${esc(l.short)} &middot; Stops in order${l.loop ? ' (clockwise)' : ` toward ${esc(l.termini[1])}`}</div><h1>${badge(l)} ${esc(l.name)}</h1></div><div class="brand">VCT<small>VICE-DALE COUNTY TRANSIT GUIDE</small></div></div>
    <div class="info">
      <div>Every<b>~${gameDuration(l.headwayMin)}</b>in-game, estimated</div>
      <div>Fare<b>${l.fare ? `$${l.fare}` : 'Free'}</b>${l.mode === 'mover' ? 'unconfirmed' : 'charged when you sit down'}</div>
      <div>Skip a ride<b>$3 / $9 / $15</b>by distance</div>
      <div>Data<b>${l.source === 'poster' ? 'In-game poster' : 'Community'}</b>${l.source === 'poster' ? 'route traced by hand' : 'needs confirming'}</div>
    </div>
    ${l.notes ? `<div class="note">${esc(l.notes)}</div>` : ''}
    <div class="cols${many ? ' three' : ''}">${stops}</div>
    <div class="note">Times use 6 real seconds per in-game minute. Waiting at a stop? The game shows the next arrival, for example "The next bus is estimated to arrive at 14:10". Report it at vicecity.moosequest.app to improve these estimates. Riding in reverse: read the list from the bottom up.</div>
  </div>${footer(2, 2)}</div>`;
  return p1 + p2;
}

function systemPages() {
  const mapW = 744, mapH = 760;
  const svg = posterMapSvg(net, { view: [16, 40, 826, 900], width: mapW, height: mapH, focusLine: null, base });
  const p1 = `<div class="page"><div class="frame">
    <div class="top"><div><div class="kicker">Vice City Transit &middot; System map</div><h1>Vice-Dale County Transit</h1></div><div class="brand">VCT<small>VICE-DALE COUNTY TRANSIT GUIDE</small></div></div>
    <div class="map">${svg}</div>
    <div class="band"><div class="roundel">${icon('bus', '#fff')}</div><div><div class="band-title">Bus, Train, Metro Mule &amp; Ferry</div><div class="band-sub">${net.lines.length} lines &middot; ${net.stops.length} stops &middot; plan trips at vicecity.moosequest.app</div></div></div>
  </div>${footer(1, 2)}</div>`;
  const groups = ['bus', 'metro', 'mover', 'ferry', 'rail', 'regional'];
  const legend = groups
    .map((m) => {
      const ls = net.lines.filter((l) => l.mode === m);
      if (!ls.length) return '';
      return `<div class="sectitle">${esc(MODE_LABEL[m])}</div><div class="leg2">${ls.map((l) => `<div>${badge(l)} ${l.loop ? esc(l.name) + ' (loop)' : `${esc(l.termini[0])} &#8644; ${esc(l.termini[1])}`}</div>`).join('')}</div>`;
    })
    .join('');
  const p2 = `<div class="page"><div class="frame">
    <div class="top"><div><div class="kicker">Vice City Transit &middot; Lines</div><h1>Route guide</h1></div><div class="brand">VCT<small>VICE-DALE COUNTY TRANSIT GUIDE</small></div></div>
    ${legend}
    <div class="note" style="margin-top:12px">Bus routes are traced from the in-game Vice-Dale County Transit System poster. Metro Train (Central Line), Metro Mule, ferry, Amloco and regional loop services are reconstructed from community reports and may change as they are verified. Fares: $3 when you sit down; the Dalton Island ferry is $50. You can skip a ride from your seat for $3, $9 or $15 depending on distance.</div>
    <div class="note">Line maps for each route: vicecity.moosequest.app/maps/</div>
  </div>${footer(2, 2)}</div>`;
  return p1 + p2;
}

function doc(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`;
}

const jobs = [];
if (!only.length || only.includes('system')) jobs.push({ file: 'vct-system-map.pdf', title: 'VCT system map - Vice City Transit', html: () => systemPages() });
for (const l of net.lines) {
  if (only.length && !only.includes(l.id)) continue;
  jobs.push({ file: `vct-${l.id.toLowerCase()}.pdf`, title: `VCT ${l.short} ${l.name} - Vice City Transit`, html: () => linePages(l) });
}

// VCT_BROWSER_PATH: a Chromium of your own, when Playwright's is not installed (as in scripts/e2e-smoke.mjs)
const browser = await chromium.launch(process.env.VCT_BROWSER_PATH ? { executablePath: process.env.VCT_BROWSER_PATH } : {});
const page = await browser.newPage();
const index = [];
for (const j of jobs) {
  await page.setContent(doc(j.title, j.html()), { waitUntil: 'load' });
  const pdf = await page.pdf({ width: '8.5in', height: '11in', printBackground: true, preferCSSPageSize: true });
  writeFileSync(join(outDir, j.file), pdf);
  index.push({ file: j.file, title: j.title, bytes: pdf.length });
  console.log(`${j.file.padEnd(26)} ${(pdf.length / 1024).toFixed(0)} KB`);
}
if (process.env.VCT_PREVIEW) {
  // also save a PNG of the first job for quick visual checks
  await page.setContent(doc('preview', jobs[0].html()), { waitUntil: 'load' });
  await page.setViewportSize({ width: 816, height: 1056 });
  await page.screenshot({ path: process.env.VCT_PREVIEW, fullPage: true });
}
await browser.close();
if (!only.length) writeFileSync(join(outDir, 'index.json'), JSON.stringify(index, null, 1));
