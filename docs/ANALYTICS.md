# Analytics and monitoring

## PostHog (product analytics)

- Project: `vice-city-web` (one PostHog project per MooseQuest product), US cloud.
- Key: `VITE_POSTHOG_KEY` in `.env.production` (public `phc_` key).
- Runs only on `vicecity.moosequest.app`; off with DNT/GPC or the Settings toggle.
- `persistence: localStorage`, `person_profiles: identified_only` (no person
  profiles are created, keeping usage inside the free tier),
  autocapture on, session recording off, surveys off, remote script loading off.
  Links whose address carries what a rider typed (the Report page's "Send on
  GitHub" and "Email" buttons) have `ph-no-capture`, so autocapture never
  records their notes; the share itself is the `observations_shared` event.
- Pageviews are captured manually on every hash route change.
- `before_send` rewrites `$current_url` and `$pathname` on every event so hash
  routes read as real paths (`#/line/1050` -> `/line/1050`, UTM tags kept).
  PostHog **Web analytics** therefore shows each view as its own page.
- Core Web Vitals (LCP, INP, CLS, FCP) are captured as `$web_vitals`. The
  web-vitals extension is bundled from `posthog-js/dist/web-vitals` because
  remote script loading is off (and blocked by the CSP); attribution is off.

### Web analytics (replaces Cloudflare Web Analytics)

Cloudflare's Web Analytics beacon is disabled for vicecity.moosequest.app (a
zone Configuration Rule turns off Real User Monitoring for this host only).
PostHog's Web analytics view covers the same ground: visitors, page views,
sessions, bounce rate, top paths, entry and exit pages, referrers and UTM
channels, devices, browsers and countries, plus Core Web Vitals per page.

### Custom events

| Event | When | Properties |
|---|---|---|
| `app_loaded` | First paint | `standalone` |
| `$pageview` | Every route change | `$current_url` |
| `directions_planned` | Trip computed | `from_kind`, `to_kind`, `from_name`, `to_name`, `results`, `best_game_min`, `best_lines`, `clock_set` |
| `itinerary_opened` | Option opened | `index`, `game_min`, `lines`, `transfers`, `clock_set` (game clock already set) |
| `mode_toggled` | Mode chip | `mode`, `on` |
| `modes_reset` | "Turn on" pressed on the notice that a travel mode is off | `off` (the modes that were off) |
| `pick_on_map` | Map pick | `target` |
| `line_viewed` / `stop_viewed` / `place_viewed` | Detail pages | id fields; `poi_category` for in-game places |
| `chapter_set` | Story chapter picked | `chapter` (1 to 5 or `finished`), `via` (`welcome` or `settings`) |
| `chapter_skipped` | First-visit story question skipped | |
| `edition_set` | Game edition picked | `edition` (`standard` or `ultimate`), `via` |
| `pois_toggled` | In-game places shown or hidden on the map | `on`, `via` |
| `holidays_toggled` | Holiday themes turned on or off in Settings | `on` |
| `announcement_seen` | What's-new card first shown on this device | `id` |
| `announcement_clicked` | A link on the what's-new card followed (closes it) | `id`, `target` (`places` or `holidays`) |
| `announcement_dismissed` | What's-new card closed | `id` |
| `pdf_downloaded` | PDF link | `line_id`, `from` |
| `eta_observation` | ETA report saved | `stop_id`, `stop_name`, `line_id`, `observed_min`, `eta_min`, `wait_min`, `arrived_min`, `platform` |
| `eta_override_used` | Rider entered a stop ETA in a trip | `stop_id`, `line_id` |
| `observations_shared` / `observations_exported` | Report sharing | `via`, `count` |
| `stop_name_suggested` | Name correction | `stop_id`, `via` |
| `clock_set` | Game clock set | `seconds_per_minute`, `had_trip` (a trip was planned at the time), `first_time` |
| `map_style_changed` | Style switch | `style` (`maps`, `poster`, `dark` or `game`), `from` (`map` for the map's style button) |
| `sheet_resized` | Phone sheet dragged to a new size | `to` (peek, half or full), `via` |
| `share_clicked` / `support_clicked` | Share and support links | |

UTM parameters on campaign links are captured automatically, so campaign
traffic can be split by `utm_source` (threads, instagram, facebook).

### Trip funnel

The "VCT trips and game clock" dashboard in PostHog answers: how many people
plan a trip, how many open one to follow it, and how many of those use the
in-game clock.

1. `directions_planned` (a trip was planned)
2. `itinerary_opened` (they opened an option to follow it step by step)
3. game time set: `clock_set` after opening, or `itinerary_opened` with
   `clock_set = true` (the clock was set before planning)

### Turning ETA reports into timetables

`eta_observation` events are the raw material for real frequencies:

```sql
-- PostHog SQL: median wait per stop and line
SELECT properties.line_id AS line, properties.stop_id AS stop,
       count() AS reports, quantile(0.5)(toFloat(properties.wait_min)) AS median_wait
FROM events
WHERE event = 'eta_observation'
GROUP BY line, stop
ORDER BY reports DESC
```

A median wait `w` at a stop suggests a headway of roughly `2w`. Once a
line has enough reports, update its `headwayMin` in `data/lines/*.json`.

## Sentry (errors and performance)

- Project: `moosequest/vice-city-web`, DSN in `.env.production`.
- Starts only when analytics are allowed: not when the visitor opts out in
  Settings (switching off also closes a running client) or the browser sends
  Do Not Track or Global Privacy Control (`src/lib/privacy.ts`).
- `browserTracingIntegration`, `tracesSampleRate: 0.1`, no session replay.
- `dataCollection: { userInfo: false, ... }`: no IP address on sessions or
  events (`infer_ip: never`), no user, headers, cookies, query strings or
  bodies.
- Release: `vice-city-web@<package version>`. Source maps are built hidden
  and uploaded only when `SENTRY_AUTH_TOKEN` is configured, then deleted
  before deploy.

## Free-tier budget

PostHog free: 1M events/month. Sentry developer plan: 5k errors and 5M
spans/month. At 10% trace sampling and anonymous events, VCT stays well
inside both for tens of thousands of monthly visitors.
