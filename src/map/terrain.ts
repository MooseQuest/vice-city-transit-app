// SPDX-License-Identifier: MIT
// A mottled ground texture for the game map style: soft patches and fine grain
// in a 240 px tile, colored from CSS variables (.tp-* in styles.css). Built with
// DOM calls because the CSP allows no inline markup.

const NS = 'http://www.w3.org/2000/svg';
export const TERRAIN_PATTERN_ID = 'm-terrain';
const TILE = 240;

/** small deterministic generator, so every visit draws the same ground */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function node(tag: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** Circles that cross the tile edge are drawn again on the far side, so the tile repeats without seams. */
function wrapped(x: number, y: number, r: number, cls: string): SVGElement[] {
  const out: SVGElement[] = [];
  for (const dx of [0, -TILE, TILE]) {
    for (const dy of [0, -TILE, TILE]) {
      const cx = x + dx;
      const cy = y + dy;
      if (cx + r < 0 || cx - r > TILE || cy + r < 0 || cy - r > TILE) continue;
      out.push(node('circle', { cx: cx.toFixed(1), cy: cy.toFixed(1), r: r.toFixed(1), class: cls }));
    }
  }
  return out;
}

/** a soft round patch: full color in the middle, fading to nothing at the edge */
function softPatch(id: string, cls: string): SVGElement {
  const g = node('radialGradient', { id });
  g.appendChild(node('stop', { offset: 0, class: `${cls} tp-stop-in` }));
  g.appendChild(node('stop', { offset: 0.55, class: `${cls} tp-stop-mid` }));
  g.appendChild(node('stop', { offset: 1, class: `${cls} tp-stop-out` }));
  return g;
}

/** The gradients and the pattern, to go in a <defs>. */
export function terrainDefs(): SVGElement[] {
  const rand = rng(20261224);
  const p = node('pattern', { id: TERRAIN_PATTERN_ID, patternUnits: 'userSpaceOnUse', width: TILE, height: TILE });
  p.appendChild(node('rect', { width: TILE, height: TILE, class: 'tp-bg' }));
  // broad, soft patches of greener and darker ground
  for (let i = 0; i < 22; i++) {
    for (const c of wrapped(rand() * TILE, rand() * TILE, 16 + rand() * 40, 'tp-patch')) {
      // a presentation attribute, so the reference resolves in this document
      c.setAttribute('fill', `url(#tp-soft-${i % 2 ? 'a' : 'b'})`);
      p.appendChild(c);
    }
  }
  // fine grain
  for (let i = 0; i < 70; i++) for (const c of wrapped(rand() * TILE, rand() * TILE, 0.5 + rand() * 1.1, i % 3 ? 'tp-grain-a' : 'tp-grain-b')) p.appendChild(c);
  return [softPatch('tp-soft-a', 'tp-a'), softPatch('tp-soft-b', 'tp-b'), p];
}
