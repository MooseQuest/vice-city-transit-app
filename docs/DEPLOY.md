# Deploying VCT

VCT is a static site. Production is **Cloudflare Pages** (free plan),
deployed from GitHub Actions with `wrangler pages deploy`, matching the
other MooseQuest Pages sites.

## One-time setup

1. **Cloudflare Pages project.** In the MooseQuest Cloudflare account,
   create a Pages project named `vice-city-transit` (Direct Upload, no Git
   integration needed).
2. **GitHub secrets** (repository Settings > Secrets and variables > Actions):
   - `CLOUDFLARE_API_TOKEN`: token with *Account > Cloudflare Pages: Edit*
     (the existing `CF_PAGES_DEPLOY_TOKEN` in the vault works).
   - `CLOUDFLARE_ACCOUNT_ID`: the MooseQuest account id.
   - Optional `SENTRY_AUTH_TOKEN`: to upload source maps to
     `moosequest/vice-city-web`.
3. **Custom domain.** In the Pages project, add `vicecity.moosequest.app`.
   If `moosequest.app` is a zone in the same Cloudflare account, the CNAME
   is created automatically. Otherwise add at the DNS provider:
   `vicecity  CNAME  vice-city-transit.pages.dev`.
4. **PostHog key.** Put the `vice-city-web` project's `phc_` key in
   `.env.production` (`VITE_POSTHOG_KEY`) and commit.

The site is public: do not put it behind Cloudflare Access.

## Every deploy

`.github/workflows/deploy.yml` runs on pushes to `main` (and manually):
install, test, build data, generate PDFs and images with Playwright,
build, optionally upload source maps to Sentry, remove `*.map` files, and
deploy `dist/` to Pages. Security headers come from `public/_headers`.

## Releases

Push a tag such as `v1.0.0` (or run the *Release* workflow manually on
`main`). `.github/workflows/release.yml` builds everything and publishes a
GitHub Release with `vct-site-<version>.zip` and `vct-maps-<version>.zip`
(all PDF line maps) attached, using the notes in `CHANGELOG.md`.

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
