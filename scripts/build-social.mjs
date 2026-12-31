#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Renders app icons, the Open Graph card and launch-campaign graphics from the
// network data, so every image matches the real maps.
//
//   npm run data && npm run social
//   node scripts/build-social.mjs post-3      (only the images whose file name contains one of these)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lineView, posterMapSvg } from '../src/shared/poster-svg.js';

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
const pub = join(root, 'public');
const mkt = join(root, 'docs/marketing/assets');
mkdirSync(mkt, { recursive: true });
const lineById = new Map(net.lines.map((l) => [l.id, l]));

const LOGO = (size, pad = 0) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${-pad} ${-pad} ${48 + pad * 2} ${48 + pad * 2}"><rect x="${-pad}" y="${-pad}" width="${48 + pad * 2}" height="${48 + pad * 2}" rx="${pad ? 0 : 12}" fill="#173F5F"/><path d="M9 31c6-9 11-13 15-13s9 4 15 13" fill="none" stroke="#E8505B" stroke-width="5" stroke-linecap="round"/><g fill="#fff" stroke="#173F5F" stroke-width="2.5"><circle cx="9" cy="31" r="3.2"/><circle cx="24" cy="18" r="3.2"/><circle cx="39" cy="31" r="3.2"/></g></svg>`;
const FONT = `'Helvetica Neue', Helvetica, Arial, 'Liberation Sans', 'DejaVu Sans', sans-serif`;
const badge = (id, size = 34) => {
  const l = lineById.get(id);
  return `<span style="display:inline-block;background:${l.color};color:${l.textColor};font-weight:800;border-radius:${size * 0.22}px;padding:${size * 0.18}px ${size * 0.3}px;font-size:${size}px;line-height:1">${l.short}</span>`;
};

const page = (w, h, body, bg = '#173F5F') =>
  `<!doctype html><html><head><meta charset="utf-8"><style>*{box-sizing:border-box}html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:${bg};font-family:${FONT}}</style></head><body>${body}</body></html>`;

function mapPanel(w, h, opts) {
  return posterMapSvg(net, { width: w, height: h, base, ...opts });
}

const jobs = [];
// ------------------------------------------------------------------ icons
for (const [file, size, pad] of [
  ['favicon-32.png', 32, 0],
  ['apple-touch-icon.png', 180, 6],
  ['icon-192.png', 192, 0],
  ['icon-512.png', 512, 0],
  ['icon-maskable-512.png', 512, 10],
]) {
  jobs.push({ out: join(pub, file), w: size, h: size, html: page(size, size, LOGO(size, pad), 'transparent'), transparent: pad === 0 });
}

// ------------------------------------------------------------------ OG card
const ogMap = mapPanel(640, 630, { view: [150, 60, 830, 880] });
jobs.push({
  out: join(pub, 'og.png'),
  w: 1200,
  h: 630,
  html: page(
    1200,
    630,
    `<div style="display:flex;height:630px">
      <div style="width:560px;padding:56px 48px;color:#fff;display:flex;flex-direction:column;justify-content:space-between">
        <div style="display:flex;align-items:center;gap:16px">${LOGO(64)}<div><div style="font-size:40px;font-weight:800;letter-spacing:.04em">VCT</div><div style="font-size:17px;opacity:.85">Vice City Transit</div></div></div>
        <div><div style="font-size:50px;font-weight:800;line-height:1.05">Get anywhere in Vice City by transit.</div>
        <div style="font-size:22px;margin-top:18px;opacity:.9;line-height:1.35">Trip planner, line maps and printable PDFs for every bus, train, Metro Mule and ferry line.</div></div>
        <div style="font-size:20px;font-weight:700;color:#FFD3D6">vicecity.moosequest.app &middot; free &middot; unofficial</div>
      </div>
      <div style="width:640px">${ogMap}</div>
    </div>`,
  ),
});

// ------------------------------------------------------------------ campaign
const disclaimer = `<div style="font-size:15px;opacity:.75;margin-top:10px">Unofficial fan project. Not affiliated with Rockstar Games.</div>`;

// 1. square launch post
jobs.push({
  out: join(mkt, 'post-1-launch-1080x1080.png'),
  w: 1080,
  h: 1080,
  html: page(
    1080,
    1080,
    `<div style="position:absolute;inset:0">${mapPanel(1080, 1080, { view: [90, 60, 860, 830] })}</div>
     <div style="position:absolute;left:48px;right:48px;bottom:48px;background:rgba(23,63,95,.95);border-radius:28px;padding:40px 44px;color:#fff">
       <div style="display:flex;align-items:center;gap:16px;margin-bottom:18px">${LOGO(60)}<div style="font-size:30px;font-weight:800;letter-spacing:.05em">VCT</div></div>
       <div style="font-size:58px;font-weight:800;line-height:1.05">Vice City has buses.<br>Now it has a trip planner.</div>
       <div style="font-size:26px;margin-top:16px;opacity:.92">Every route. Every stop. Free at vicecity.moosequest.app</div>
       ${disclaimer}
     </div>`,
  ),
});

// 2. portrait: itinerary example (airport to Washington Beach on N02)
const n02 = lineById.get('N02');
jobs.push({
  out: join(mkt, 'post-2-airport-1080x1350.png'),
  w: 1080,
  h: 1350,
  html: page(
    1080,
    1350,
    `<div style="position:absolute;inset:0 0 430px 0">${mapPanel(1080, 920, { view: lineView(net, n02, 30, 1080 / 920), focusLine: 'N02', labelStops: false })}</div>
     <div style="position:absolute;left:0;right:0;bottom:0;height:450px;background:#fff;border-radius:36px 36px 0 0;padding:44px 52px;color:#1c2430">
       <div style="font-size:26px;color:#4d5868;font-weight:700">VCIA &rarr; Washington Beach</div>
       <div style="display:flex;align-items:center;gap:18px;margin:16px 0">${badge('N02', 44)}<div style="font-size:52px;font-weight:800">No transfers.</div></div>
       <div style="font-size:30px;line-height:1.35">One bus from the airport to the beach, $3. Or skip the ride from your seat.</div>
       <div style="font-size:26px;margin-top:22px;font-weight:700;color:#173F5F">Plan yours: vicecity.moosequest.app</div>
       <div style="font-size:15px;color:#6b7685;margin-top:10px">Unofficial fan project. Not affiliated with Rockstar Games.</div>
     </div>`,
  ),
});

// update 1.6: the Amloco along the railway, across the state
{
  const am = lineById.get('AMLOCO');
  const all = [...am.path, ...am.offPath];
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const pad = 60, aspect = 1080 / 960;
  let [x0, y0, x1, y1] = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
  // widen the box to the panel's shape, about its middle
  if ((x1 - x0) / (y1 - y0) < aspect) { const w = (y1 - y0) * aspect, c = (x0 + x1) / 2; x0 = c - w / 2; x1 = c + w / 2; }
  else { const h = (x1 - x0) / aspect, c = (y0 + y1) / 2; y0 = c - h / 2; y1 = c + h / 2; }
  jobs.push({
    out: join(mkt, 'post-3-amloco-railway-1080x1350.png'),
    w: 1080,
    h: 1350,
    html: page(
      1080,
      1350,
      `<div style="position:absolute;inset:0 0 390px 0">${mapPanel(1080, 960, { view: [x0, y0, x1, y1], focusLine: 'AMLOCO', offPath: true, railway: true, labelDistricts: false, lineWidth: 4, stopSize: 7, stopLabelSize: 21 })}</div>
       <div style="position:absolute;left:0;right:0;bottom:0;height:410px;background:#fff;border-radius:36px 36px 0 0;padding:44px 52px;color:#1c2430">
         <div style="display:flex;align-items:center;gap:18px">${badge('AMLOCO', 44)}<div style="font-size:26px;color:#4d5868;font-weight:700">Amloco Intercity &middot; 9 stations</div></div>
         <div style="font-size:52px;font-weight:800;line-height:1.05;margin:18px 0 12px">The train now takes the tracks.</div>
         <div style="font-size:29px;line-height:1.35">The whole railway, traced across Leonida, and the Amloco runs along it from Vice City Central to Waning Sands.</div>
         <div style="font-size:26px;margin-top:18px;font-weight:700;color:#173F5F">See the line: vicecity.moosequest.app</div>
         <div style="font-size:15px;color:#6b7685;margin-top:8px">Unofficial fan project. Not affiliated with Rockstar Games.</div>
       </div>`,
    ),
  });
}

// 3. story: late bus
jobs.push({
  out: join(mkt, 'story-1-late-bus-1080x1920.png'),
  w: 1080,
  h: 1920,
  html: page(
    1080,
    1920,
    `<div style="position:absolute;inset:0">${mapPanel(1080, 1920, { view: [180, 60, 760, 1090] })}</div>
     <div style="position:absolute;left:56px;right:56px;top:140px;color:#fff;background:rgba(23,63,95,.94);border-radius:32px;padding:44px">
       <div style="font-size:30px;font-weight:700;opacity:.85">"The next bus is estimated to arrive at 14:10."</div>
       <div style="font-size:72px;font-weight:800;line-height:1.02;margin-top:18px">It is 14:31.</div>
     </div>
     <div style="position:absolute;left:56px;right:56px;bottom:180px;color:#1c2430;background:#fff;border-radius:32px;padding:44px">
       <div style="display:flex;align-items:center;gap:16px">${LOGO(72)}<div style="font-size:40px;font-weight:800">VCT</div></div>
       <div style="font-size:46px;font-weight:800;line-height:1.08;margin-top:18px">Find another way across Vice City.</div>
       <div style="font-size:30px;margin-top:14px;color:#4d5868">Bus, train, Metro Mule and ferry. Free trip planner.</div>
       <div style="font-size:30px;margin-top:20px;font-weight:800;color:#E8505B">vicecity.moosequest.app</div>
     </div>`,
  ),
});

// 4. carousel: printable line maps
const carousel = ['1050', '1618', 'FERRY', 'CL'];
carousel.forEach((id, i) => {
  const l = lineById.get(id);
  jobs.push({
    out: join(mkt, `carousel-${i + 1}-${id.toLowerCase()}-1080x1350.png`),
    w: 1080,
    h: 1350,
    html: page(
      1080,
      1350,
      `<div style="position:absolute;inset:36px;background:#EFE9E3;border:10px solid #2E3E5C;border-radius:14px;overflow:hidden;display:flex;flex-direction:column">
        <div style="padding:30px 34px 10px;color:#1D1A18"><div style="font-size:20px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#5d5650">Vice City Transit</div><div style="font-size:46px;font-weight:800;line-height:1.05;margin-top:6px">${l.name}</div></div>
        <div style="flex:1">${mapPanel(988, 900, { view: lineView(net, l, 30, 988 / 900), focusLine: id, labelStops: false })}</div>
        <div style="display:flex;align-items:center;gap:20px;padding:22px 34px;background:#F7F3EF;border-top:3px solid #d9cec5">${badge(id, 40)}<div style="font-size:30px;font-weight:800;color:#1D1A18">${i === 0 ? 'Free printable PDF for every line' : i === carousel.length - 1 ? 'Download them all: vicecity.moosequest.app' : l.loop ? 'Loop route' : `${l.termini[0]} &#8644; ${l.termini[1]}`}</div></div>
      </div>`,
      '#F3EEE9',
    ),
  });
});

// VCT_BROWSER_PATH: a Chromium of your own, when Playwright's is not installed (as in scripts/e2e-smoke.mjs)
const browser = await chromium.launch(process.env.VCT_BROWSER_PATH ? { executablePath: process.env.VCT_BROWSER_PATH } : {});
const only = process.argv.slice(2);
for (const j of jobs) {
  if (only.length && !only.some((o) => j.out.includes(o))) continue;
  const ctx = await browser.newContext({ viewport: { width: j.w, height: j.h }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.setContent(j.html, { waitUntil: 'load' });
  await p.screenshot({ path: j.out, omitBackground: !!j.transparent });
  await ctx.close();
  console.log(j.out.replace(root + '/', ''));
}
await browser.close();
if (!only.length) writeFileSync(join(pub, 'favicon.svg'), LOGO(48));
