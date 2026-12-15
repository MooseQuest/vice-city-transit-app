// SPDX-License-Identifier: MIT
// Story progress (chapter and edition) and the in-game places it unlocks.
import { useMemo } from 'preact/hooks';
import { track } from '../lib/analytics';
import { districtName, net } from '../lib/net';
import { CHAPTERS, chapterLabel, isPoi, POI_CATEGORIES, POI_GROUPS, poiBadges, poiCategory, poiClosed, type Chapter, type Edition } from '../lib/poi';
import { goBack, navigate, type Route } from '../lib/route';
import { useStore } from '../lib/store';
import type { Place } from '../lib/types';
import { ui } from '../lib/ui-state';
import { Icon, Link, PanelHeader, Tag } from './common';

function setChapter(chapter: Chapter, via: string) {
  ui.set({ chapter, ...(via === 'settings' ? { storyAsked: true } : {}) });
  track('chapter_set', { chapter: chapter === 6 ? 'finished' : chapter, via });
}

function setEdition(edition: Edition, via: string) {
  ui.set({ edition });
  track('edition_set', { edition, via });
}

/** Chapter chips and the edition switch, shared by the first-visit card and Settings. */
export function StoryControls({ via }: { via: 'welcome' | 'settings' }) {
  const chapter = useStore(ui, (s) => s.chapter);
  const edition = useStore(ui, (s) => s.edition);
  return (
    <div class="story-controls">
      <div class="chips" role="radiogroup" aria-label="Story chapter">
        {CHAPTERS.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={chapter === c} class={`chip${chapter === c ? ' is-on' : ''}`} onClick={() => setChapter(c, via)}>
            {chapterLabel(c)}
          </button>
        ))}
      </div>
      <div class="seg" role="radiogroup" aria-label="Game edition">
        {([['standard', 'Standard Edition'], ['ultimate', 'Ultimate Edition']] as [Edition, string][]).map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={edition === k} class={`seg-btn${edition === k ? ' is-on' : ''}`} onClick={() => setEdition(k, via)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Asked once, on the first visit. Skipping keeps every place shown with its badges. */
export function StoryCard() {
  const asked = useStore(ui, (s) => s.storyAsked);
  const chapter = useStore(ui, (s) => s.chapter);
  if (asked) return null;
  return (
    <section class="story-card" aria-labelledby="story-card-title">
      <h3 id="story-card-title" class="story-card-title">
        Where are you in the story?
      </h3>
      <p class="fineprint">Shops, garages and jobs open as the story goes on. Pick your chapter and VCT fades the ones you cannot use yet. You can change this any time in Settings.</p>
      <StoryControls via="welcome" />
      <div class="detail-actions">
        {chapter ? (
          <button type="button" class="btn btn-primary" onClick={() => ui.set({ storyAsked: true })}>
            Done
          </button>
        ) : (
          <button
            type="button"
            class="btn btn-ghost"
            onClick={() => {
              ui.set({ storyAsked: true });
              track('chapter_skipped');
            }}
          >
            Skip
          </button>
        )}
      </div>
    </section>
  );
}

export function PoiBadges({ place }: { place: Place }) {
  const chapter = useStore(ui, (s) => s.chapter);
  const edition = useStore(ui, (s) => s.edition);
  const badges = poiBadges(place, chapter, edition);
  if (!badges.length) return null;
  return (
    <>
      {badges.map((b) => (
        <Tag key={b.text} tone={b.dim ? 'warn' : 'neutral'} title={b.title}>
          {b.text}
        </Tag>
      ))}
    </>
  );
}

/** Short status text for lists and search suggestions. */
export function poiNote(place: Place, chapter: Chapter | null, edition: Edition | null): string {
  return poiBadges(place, chapter, edition)
    .map((b) => b.text)
    .join(', ');
}

/** Browse the in-game places by category. */
export function PlacesList({ route }: { route: Route }) {
  const chapter = useStore(ui, (s) => s.chapter);
  const edition = useStore(ui, (s) => s.edition);
  const asked = route.params.get('cat') || '';
  const cat = Object.hasOwn(POI_CATEGORIES, asked) ? asked : '';
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of net.places) if (isPoi(p)) m.set(p.category, (m.get(p.category) || 0) + 1);
    return m;
  }, []);
  const items = useMemo(
    () =>
      cat
        ? net.places
            .filter((p) => isPoi(p) && p.category === cat)
            .map((p) => ({ p, closed: poiClosed(p, chapter, edition) }))
            .sort((a, b) => Number(a.closed) - Number(b.closed) || a.p.name.localeCompare(b.p.name))
        : [],
    [cat, chapter, edition],
  );
  if (cat) {
    const c = POI_CATEGORIES[cat];
    return (
      <div class="places-list">
        <PanelHeader title={c.plural} onBack={() => goBack(() => navigate('places'))} />
        <p class="sub">{chapter ? `Showing what is open in ${chapterLabel(chapter).toLowerCase()} first.` : 'Set your chapter in Settings to see what is open to you.'}</p>
        <ul class="rows">
          {items.map(({ p, closed }) => (
            <li key={p.id}>
              <Link class={`row${closed ? ' is-closed' : ''}`} view="place" id={p.id}>
                <PoiGlyph place={p} />
                <span class="row-text">
                  <span class="row-title">{p.name}</span>
                  <span class="row-sub">
                    {districtName(p.district)} <PoiBadges place={p} />
                  </span>
                </span>
                <Icon name="chevron" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div class="places-list">
      <PanelHeader title="In-game places" onBack={() => goBack(() => navigate('home'))} />
      <p class="sub">
        {chapter ? `${chapterLabel(chapter)}${edition ? `, ${edition === 'ultimate' ? 'Ultimate' : 'Standard'} Edition` : ''}. ` : ''}
        <Link view="settings" params={{ focus: 'story' }}>
          {chapter ? 'Change' : 'Set your chapter'}
        </Link>
      </p>
      {POI_GROUPS.map((g) => (
        <section key={g.id}>
          <h3 class="group-title">{g.label}</h3>
          <ul class="rows">
            {Object.entries(POI_CATEGORIES)
              .filter(([k, c]) => c.group === g.id && counts.get(k))
              .map(([k, c]) => (
                <li key={k}>
                  <Link class="row" view="places" params={{ cat: k }}>
                    <span class={`poi-glyph m-grp-${c.group}`} aria-hidden="true">
                      <svg viewBox="0 0 24 24">
                        <path d={c.glyph} />
                      </svg>
                    </span>
                    <span class="row-text">
                      <span class="row-title">{c.plural}</span>
                      <span class="row-sub">{counts.get(k)} on the map</span>
                    </span>
                    <Icon name="chevron" />
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      ))}
      <p class="fineprint">
        Locations come from the Open GTA 6 Map and gtadb.org community maps (CC BY 4.0), fitted onto the transit poster, so a pin can be a block or so off. <Link view="about">Credits</Link>.
      </p>
    </div>
  );
}

export function PoiGlyph({ place }: { place: Place }) {
  const c = poiCategory(place);
  if (!c) return null;
  return (
    <span class={`poi-glyph m-grp-${c.group}`} aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d={c.glyph} />
      </svg>
    </span>
  );
}
