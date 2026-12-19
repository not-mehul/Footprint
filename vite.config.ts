/// <reference types="vitest/config" />
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { worldPlaces } from 'dusk-dawn/places/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    svelte(),
    // Offline place search: mountains, parks, lakes, islands and regions, and towns of 3,000 or more.
    worldPlaces({ fileName: 'places/outdoors.txt', kinds: ['mountain', 'nature', 'water', 'park', 'island', 'region'] }),
    worldPlaces({ fileName: 'places/towns.txt', kinds: ['city'], minRank: 28 }),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? 'dev'),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Keep in sync with android.minWebViewVersion in capacitor.config.ts.
    target: ['chrome111'],
    // MapLibre is one large chunk on its own; it loads with the map.
    chunkSizeWarningLimit: 1200,
  },
  server: {
    port: 5173,
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
  },
});
