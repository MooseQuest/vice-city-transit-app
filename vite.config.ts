import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
// Rockstar's official map as tiles (scripts/build-official-tiles.py): offered as a map style only when built
const officialTiles = new URL('./public/tiles/official/meta.json', import.meta.url);
const official = existsSync(officialTiles) ? JSON.parse(readFileSync(officialTiles, 'utf8')) : null;

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __OFFICIAL_TILES__: JSON.stringify(official),
  },
  // JSON modules ship as JSON.parse('...'): the browser reads a string of JSON
  // much faster than the same data written as a JavaScript object
  json: { stringify: true },
  esbuild: {
    jsx: 'automatic',
    jsxImportSource: 'preact',
  },
  resolve: {
    alias: {
      react: 'preact/compat',
      'react-dom': 'preact/compat',
    },
  },
  build: {
    target: 'es2020',
    sourcemap: 'hidden',
    cssCodeSplit: false,
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks: {
          leaflet: ['leaflet'],
        },
      },
    },
  },
  server: { port: 5173 },
});
