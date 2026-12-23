# Privacy notice

_Last updated: 2026-11-30_

VCT (https://vicecity.moosequest.app) is a free fan-made trip planner. It
has no accounts, no ads and sets no cookies. This notice explains every
way it handles data. Questions or deletion requests:
support@moosequest.net.

## Stored on your device

Your map style, travel-mode choices, in-game clock setting, story chapter
and game edition, holiday theme setting, analytics opt-out choice and any
ETA reports you save are kept in your browser's local storage. They never
leave your device unless described below. Clearing site data removes them.

## Anonymous usage statistics (PostHog)

To learn which features help and where trips fail, the site sends
anonymous events to PostHog Cloud (United States): page views, trip
searches (start and destination names, number of results, the lines in
the fastest result), line, stop and place views, PDF downloads, map style
changes, the story chapter and game edition you pick, and ETA reports, plus how quickly pages load and respond (Core Web
Vitals). Each browser gets a random identifier stored in
local storage. PostHog sees the IP address of each request and uses it
only to estimate an approximate location (country or city). We do not
collect names, emails, precise device data or keystrokes, and we do not
record sessions. See
[docs/ANALYTICS.md](docs/ANALYTICS.md) for the full event list.

Statistics are not collected when:

- your browser sends Do Not Track or Global Privacy Control,
- you turn them off in Settings, or
- you use any copy of VCT other than vicecity.moosequest.app.

## Error monitoring (Sentry)

When something breaks, the error message, stack trace, page address and
browser type are sent to Sentry (United States) so we can fix it. About
10% of page loads also send performance timings, and each visit sends a
session ping (whether the page loaded without crashing). We ask Sentry not
to keep your IP address, and we send no user details, headers, cookies or
query strings.

Error monitoring follows the same switches as analytics: it is off when you
turn off "Share anonymous usage statistics and error reports" in Settings,
or when your browser sends Do Not Track or Global Privacy Control.

## ETA reports

An ETA report contains a stop, a line, in-game times, an optional
platform and an optional short note. Please do not put personal
information in the note. When statistics are on, reports are sent
anonymously and may be published in aggregated form as open data under
CC BY 4.0. You can also send reports yourself by email or GitHub, which
makes them visible under your email address or GitHub account.

## Hosting

The site is served by Cloudflare Pages, which processes standard request
data (such as IP address and user agent) to deliver and protect the site.

## Children

VCT is a guide for an M-rated game and is not directed at children under 13.

## Changes

Changes to this notice are tracked in the public repository.
