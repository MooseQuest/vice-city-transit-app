import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Social apps (Threads, Facebook, Messages) read these tags from the raw HTML
// without running JavaScript, so they must be static and absolute.
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const tag = (attr: string, name: string) => new RegExp(`<meta ${attr}="${name}" content="([^"]+)"`).exec(html)?.[1];

describe('share card metadata', () => {
  it('has the Open Graph tags Meta needs', () => {
    for (const p of ['og:title', 'og:description', 'og:url', 'og:type', 'og:image', 'og:image:width', 'og:image:height', 'og:image:type', 'og:image:alt']) {
      expect(tag('property', p), p).toBeTruthy();
    }
  });
  it('uses absolute https URLs for the page and image', () => {
    expect(tag('property', 'og:url')).toMatch(/^https:\/\/vicecity\.moosequest\.app\//);
    expect(tag('property', 'og:image')).toMatch(/^https:\/\/vicecity\.moosequest\.app\/og\.png$/);
    expect(tag('name', 'twitter:image')).toBe(tag('property', 'og:image'));
  });
  it('declares a large image card', () => {
    expect(tag('name', 'twitter:card')).toBe('summary_large_image');
    expect(Number(tag('property', 'og:image:width'))).toBeGreaterThanOrEqual(600);
  });
  it('keeps the share image embeddable', () => {
    const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
    const og = headers.split(/\n(?=\/)/).find((b) => b.startsWith('/og.png'));
    expect(og).toMatch(/Cross-Origin-Resource-Policy: cross-origin/);
    const global = headers.split(/\n(?=\/)/).find((b) => b.startsWith('/*'));
    expect(global).not.toMatch(/Cross-Origin-Resource-Policy/);
  });
});

describe('robots.txt', () => {
  const robots = readFileSync(new URL('../public/robots.txt', import.meta.url), 'utf8');
  it('explicitly allows the link-preview crawlers', () => {
    for (const ua of ['facebookexternalhit', 'meta-externalagent', 'meta-externalfetcher', 'Twitterbot']) {
      expect(robots).toMatch(new RegExp(`User-agent: ${ua}\\nAllow: /`));
    }
    expect(robots).not.toMatch(/Disallow:\s*\/\s*$/m);
  });
});
