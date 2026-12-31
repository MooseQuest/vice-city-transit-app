// SPDX-License-Identifier: MIT
import { APP_VERSION, REPO_URL, SUPPORT_EMAIL } from '../config';
import { net } from '../lib/net';
import { Link, PanelHeader } from './common';

export function About() {
  const busStops = net.stops.filter((s) => s.kind === 'bus' && !s.offmap).length;
  return (
    <div class="prose">
      <PanelHeader title="About VCT" />
      <p>
        <strong>VCT (Vice City Transit)</strong> is a free, unofficial trip planner for the public transit in Grand Theft Auto VI. Pick where you are and where you want to go, and VCT finds a way there using only buses, the Central Line train, the Metro Mule people mover, the Dalton Island ferry and regional services.
      </p>
      <p>
        It is a reference guide, not a tracker: VCT cannot see your game or your location. Use the in-game clock in <Link view="settings">Settings</Link> to get arrival times.
      </p>
      <h3>What is in the data</h3>
      <ul>
        <li>
          {net.lines.filter((l) => l.mode === 'bus').length} Metro Bus routes hand-traced from the in-game "Vice-Dale County Transit System" poster, with {busStops} stops placed along them.
        </li>
        <li>Train, Metro Mule, ferry, Amloco and regional loop services and stop names reported by the player community.</li>
        <li>Neighborhoods as printed on the poster and points of interest named in community guides.</li>
        <li>
          All of Leonida, traced from the official map Rockstar Games released: the coast and islands, lakes and rivers, beaches, countryside and built-up land, and every road. The bus routes follow its streets. {net.districts.filter((d) => d.town).length} towns, the regional stations and stops, counties and named lakes, mountains, rivers and keys come from the community maps.
        </li>
        <li>
          {net.places.filter((p) => p.src).length} <Link view="places">in-game places</Link> (shops, garages, safehouses, jobs and activities) with the story chapter each opens in.
        </li>
      </ul>
      <p>
        Anything marked <em>estimate</em>, <em>community reported</em> or <em>name unverified</em> still needs confirming in game. Frequencies are estimates until enough riders <Link view="report">report the ETAs</Link> they see at stops. Distances use a scale of about 6.4 m per map unit, measured by fitting game-world coordinates from the community maps below onto the official map. Times assume 6 real seconds per in-game minute.
      </p>
      <h3>Map data credits</h3>
      <p class="fineprint">
        The map: the official Leonida map by Rockstar Games (released November 19, 2026). The Official map style shows it as released; the other styles are VCT's own drawings of the land, water and roads traced from it.
      </p>
      <p class="fineprint">
        In-game place locations, the towns, stations and natural features across Leonida, and the bay names, parks, marinas, bridge names and lifeguard towers on the map: Map data from{' '}
        <a href="https://github.com/fbritoferreira/gta6" target="_blank" rel="noopener noreferrer">
          Open GTA 6 Map
        </a>{' '}
        (fbritoferreira and contributors), CC BY 4.0. GTA VI Landmarks Data from{' '}
        <a href="https://map.gtadb.org" target="_blank" rel="noopener noreferrer">
          gtadb.org
        </a>{' '}
        (gtadb.org and all contributors), CC BY 4.0. VCT changed the data: it keeps only names, types and positions, fits the positions onto the official map and adds chapter notes. License:{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">
          CC BY 4.0
        </a>
        .
      </p>
      <h3>Help improve it</h3>
      <p>
        Report ETAs, stop names and corrections in the app, by email at <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('[VCT] Feedback')}`}>{SUPPORT_EMAIL}</a>, or on <a href={REPO_URL} target="_blank" rel="noopener noreferrer">GitHub</a>. Code and data contributions are welcome; see CONTRIBUTING.md in the repository.
      </p>
      <h3>Legal</h3>
      <p class="fineprint">
        VCT is a non-commercial fan project by MooseQuest. It is not affiliated with, endorsed by or sponsored by Rockstar Games or Take-Two Interactive. Grand Theft Auto, GTA, Vice City and related names are trademarks of Take-Two Interactive Software, Inc. The Official map style shows Rockstar Games' official Leonida map, which is Rockstar's artwork and not covered by VCT's licenses; VCT's other map styles are drawings made for this project, traced from that map. No game files are distributed. Source code is MIT licensed; VCT's transit and place data is CC BY 4.0.
      </p>
      <p class="fineprint">Version {APP_VERSION}</p>
    </div>
  );
}

export function Privacy() {
  return (
    <div class="prose">
      <PanelHeader title="Privacy" />
      <p>VCT has no accounts, no ads and sets no cookies. Here is everything it does with data.</p>
      <h3>On your device</h3>
      <p>Your map style, travel-mode choices, in-game clock, story chapter and edition, holiday theme setting, and the ETA reports you save are stored in your browser's local storage. Clear your site data to remove them.</p>
      <h3>Anonymous usage statistics (PostHog)</h3>
      <p>
        On vicecity.moosequest.app we count page views and feature use (for example: a trip was planned between two neighborhoods, a PDF was downloaded, an ETA was reported) with PostHog, hosted in the United States. Events use a random identifier kept in local storage, not your name or email. We do not record sessions or keystrokes. Statistics are off if your browser sends Do Not Track or Global Privacy Control, and you can switch them off in <Link view="settings">Settings</Link>.
      </p>
      <h3>Error reports (Sentry)</h3>
      <p>If the app crashes we send the error, the page it happened on, your browser type and a small sample of performance timings to Sentry so we can fix it. We do not send your IP address or other personal information, and nothing is sent when you switch off sharing in Settings or your browser sends Do Not Track or Global Privacy Control.</p>
      <h3>ETA reports</h3>
      <p>An ETA report contains the stop, line, in-game times, optional platform and optional note. When statistics are on it is sent anonymously; it may be published in aggregated form in the project's open data.</p>
      <h3>Contact</h3>
      <p>
        Questions or deletion requests: <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('[VCT] Privacy')}`}>{SUPPORT_EMAIL}</a>.
      </p>
    </div>
  );
}
