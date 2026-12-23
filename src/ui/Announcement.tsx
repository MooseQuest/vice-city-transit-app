// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'preact/hooks';
import { track } from '../lib/analytics';
import { ANNOUNCEMENT as A, announcementLive } from '../lib/announce';
import { load, save } from '../lib/storage';
import { useStore } from '../lib/store';
import { ui } from '../lib/ui-state';
import { Icon, Link } from './common';

const DISMISSED = `announce:${A.id}`;
const SEEN = `announceSeen:${A.id}`;

/**
 * What's new: in-game places and holiday themes. Shows on the home screen
 * during its run of days, once the story question is out of the way, until
 * the rider closes it or follows one of its links.
 */
export function AnnouncementCard() {
  const storyAsked = useStore(ui, (s) => s.storyAsked);
  const [dismissed, setDismissed] = useState(() => load<unknown>(DISMISSED, false) === true);
  const show = storyAsked && !dismissed && announcementLive(A, new Date());
  useEffect(() => {
    if (!show || load<unknown>(SEEN, false) === true) return;
    save(SEEN, true);
    track('announcement_seen', { id: A.id });
  }, [show]);
  if (!show) return null;
  const done = (target: 'places' | 'holidays' | 'close') => {
    save(DISMISSED, true);
    setDismissed(true);
    track(target === 'close' ? 'announcement_dismissed' : 'announcement_clicked', { id: A.id, ...(target === 'close' ? {} : { target }) });
  };
  return (
    <section class="announce" aria-labelledby="announce-title">
      <button type="button" class="icon-btn announce-close" aria-label="Close" onClick={() => done('close')}>
        <Icon name="close" />
      </button>
      <p class="announce-kicker">New in VCT</p>
      <h3 id="announce-title" class="announce-title">
        In-game places and holiday themes
      </h3>
      <p class="fineprint">
        Shops, garages, safehouses and jobs are on the map now, faded until your chapter opens them, and you can plan a trip to any of them. On holidays the water and the top bar dress up for the season.
      </p>
      <div class="detail-actions">
        <Link class="btn btn-primary btn-small" view="places" onClick={() => done('places')}>
          <Icon name="pin" /> Browse places
        </Link>
        <Link class="btn btn-ghost btn-small" view="settings" params={{ focus: 'holidays' }} onClick={() => done('holidays')}>
          Holiday themes
        </Link>
      </div>
    </section>
  );
}
