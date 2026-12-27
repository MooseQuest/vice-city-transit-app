// SPDX-License-Identifier: MIT
import { navigate } from '../lib/route';
import { ui } from '../lib/ui-state';
import { Icon, Link } from './common';
import { SearchBox } from './SearchBox';
import { AnnouncementCard } from './Announcement';
import { ModesOffNotice } from './Directions';
import { StoryCard } from './Story';

export function Home() {
  return (
    <div class="home">
      <div class="home-search">
        <SearchBox
          id="home-search"
          label="Search Vice City"
          placeholder="Search places, shops, stops, lines"
          value={null}
          onPick={(ep) => {
            if (ep.kind === 'stop' && ep.stopId) navigate('stop', ep.stopId);
            else if (ep.kind === 'place') navigate('place', ep.id);
            else {
              ui.set({ to: ep });
              navigate('directions', undefined, { to: `${ep.kind}:${ep.id}` });
            }
          }}
          onLine={(id) => navigate('line', id)}
        />
      </div>
      <ModesOffNotice />
      <StoryCard />
      <AnnouncementCard />
      <Link class="btn btn-primary btn-block" view="directions">
        <Icon name="route" /> Get directions
      </Link>
      <div class="home-grid">
        <Link class="tile" view="lines">
          <Icon name="list" />
          <span>All lines</span>
        </Link>
        <Link class="tile" view="places">
          <Icon name="pin" />
          <span>In-game places</span>
        </Link>
        <Link class="tile" view="report">
          <Icon name="flag" />
          <span>Report ETA</span>
        </Link>
        <Link class="tile" view="settings" params={{ focus: 'clock' }}>
          <Icon name="clock" />
          <span>Game clock</span>
        </Link>
      </div>
      <p class="fineprint">Tap any line or stop on the map for details. Right-click or long-press the map for directions from or to that spot.</p>
    </div>
  );
}
