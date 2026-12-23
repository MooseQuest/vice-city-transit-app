// SPDX-License-Identifier: MIT
// Holiday patterns for the water. Each is an SVG <pattern> tile, sized in screen
// pixels so the motifs stay the same size at every zoom. The tile is built with
// DOM calls (the CSP allows no inline markup or styles) and colored from CSS
// variables, so it follows the map style: see the .hp-* rules in styles.css.
import type { Holiday } from '../lib/holiday';

const NS = 'http://www.w3.org/2000/svg';
export const HOLIDAY_PATTERN_ID = 'm-holiday-water';
const TILE = 120;

type Shape = 'flake' | 'snow' | 'heart' | 'shamrock' | 'star' | 'burst' | 'confetti' | 'sparkle' | 'bat' | 'moon' | 'pumpkin' | 'leaf';
/** shape, x, y, scale, rotation in degrees, color 1 to 3 */
type Motif = [Shape, number, number, number, number, 1 | 2 | 3];

const r1 = (n: number) => Math.round(n * 100) / 100;
const polar = (r: number, deg: number): [number, number] => [r1(r * Math.sin((deg * Math.PI) / 180)), r1(-r * Math.cos((deg * Math.PI) / 180))];

/** six arms, each with a small V near its tip */
const FLAKE = [0, 60, 120, 180, 240, 300]
  .map((a) => {
    const [x, y] = polar(8, a);
    const [bx, by] = polar(5, a);
    const [lx, ly] = polar(7.2, a - 24);
    const [rx, ry] = polar(7.2, a + 24);
    return `M0 0L${x} ${y}M${lx} ${ly}L${bx} ${by}L${rx} ${ry}`;
  })
  .join('');

const HEART = 'M0 6C-6 1.5-8-1.5-8-4-8-6.5-6-8-4-8-2.3-8-.8-7 0-5.5 .8-7 2.3-8 4-8 6-8 8-6.5 8-4 8-1.5 6 1.5 0 6Z';

const starPath = (points: number, outer: number, inner: number) =>
  Array.from({ length: points * 2 }, (_, i) => polar(i % 2 ? inner : outer, (i * 180) / points))
    .map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`)
    .join('') + 'Z';
const STAR = starPath(5, 8, 3.3);
const SPARKLE = starPath(4, 6, 1.4);
const BURST = Array.from({ length: 10 }, (_, i) => {
  const [x1, y1] = polar(3, i * 36);
  const [x2, y2] = polar(9, i * 36);
  return `M${x1} ${y1}L${x2} ${y2}`;
}).join('');

const BAT =
  'M0-1.5C.8-3.5 1.6-3.8 2-2.6L2.6-1.2C4.2-3.4 7.4-3.8 10-2 8.6-1.2 8.2.2 8.4 1.6 7 .4 5.4.4 4.2 1.8 3.6.6 2.4.6 1.2 2.4L0 4-1.2 2.4C-2.4.6-3.6.6-4.2 1.8-5.4.4-7 .4-8.4 1.6-8.2.2-8.6-1.2-10-2-7.4-3.8-4.2-3.4-2.6-1.2L-2-2.6C-1.6-3.8-.8-3.5 0-1.5Z';
/** a crescent: the big circle's arc out, the smaller circle's arc back */
const MOON = 'M-.33-6.99A7 7 0 1 0 6.33 2.99 6 6 0 0 1-.33-6.99Z';
const PUMPKIN = 'M0-4.5C3.5-6 8-4.5 8 0S3.5 6 0 4.8C-3.5 6-8 4.5-8 0S-3.5-6 0-4.5Z';
const LEAF = 'M0-9C2-6 6-6 5.5-3 8-2 7.5 1 5 1.5 6 4 3 4.5 1.5 3.5L.6 7H-.6L-1.5 3.5C-3 4.5-6 4-5 1.5-7.5 1-8-2-5.5-3-6-6-2-6 0-9Z';

function node(tag: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

function motif([shape, x, y, s, rot, c]: Motif): SVGElement {
  const g = node('g', { transform: `translate(${x} ${y}) rotate(${rot}) scale(${s})`, class: `hp-c${c}` });
  const fill = (d: string, cls = 'hp-fill') => g.appendChild(node('path', { d, class: cls }));
  switch (shape) {
    case 'flake':
      fill(FLAKE, 'hp-line');
      break;
    case 'snow':
      g.appendChild(node('circle', { r: 1.6, class: 'hp-fill' }));
      break;
    case 'heart':
      fill(HEART);
      break;
    case 'shamrock':
      for (const a of [0, 120, 240]) {
        // a heart with its point at the middle
        g.appendChild(node('path', { d: HEART, class: 'hp-fill', transform: `rotate(${a}) scale(.5) translate(0 -6.6)` }));
      }
      fill('M0 0Q1.5 5 4.5 8', 'hp-line');
      break;
    case 'star':
      fill(STAR);
      break;
    case 'sparkle':
      fill(SPARKLE);
      break;
    case 'burst':
      fill(BURST, 'hp-line');
      g.appendChild(node('circle', { r: 1.5, class: 'hp-fill' }));
      break;
    case 'confetti':
      g.appendChild(node('rect', { x: -1.4, y: -3.5, width: 2.8, height: 7, rx: 0.6, class: 'hp-fill' }));
      break;
    case 'bat':
      fill(BAT);
      break;
    case 'moon':
      fill(MOON);
      break;
    case 'pumpkin':
      fill(PUMPKIN);
      fill('M0-4.5V-7.5', 'hp-line hp-stem');
      fill('M-3-5C-4.5-2-4.5 2-3 5.2M3-5C4.5-2 4.5 2 3 5.2', 'hp-line hp-rib');
      break;
    case 'leaf':
      fill(LEAF);
      fill('M0 6V-6', 'hp-line hp-vein');
      break;
  }
  return g;
}

/** Where the motifs sit in a 120 px tile: scattered so the repeat is hard to spot. */
const TILES: Record<Holiday, Motif[]> = {
  winter: [
    ['flake', 18, 22, 1, 0, 1],
    ['flake', 80, 14, 0.7, 15, 1],
    ['flake', 54, 62, 1.25, 8, 1],
    ['flake', 104, 72, 0.8, 30, 1],
    ['flake', 20, 96, 0.75, 20, 1],
    ['flake', 84, 106, 1, 5, 1],
    ['snow', 44, 32, 1, 0, 1],
    ['snow', 110, 40, 0.8, 0, 1],
    ['snow', 34, 76, 0.7, 0, 1],
    ['snow', 62, 96, 0.9, 0, 1],
    ['snow', 6, 58, 0.8, 0, 1],
  ],
  'new-year': [
    ['confetti', 14, 18, 1, 30, 1],
    ['confetti', 46, 10, 1, -40, 2],
    ['confetti', 88, 24, 1, 70, 3],
    ['confetti', 30, 50, 1, -15, 3],
    ['confetti', 70, 58, 1, 45, 1],
    ['confetti', 108, 54, 1, -60, 2],
    ['confetti', 12, 88, 1, 80, 2],
    ['confetti', 52, 100, 1, 20, 1],
    ['confetti', 94, 96, 1, -30, 3],
    ['sparkle', 64, 30, 1, 0, 1],
    ['sparkle', 22, 70, 0.7, 0, 1],
    ['sparkle', 104, 80, 0.8, 0, 1],
    ['sparkle', 78, 112, 0.6, 0, 1],
  ],
  valentines: [
    ['heart', 20, 22, 1, -12, 1],
    ['heart', 78, 16, 0.65, 10, 2],
    ['heart', 52, 60, 1.2, 6, 1],
    ['heart', 104, 66, 0.75, -8, 2],
    ['heart', 18, 92, 0.7, 14, 2],
    ['heart', 82, 104, 1, -4, 1],
    ['heart', 44, 110, 0.5, 0, 2],
  ],
  'st-patricks': [
    ['shamrock', 20, 22, 1, -10, 1],
    ['shamrock', 80, 18, 0.7, 20, 2],
    ['shamrock', 54, 62, 1.2, 5, 1],
    ['shamrock', 104, 70, 0.8, -25, 2],
    ['shamrock', 20, 94, 0.75, 15, 2],
    ['shamrock', 84, 104, 1, -5, 1],
  ],
  independence: [
    ['star', 18, 20, 1, 0, 3],
    ['star', 76, 14, 0.7, 12, 1],
    ['burst', 50, 56, 1.4, 0, 1],
    ['star', 104, 60, 0.8, -10, 2],
    ['burst', 100, 104, 1, 18, 3],
    ['star', 22, 90, 0.75, 8, 1],
    ['star', 56, 104, 0.9, -6, 2],
    ['sparkle', 40, 30, 0.6, 0, 2],
  ],
  halloween: [
    ['moon', 22, 22, 1.4, -15, 2],
    ['bat', 74, 18, 1, -8, 1],
    ['bat', 104, 34, 0.7, 12, 1],
    ['pumpkin', 54, 66, 1.1, 0, 3],
    ['bat', 18, 70, 0.8, 6, 1],
    ['pumpkin', 100, 96, 0.8, 0, 3],
    ['bat', 46, 104, 0.9, -12, 1],
    ['sparkle', 86, 64, 0.5, 0, 2],
    ['sparkle', 30, 44, 0.45, 0, 2],
  ],
  thanksgiving: [
    ['leaf', 22, 22, 1.3, -20, 1],
    ['leaf', 80, 18, 1, 35, 2],
    ['leaf', 54, 64, 1.45, 10, 3],
    ['leaf', 104, 74, 1.05, -45, 1],
    ['leaf', 22, 98, 1.05, 60, 3],
    ['leaf', 86, 106, 1.25, -10, 2],
  ],
};

/** A <defs> holding the water pattern for a holiday, ready to put in the water pane's <svg>. */
export function holidayDefs(h: Holiday): SVGElement {
  const defs = node('defs', { class: 'm-holiday-defs' });
  const pattern = node('pattern', { id: HOLIDAY_PATTERN_ID, patternUnits: 'userSpaceOnUse', width: TILE, height: TILE, class: `hp hp-${h}` });
  pattern.appendChild(node('rect', { width: TILE, height: TILE, class: 'hp-bg' }));
  pattern.appendChild(node('rect', { width: TILE, height: TILE, class: 'hp-tint' }));
  const g = node('g', { class: 'hp-motifs' });
  for (const m of TILES[h]) g.appendChild(motif(m));
  pattern.appendChild(g);
  defs.appendChild(pattern);
  return defs;
}

export const HOLIDAY_TILES = TILES;
