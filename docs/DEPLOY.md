# Deploying VCT

VCT is a static site. Production is **Cloudflare Pages** (free plan),
deployed from GitHub Actions with `wrangler pages deploy`, matching the
other MooseQuest Pages sites.

## One-time setup

1. **Cloudflare Pages project.** In the MooseQuest Cloudflare account,
   create a Pages project named `vice-city-transit` (Direct Upload, no Git
   integration needed).
2. **GitHub secrets** (repository Settings > Secrets and variables > Actions):
   - `CLOUDFLARE_API_TOKEN`: token with *Account > Cloudflare Pages: Edit*.
     Prefer a token made for this repository alone, so it can be rotated or
     revoked without touching the other MooseQuest sites (the shared
     `CF_PAGES_DEPLOY_TOKEN` in the vault also works).
   - `CLOUDFLARE_ACCOUNT_ID`: the MooseQuest account id.
   - Optional `SENTRY_AUTH_TOKEN`: to upload source maps to
     `moosequest/vice-city-web`.
3. **Custom domain.** In the Pages project, add `vicecity.moosequest.app`.
   `moosequest.app` is a zone in the same MooseQuest Cloudflare account,
   so Pages creates the DNS record for you.
4. **PostHog.** The `vice-city-web` project (id 777884) key is already in
   `.env.production`. Recommended in its project settings: add
   `https://vicecity.moosequest.app` to Authorized URLs, and turn on
   "Discard client IP data" if you prefer no IP-derived location.

5. **GitHub environment.** In Settings > Environments > `production`, set
   Deployment branches to `main` only, so a manual run of the Deploy
   workflow cannot put another branch on the live site.

The site is public: do not put it behind Cloudflare Access.

## Every deploy

`.github/workflows/deploy.yml` runs on pushes to `main` (and manually). It
is split so each secret reaches only the code that needs it:

1. **build** (no secrets): install, test, build data, generate PDFs and
   images with Playwright, build the site and add Sentry debug IDs.
2. **sentry**: uploads the source maps with the `@sentry/cli` version in
   the lockfile (installed without install scripts), only when
   `SENTRY_AUTH_TOKEN` is set.
3. **deploy** (`production` environment): removes `*.map` files and deploys
   `dist/` to Pages with an exact Wrangler version. It runs no project code.
4. **live-check** (no secrets): opens the live site in WebKit and Chromium
   and checks that the map draws, once more after 45 s if needed.

Actions are pinned to commit SHAs, and Dependabot proposes updates. Security
headers come from `public/_headers`.

## Releases

Push a tag such as `v1.0.0` (or run the *Release* workflow manually on
`main`). `.github/workflows/release.yml` builds everything and publishes a
GitHub Release with `vct-site-<version>.zip` and `vct-maps-<version>.zip`
(all PDF line maps) attached, using the notes in `CHANGELOG.md`. The tag
must look like `v1.2.3`, and an existing release is never overwritten:
bump the version or delete that release first.

## Manual deploy

```bash
npm ci && npx playwright install chromium
npm run data && npm run pdfs && npm run social && npm run build
find dist -name '*.map' -delete
npx wrangler pages deploy dist --project-name vice-city-transit --branch main
```

## Cost

Cloudflare Pages free plan (unlimited bandwidth, 500 builds/month; builds
run in GitHub Actions anyway), GitHub Actions free minutes, PostHog and
Sentry free tiers. Expected cost: $0/month.
