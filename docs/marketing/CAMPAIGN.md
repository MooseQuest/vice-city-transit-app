# VCT launch campaign (draft for Muse)

**Product:** VCT - Vice City Transit, https://vicecity.moosequest.app
**Channels:** Threads, Instagram, Facebook (organic; budget $0)
**Window:** 2 weeks from launch day, then a weekly cadence
**Owner:** Muse, Meta's AI agent (posting and replies). Paste-ready brief: [MUSE_BRIEF.md](MUSE_BRIEF.md). Questions to support@moosequest.net

## 1. Goal and success measures

GTA VI has been out for a couple of weeks and players are discovering that
Vice City has a working bus, train, Metro Mule and ferry network with no
map that tells you how to use it. VCT is that map.

| Goal | Measure (PostHog, `vice-city-web` project) | 2-week target |
|---|---|---|
| Get players to try it | Unique visitors with `utm_campaign=vct_launch` | 5,000 |
| Prove it is useful | `directions_planned` per visitor | 1.5+ |
| Get the PDFs out | `pdf_downloaded` | 1,000 |
| Build the timetable | `eta_observation` events | 300 reports |
| Grow the community | Threads/IG/FB follows and replies | Track baseline |

Every link uses UTM tags so PostHog splits traffic by platform and post
(section 6).

## 2. Audience

- **Role-players and immersion players** who ride buses on purpose and want
  to know where each line goes.
- **Completionists and explorers** chasing every station, ferry and island.
- **Content creators** doing "GTA VI on public transport only" challenges.
- **Transit and map nerds** who will love that it is built like a real
  transit app (and will happily correct our stop names).

## 3. Positioning and voice

- One line: **Vice City has buses. Now it has a trip planner.**
- Supporting: Every route. Every stop. Printable line maps. Free.
- Voice: a deadpan, helpful local transit agency that knows its buses run
  late. Short sentences. Dry jokes about late buses and $3 fares. Never
  mean about the game or other fan projects.
- Plain en_US English. No emoji in the graphics; keep copy clean and
  readable (Muse's call on emoji in captions, but keep it light).

### Must-haves in every post

- It is **free** and **unofficial**. Include "Unofficial fan project, not
  affiliated with Rockstar Games" in bios and at least once per caption
  thread. All graphics already carry it.
- Do **not** use Rockstar logos, official key art, trailer frames or
  in-game screenshots we did not take. Use only the graphics in
  [`assets/`](assets/) (generated from VCT's own maps) or screen
  recordings of VCT itself.
- Do not promise accuracy we do not have. Say "community-built" and invite
  corrections.

## 4. Key messages

1. **Plan a trip like a real transit app.** Pick where you are, where you
   are going, get bus, train, Metro Mule and ferry options with transfers.
2. **Every line as a printable PDF.** Poster-style maps, like the ones at
   the bus stops, ready for your phone or a second screen.
3. **Help us build the timetable.** There is no official schedule. When the
   game says "The next bus is estimated to arrive at 14:10", log it.
4. **It knows the game clock.** Type your HUD time; VCT tells you when you
   will arrive (in game time and real minutes).

## 5. Creative library

All in [`docs/marketing/assets/`](assets/), generated from the app's own
data with `npm run social`:

| File | Size | Use |
|---|---|---|
| `post-1-launch-1080x1080.png` | 1:1 | Launch post (IG feed, FB, Threads) |
| `post-2-airport-1080x1350.png` | 4:5 | "Airport to the beach, no transfers" (N02) |
| `story-1-late-bus-1080x1920.png` | 9:16 | Stories (IG, FB) with link sticker |
| `carousel-1..4-*.png` | 4:5 | PDF maps carousel: 1050, 1618, ferry, Central Line |
| `app-phone-directions.png` | phone | Real app screen: trip options |
| `app-phone-trip-steps.png` | phone | Real app screen: step-by-step trip with game clock |
| `app-phone-line-poster-style.png` | phone | Line 1029 in the in-game poster map style |
| `app-desktop-system-map.png` | desktop | Whole-network view |
| `../../public/og.png` | 1200x630 | Link preview (automatic) |

**Reel / video (record on a phone, 15 to 25 s):** open VCT, type
"airport" and "Washington Beach", tap the first option, scroll the steps,
switch to the poster map style, end on the PDF download. Caption overlay:
"How to get from VCIA to the beach without stealing a car." Trending audio
of Muse's choice.

## 6. Links (UTM-tagged)

Base: `https://vicecity.moosequest.app/`

| Platform | Link |
|---|---|
| Threads | `https://vicecity.moosequest.app/?utm_source=threads&utm_medium=social&utm_campaign=vct_launch` |
| Instagram (bio and story stickers) | `https://vicecity.moosequest.app/?utm_source=instagram&utm_medium=social&utm_campaign=vct_launch` |
| Facebook | `https://vicecity.moosequest.app/?utm_source=facebook&utm_medium=social&utm_campaign=vct_launch` |

Add `&utm_content=<post-id>` (for example `d0-launch`, `d1-pdfs`) to tell
posts apart. Deep links work too, for example the ferry trip:
`https://vicecity.moosequest.app/#/directions?from=district:ocean-beach&to=district:dalton-island`
(UTM parameters go before the `#`).

## 7. Calendar and copy

Times are suggestions in US Eastern; post when GTA players are online
(evenings and weekends).

### Day 0 - Launch

**Threads** (`d0-launch`)
> Vice City has buses. Now it has a trip planner.
>
> VCT plans trips across Vice City using only public transit: all 11 Metro Bus routes, the Central Line train, the Metro Mule and the Dalton Island ferry. Pick a start, pick a destination, get your options.
>
> Free, no sign-up: vicecity.moosequest.app
> Unofficial fan project, not affiliated with Rockstar.

Follow-up reply in the thread:
> Built from the bus-stop poster in Vice City. Stop names are still being confirmed, so if you spot one that is wrong, tell us and we will fix it.

**Instagram** feed, image `post-1-launch-1080x1080.png` (`d0-launch`)
> Vice City has buses. Now it has a trip planner.
>
> Every Metro Bus route, the Central Line, the Metro Mule and the Dalton Island ferry, planned like a real transit app. Free printable line maps too.
>
> Link in bio.
>
> Unofficial fan project, not affiliated with Rockstar Games.
>
> #GTA6 #GTAVI #ViceCity #Leonida #GTA6Community #GTARoleplay

Story: `story-1-late-bus-1080x1920.png` with a link sticker ("Plan a trip").

**Facebook** Page post, image `post-1-launch-1080x1080.png` (`d0-launch`)
> Getting around Vice City without a car? VCT is a free, fan-made trip planner for GTA VI's public transit: buses, the Central Line train, the Metro Mule and the ferry to Dalton Island. Pick where you are and where you are going and it gives you the routes, transfers and fares.
>
> Plus a printable PDF map for every line.
>
> https://vicecity.moosequest.app/?utm_source=facebook&utm_medium=social&utm_campaign=vct_launch&utm_content=d0-launch
>
> Unofficial fan project, not affiliated with Rockstar Games.

### Day 1 - Printable maps (carousel)

**Instagram / Facebook** carousel `carousel-1..4` (`d1-pdfs`)
> Every line has its own poster-style PDF map. Download the ones you ride and keep them on your phone or a second screen while you play.
>
> 1050 Balsero to Washington Beach. 1618 around the bay. The Dalton Island ferry. The Central Line. And the rest.
>
> All free at vicecity.moosequest.app (link in bio).

**Threads**
> We made a PDF map for every transit line in Vice City. Same look as the posters at the bus stops, but you can zoom.
>
> All 18 of them, free: vicecity.moosequest.app

### Day 3 - Help build the timetable

**Threads** (`d3-eta`)
> There is no official bus timetable for Vice City. So we are building one with you.
>
> Next time you are at a stop, the game tells you "The next bus is estimated to arrive at 14:10". Log the stop, the line and both times in VCT (Report tab). Takes 10 seconds.
>
> We will publish real frequencies once there are enough reports.

**Instagram** story sequence (3 frames): 1) "Waiting for a bus in Vice City?" 2) phone screen of the Report tab 3) "Log the ETA. We build the timetable." with link sticker.

**Facebook** same copy as Threads, plus the link.

### Day 5 - Route spotlight: N02

**All platforms**, image `post-2-airport-1080x1350.png` (`d5-n02`)
> Landed at VCIA? The N02 runs from the terminals all the way to Washington Beach. One bus, no transfers, $3.
>
> Or skip the ride from your seat. We will not judge.

### Day 7 - Easter egg

**Threads** (`d7-baslero`)
> Fun fact: the route sign at Vice City bus stops lists the 1032 as "BASLERO - SOUTHSIDE". The neighborhood is Balsero. Even fictional transit agencies have typos.
>
> The 1032 is on VCT, spelled correctly, with every stop.

### Day 9 - Ferry to Dalton Island

**All platforms**, phone screen of the ferry trip (`d9-ferry`)
> Dalton Island has no road. To get there you take the ferry from Waxman Island ($50). VCT knows that, and it will not tell you to swim.
>
> Ocean Beach to Dalton Island: vicecity.moosequest.app

### Day 11 - The Metro Mule

**Threads / Instagram** (`d11-mule`)
> Vice City's monorail-style people mover is the Metro Mule: the Mule City Line through Downtown and the Mule Airport Line at VCIA. Both are on the VCT map, along with every connection to the buses and the Central Line.
>
> Station positions are still being confirmed. Seen one in game? Tell us.

### Day 14 - Recap

**All platforms** (`d14-recap`)
> Two weeks of VCT: [X] trips planned, [Y] PDF maps downloaded and [Z] bus ETAs reported by you. Thank you.
>
> Next up: real frequencies from your reports, and confirmed stop names. Keep them coming.

Pull X, Y, Z from PostHog (`directions_planned`, `pdf_downloaded`,
`eta_observation` counts).

### Ongoing (weekly)

- **Route of the week**: one line, its carousel slide, and a fun stop.
- **Corrections shout-out**: thank players who fixed a stop name (first
  name or handle only with their permission).
- **Challenge prompt**: "Fastest public-transport-only route from
  Southside to Decor District? Show us your time."

## 8. Community playbook

- Reply to every question in the first 48 hours. Point people to the
  in-app Report tab for data, and to support@moosequest.net for anything
  else.
- When someone reports a wrong stop or station, thank them and log it as a
  GitHub data-correction issue (or forward to support@moosequest.net).
- Do not argue about accuracy. "Thanks, we will check that in game" is the
  answer.
- Share, do not copy, other fan projects. Never repost others' maps.
- Engage under big GTA VI posts only when VCT genuinely answers the
  question (getting around, buses, the ferry, the airport).
- In Facebook groups, follow each group's self-promotion rules; ask a
  moderator first.

## 9. Paid (optional, only if approved later)

The plan is organic. If a small boost is approved later, boost the Day 0
Instagram post only, target 18+ GTA VI interest, and **turn off the Meta
Audience Network placement**: on the moosequest.net campaign it produced
mostly accidental taps (median 5 s on site, no conversions).

## 10. Reporting

Weekly to Kris: visitors by `utm_source`, trips planned, PDFs downloaded,
ETA reports, top requested destinations (from `directions_planned`),
follower changes per platform, and the best-performing post. A PostHog
dashboard with these insights can be added to the `vice-city-web`
project.

## 11. Open questions for Kris / Muse

1. Which accounts post: MooseQuest brand accounts or a new VCT handle
   (for example `@vicecitytransit` style)? A dedicated handle reads more
   like a transit agency and suits the voice.
2. Launch date: this plan assumes the site is live at
   vicecity.moosequest.app first.
3. Emoji policy for captions on social (the product UI has none).
