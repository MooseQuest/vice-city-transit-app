// SPDX-License-Identifier: MIT
/**
 * VCT routes live in the URL hash (#/line/1050). Analytics tools key pages on
 * the path, so every view would look like "/". This maps the hash route onto a
 * virtual path, keeping real query parameters (UTM tags) and the route's own:
 *
 *   https://vicecity.moosequest.app/?utm_source=threads#/line/1050
 *   -> https://vicecity.moosequest.app/line/1050?utm_source=threads
 */
export function virtualUrl(href: string): string {
  try {
    const u = new URL(href);
    const hash = u.hash.replace(/^#\/?/, '');
    const [path = '', query = ''] = hash.split('?');
    const params = new URLSearchParams(u.search);
    new URLSearchParams(query).forEach((v, k) => params.set(k, v));
    const qs = params.toString();
    return `${u.origin}/${path.replace(/^\/+/, '')}${qs ? `?${qs}` : ''}`;
  } catch {
    return href;
  }
}
