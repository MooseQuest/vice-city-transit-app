// SPDX-License-Identifier: MIT
import type { ComponentChildren } from 'preact';
import { MODE_LABEL } from '../lib/net';
import type { Line } from '../lib/types';

export function LineBadge({ line, size = 'md' }: { line: Line; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span class={`badge badge-${size} badge-${line.mode}`} data-color={line.color} ref={(el) => setBadgeColors(el, line)} title={`${MODE_LABEL[line.mode]} ${line.short}`}>
      <ModeIcon mode={line.mode} />
      <span>{line.short}</span>
    </span>
  );
}

/** Colors are applied through CSSOM so the strict CSP (no inline styles) holds. */
export function setBadgeColors(el: HTMLElement | null, line: Pick<Line, 'color' | 'textColor'>) {
  if (!el) return;
  el.style.setProperty('--badge-bg', line.color);
  el.style.setProperty('--badge-fg', line.textColor);
}

export function colorRef(color: string) {
  return (el: HTMLElement | null) => el?.style.setProperty('--c', color);
}

/** 24x24 stroke icons for each way of getting around; also drawn on the map. */
export const MODE_PATHS: Record<string, string> = {
  // bus: boxy front with mirrors and wheels
  bus: 'M6 4h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM4 11h16M8 18v2M16 18v2M7.5 14.5h.01M16.5 14.5h.01M2 7v3M22 7v3',
  // metro (train): rounded-top train front on rails
  metro: 'M6 16V9a6 6 0 0 1 12 0v7a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1zM6 11h12M9 14h.01M15 14h.01M9 17l-3 4M15 17l3 4',
  // people mover (monorail): a car on a single beam
  mover: 'M4 4h16v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 8h16M12 14v3M2 17h20M12 17v4',
  ferry: 'M3 17c2 1.5 4 1.5 6 0s4-1.5 6 0 4 1.5 6 0M5 14l1-5h12l1 5M9 9V5h6v4',
  rail: 'M6 3h12v12H6zM6 9h12M8 19l-2 2M16 19l2 2M4 21h16M9 15v2M15 15v2',
  regional: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10H4zM4 11h16M7 19a1.5 1.5 0 1 0 0-3M17 19a1.5 1.5 0 1 0 0-3',
  walk: 'M13 4a1.5 1.5 0 1 0 0-3M10 21l2-6-2-3 1-5 3 3h3M9 9l-2 4M12 15l3 6',
};

export function ModeIcon({ mode, label }: { mode: string; label?: string }) {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden={label ? undefined : 'true'} role={label ? 'img' : undefined} aria-label={label}>
      <path d={MODE_PATHS[mode] || MODE_PATHS.bus} />
    </svg>
  );
}

export function Icon({ name, label }: { name: keyof typeof ICONS; label?: string }) {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden={label ? undefined : 'true'} role={label ? 'img' : undefined} aria-label={label}>
      <path d={ICONS[name]} />
    </svg>
  );
}

export const ICONS = {
  swap: 'M7 4v14M7 4L4 7M7 4l3 3M17 20V6M17 20l-3-3M17 20l3-3',
  pin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M15 5l-7 7 7 7',
  chevron: 'M9 5l7 7-7 7',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  menu: 'M4 7h16M4 12h16M4 17h16',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.8-4.8',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  share: 'M16 6l-4-4-4 4M12 2v13M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5h.01',
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
  route: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 15V9a4 4 0 0 1 4-4h6M18 9v6a4 4 0 0 1-4 4H8',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.6 14H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 9.7 3.4V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z',
  check: 'M5 12l5 5 9-10',
} as const;

export function Tag({ children, tone = 'neutral', title }: { children: ComponentChildren; tone?: 'neutral' | 'warn' | 'good' | 'info'; title?: string }) {
  return (
    <span class={`tag tag-${tone}`} title={title}>
      {children}
    </span>
  );
}

export function SourceTag({ source }: { source: string }) {
  if (source === 'poster') return <Tag tone="good" title="Traced from the in-game Metro Bus Routes poster">From in-game poster</Tag>;
  if (source === 'generated') return <Tag tone="warn" title="Placeholder name until someone records the real one in game">Name unverified</Tag>;
  return <Tag tone="info" title="Reported by the player community; not yet confirmed by VCT">Community reported</Tag>;
}

export function PanelHeader({ title, onBack, children }: { title: ComponentChildren; onBack?: () => void; children?: ComponentChildren }) {
  return (
    <div class="panel-head">
      {onBack && (
        <button class="icon-btn" type="button" onClick={onBack} aria-label="Back">
          <Icon name="back" />
        </button>
      )}
      <h2 class="panel-title">{title}</h2>
      {children}
    </div>
  );
}

export { goBack } from '../lib/route';

import { href as routeHref, navigate as routeNavigate, type Route } from '../lib/route';

/** Accessible in-app link: a real href (works in new tabs) plus client-side navigation. */
export function Link({ view, id, params, class: cls, children, onClick, ariaLabel }: { view: Route['view']; id?: string; params?: Record<string, string | undefined>; class?: string; children: ComponentChildren; onClick?: () => void; ariaLabel?: string }) {
  return (
    <a
      class={cls}
      href={routeHref(view, id, params)}
      aria-label={ariaLabel}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onClick?.();
        routeNavigate(view, id, params);
      }}
    >
      {children}
    </a>
  );
}
