# Analytics and monitoring

## PostHog (product analytics)

- Project: `vice-city-web` (one PostHog project per MooseQuest product), US cloud.
- Key: `VITE_POSTHOG_KEY` in `.env.production` (public `phc_` key).
- Runs only on `vicecity.moosequest.app`; off with DNT/GPC or the Settings toggle.
- `persistence: localStorage`, `person_profiles: identified_only` (no person
  profiles are created, keeping usage inside the free tier),
  autocapture on, session recording off, surveys off, remote script loading off.
- Pageviews are captured manually on every hash route change.

### Custom events

| Event | When | Properties |
|---|---|---|
| `app_loaded` | First paint | `standalone` |
| `$pageview` | Every route change | `$current_url` |
| `directions_planned` | Trip computed | `from_kind`, `to_kind`, `from_name`, `to_name`, `results`, `best_game_min`, `best_lines`, `clock_set` |
| `itinerary_opened` | Option opened | `index`, `game_min`, `lines`, `transfers` |
| `mode_toggled` | Mode chip | `mode`, `on` |
| `pick_on_map` | Map pick | `target` |
| `line_viewed` / `stop_viewed` / `place_viewed` | Detail pages | id fields |
| `pdf_downloaded` | PDF link | `line_id`, `from` |
| `eta_observation` | ETA report saved | `stop_id`, `stop_name`, `line_id`, `observed_min`, `eta_min`, `wait_min`, `arrived_min`, `platform` |
| `eta_override_used` | Rider typed a stop ETA into a trip | `stop_id`, `line_id` |
| `observations_shared` / `observations_exported` | Report sharing | `via`, `count` |
| `stop_name_suggested` | Name correction | `stop_id`, `via` |
| `clock_set` | Game clock set | `seconds_per_minute` |
| `map_style_changed` | Style switch | `style` |
| `share_clicked` / `support_clicked` | Share and support links | |

UTM parameters on campaign links are captured automatically, so campaign
traffic can be split by `utm_source` (threads, instagram, facebook).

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
- `browserTracingIntegration`, `tracesSampleRate: 0.1` (0 if analytics are
  opted out), no session replay, request headers stripped.
- Release: `vice-city-web@<package version>`. Source maps are built hidden
  and uploaded only when `SENTRY_AUTH_TOKEN` is configured, then deleted
  before deploy.

## Free-tier budget

PostHog free: 1M events/month. Sentry developer plan: 5k errors and 5M
spans/month. At 10% trace sampling and anonymous events, VCT stays well
inside both for tens of thousands of monthly visitors.
