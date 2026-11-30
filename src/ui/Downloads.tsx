// SPDX-License-Identifier: MIT
import { track } from '../lib/analytics';
import { linesByMode, MODE_LABEL } from '../lib/net';
import { Icon, LineBadge, PanelHeader } from './common';

export const pdfHref = (lineId: string) => `/maps/vct-${lineId.toLowerCase()}.pdf`;

export function Downloads() {
  return (
    <div class="downloads">
      <PanelHeader title="Printable maps" />
      <p class="lead">Poster-style PDF maps for every line, sized for phones and printing. Download the ones you use and open them on your phone while you play.</p>
      <ul class="rows">
        <li>
          <a class="row" href="/maps/vct-system-map.pdf" download onClick={() => track('pdf_downloaded', { line_id: 'system', from: 'downloads' })}>
            <span class="badge badge-md badge-system">ALL</span>
            <span class="row-text">
              <span class="row-title">Full system map</span>
              <span class="row-sub">Every bus, train, Metro Mule and ferry line</span>
            </span>
            <Icon name="download" />
          </a>
        </li>
      </ul>
      {linesByMode().map((g) => (
        <section key={g.mode}>
          <h3 class="group-title">{MODE_LABEL[g.mode]}</h3>
          <ul class="rows">
            {g.lines.map((l) => (
              <li key={l.id}>
                <a class="row" href={pdfHref(l.id)} download onClick={() => track('pdf_downloaded', { line_id: l.id, from: 'downloads' })}>
                  <LineBadge line={l} />
                  <span class="row-text">
                    <span class="row-title">{l.name}</span>
                    <span class="row-sub">PDF, {l.stopIds.length} stops</span>
                  </span>
                  <Icon name="download" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p class="fineprint">Tip: add VCT to your home screen (Share, then Add to Home Screen) and the app and any maps you opened keep working offline.</p>
    </div>
  );
}
