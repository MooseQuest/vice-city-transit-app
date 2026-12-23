// SPDX-License-Identifier: MIT
// Hash routing so every view has a shareable link on any static host.
import { useEffect, useState } from 'preact/hooks';

export interface Route {
  view: 'home' | 'directions' | 'lines' | 'line' | 'stop' | 'place' | 'places' | 'report' | 'downloads' | 'about' | 'privacy' | 'settings';
  id?: string;
  params: URLSearchParams;
}

const VIEWS = new Set(['directions', 'lines', 'line', 'stop', 'place', 'places', 'report', 'downloads', 'about', 'privacy', 'settings']);

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#\/?/, '');
  const [pathPart, query = ''] = h.split('?');
  let view = '', id = '';
  try {
    [view, id] = pathPart.split('/').map((x) => decodeURIComponent(x || ''));
  } catch {
    // a malformed escape such as #/% would throw before the first render: go home instead
    return { view: 'home', params: new URLSearchParams() };
  }
  const params = new URLSearchParams(query);
  if (VIEWS.has(view)) return { view: view as Route['view'], id: id || undefined, params };
  return { view: 'home', params };
}

export function href(view: Route['view'], id?: string, params?: Record<string, string | undefined>): string {
  let h = view === 'home' ? '#/' : `#/${view}${id ? `/${encodeURIComponent(id)}` : ''}`;
  if (params) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v != null && v !== '') q.set(k, v);
    const qs = q.toString();
    if (qs) h += `?${qs}`;
  }
  return h;
}

let depth = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    depth = Math.max(0, depth - 1);
  });
}

export function navigate(view: Route['view'], id?: string, params?: Record<string, string | undefined>, replace = false): void {
  const h = href(view, id, params);
  if (h === location.hash) return;
  if (replace) history.replaceState(null, '', h);
  else {
    history.pushState(null, '', h);
    depth++;
  }
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/** Go back within the app, or to `fallback` when the page was opened directly. */
export function goBack(fallback: () => void): void {
  if (depth > 0) history.back();
  else fallback();
}

export function useRoute(): Route {
  const [r, setR] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => setR(parseHash(location.hash));
    window.addEventListener('hashchange', on);
    window.addEventListener('popstate', on);
    return () => {
      window.removeEventListener('hashchange', on);
      window.removeEventListener('popstate', on);
    };
  }, []);
  return r;
}
