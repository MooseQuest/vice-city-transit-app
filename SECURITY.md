# Security policy

## Reporting a vulnerability

Please email **support@moosequest.net** with the subject line
`[VCT security]`. Include steps to reproduce and the impact you expect.
Do not open a public issue for security problems.

We aim to acknowledge reports within 3 business days and to fix confirmed
issues within 30 days. We are happy to credit reporters who want credit.

## Scope

- The site at https://vicecity.moosequest.app
- The code in this repository and its GitHub Actions workflows

Out of scope: third-party services (PostHog, Sentry, Cloudflare, GitHub)
except where our configuration of them is at fault; denial of service;
social engineering.

## How the site is hardened

- Static site, no server-side code, no accounts, no user-generated content
  rendered as HTML.
- Strict Content Security Policy (`script-src 'self'`, `style-src 'self'`,
  no inline scripts or styles, `connect-src` limited to PostHog and Sentry
  ingestion), HSTS, `X-Frame-Options: DENY`, `nosniff`, a restrictive
  `Permissions-Policy`, same-origin COOP, and same-origin CORP on app code
  (images stay embeddable for share cards). See
  [`public/_headers`](public/_headers).
- URL parameters are parsed against known ids and bounded coordinates;
  nothing from the URL or from storage is inserted as HTML.
- Telemetry libraries load from the site's own bundle; remote script
  loading in PostHog is disabled.
- Source maps are not deployed publicly.
- Dependencies are tracked by Dependabot and `npm audit` runs in CI.
- Deploy credentials live only in GitHub Actions secrets.
