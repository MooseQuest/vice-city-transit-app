// SPDX-License-Identifier: MIT
// Public, build-time configuration. PostHog project keys and Sentry DSNs are
// designed to ship in client code; they are not secrets. Telemetry only runs
// on the production hostname so forks and local builds never report into the
// MooseQuest projects.
export const SITE_URL = 'https://vicecity.moosequest.app';
export const PROD_HOSTS = ['vicecity.moosequest.app'];
export const SUPPORT_EMAIL = 'support@moosequest.net';
export const REPO_URL = 'https://github.com/MooseQuest/vice-city-transit-app';
export const APP_VERSION: string = __APP_VERSION__;
/** Rockstar's official map as tiles, when this build has them (scripts/build-official-tiles.py) */
export const OFFICIAL_TILES = __OFFICIAL_TILES__;

export const POSTHOG_KEY: string = import.meta.env.VITE_POSTHOG_KEY || '';
export const POSTHOG_HOST: string = import.meta.env.VITE_POSTHOG_HOST || 'https://us.i.posthog.com';
export const SENTRY_DSN: string = import.meta.env.VITE_SENTRY_DSN || '';

export function isProductionHost(): boolean {
  try {
    return PROD_HOSTS.includes(location.hostname);
  } catch {
    return false;
  }
}
