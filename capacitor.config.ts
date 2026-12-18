import type { CapacitorConfig } from '@capacitor/cli';

// The Android shell (android/): Capacitor's WebView host for the page, and
// the Footprint plugin for what has to keep running with the screen off
// (the tracking service, its alerts) or that only the phone can do (Health
// Connect, saving a file where the person chooses).
const config: CapacitorConfig = {
  appId: 'io.github.notmehul.footprint',
  appName: 'Footprint',
  webDir: 'dist',
  // WebView background before the page paints; matches the Dusk surface.
  backgroundColor: '#0f0d0b',
  server: {
    // Android keys a WebView's IndexedDB by origin, so this is where every
    // track lives. Named outright, so a change of Capacitor's default can
    // never open an empty logbook.
    hostname: 'localhost',
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    // Keep in sync with build.target in vite.config.ts.
    minWebViewVersion: 111,
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
      style: 'DEFAULT',
    },
  },
};

export default config;
