// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'preact/hooks';
import { placeById } from '../lib/net';
import { isPoi } from '../lib/poi';
import { search, type SearchHit } from '../lib/search';
import { useStore } from '../lib/store';
import { ui } from '../lib/ui-state';
import { poiNote } from './Story';
import type { Endpoint } from '../lib/types';
import { Icon, setBadgeColors } from './common';

interface Props {
  id: string;
  label: string;
  placeholder: string;
  value: Endpoint | null;
  onPick: (ep: Endpoint) => void;
  onPickOnMap?: () => void;
  onLine?: (lineId: string) => void;
  types?: SearchHit['type'][];
  autoFocus?: boolean;
  marker?: 'A' | 'B';
}

export function SearchBox({ id, label, placeholder, value, onPick, onPickOnMap, onLine, types, autoFocus, marker }: Props) {
  const [q, setQ] = useState(value?.name || '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setQ(value?.name || ''), [value]);
  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);
  const chapter = useStore(ui, (s) => s.chapter);
  const edition = useStore(ui, (s) => s.edition);
  const hits = open ? search(q, { types, limit: 8 }) : [];
  /** in-game places say when they open */
  const note = (h: SearchHit) => {
    const p = h.type === 'place' ? placeById.get(h.id) : undefined;
    const n = p && isPoi(p) ? poiNote(p, chapter, edition) : '';
    return n ? ` - ${n}` : '';
  };
  const listId = `${id}-list`;
  const choose = (h: SearchHit) => {
    setOpen(false);
    if (h.type === 'line') onLine?.(h.id);
    else if (h.endpoint) {
      onPick(h.endpoint);
      setQ(h.endpoint.name);
    }
  };
  return (
    <div class="searchbox">
      <label class="sr-only" for={id}>
        {label}
      </label>
      {marker && <span class={`sb-marker sb-marker-${marker}`} aria-hidden="true">{marker}</span>}
      <input
        ref={input}
        id={id}
        // a text input, as in the WAI-ARIA combobox pattern (Preact 11 types allow
        // role="combobox" there); the phone keyboard still shows a Search key
        type="text"
        enterKeyHint="search"
        autocomplete="off"
        spellcheck={false}
        placeholder={placeholder}
        value={q}
        role="combobox"
        aria-expanded={open && hits.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && hits[active] ? `${id}-opt-${active}` : undefined}
        maxLength={80}
        onInput={(e) => {
          setQ((e.target as HTMLInputElement).value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={(e) => {
          (e.target as HTMLInputElement).select();
          setOpen(true);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(hits.length - 1, a + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === 'Enter' && hits[active]) {
            e.preventDefault();
            choose(hits[active]);
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {onPickOnMap && (
        <button type="button" class="icon-btn sb-map" title="Choose on map" aria-label={`Choose ${label.toLowerCase()} on map`} onClick={onPickOnMap}>
          <Icon name="pin" />
        </button>
      )}
      {open && (hits.length > 0 || q) && (
        <ul class="sb-list" id={listId} role="listbox" aria-label={`${label} suggestions`}>
          {hits.map((h, i) => (
            <li
              key={h.type + h.id}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={i === active}
              class={`sb-opt${i === active ? ' is-active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(h);
              }}
            >
              {h.type === 'line' ? (
                <span class="badge badge-sm" ref={(el) => { if (h.color) setBadgeColors(el, { color: h.color, textColor: '#fff' }); }}>
                  {h.id}
                </span>
              ) : (
                <span class={`sb-kind sb-kind-${h.type}`} aria-hidden="true" />
              )}
              <span class="sb-text">
                <span class="sb-title">{h.title}</span>
                <span class="sb-sub">
                  {h.subtitle}
                  {note(h)}
                </span>
              </span>
            </li>
          ))}
          {q && hits.length === 0 && <li class="sb-empty">No matches. Try a neighborhood like "Tequesta" or a line like "1050".</li>}
          {onPickOnMap && (
            <li
              class="sb-opt sb-opt-map"
              role="option"
              aria-selected={false}
              onMouseDown={(e) => {
                e.preventDefault();
                setOpen(false);
                onPickOnMap();
              }}
            >
              <Icon name="pin" />
              <span class="sb-text">
                <span class="sb-title">Choose on map</span>
              </span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
