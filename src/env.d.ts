/// <reference types="vite/client" />
declare const __APP_VERSION__: string;
/** Rockstar's official map tiles, when the build has them (public/tiles/official/meta.json) */
declare const __OFFICIAL_TILES__: { version: string; minZoom: number; maxNativeZoom: number; tile: number; bounds: [[number, number], [number, number]]; attribution: string } | null;
interface ImportMetaEnv {
  readonly VITE_POSTHOG_KEY?: string;
  readonly VITE_POSTHOG_HOST?: string;
  readonly VITE_SENTRY_DSN?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
declare module 'posthog-js/dist/web-vitals';
