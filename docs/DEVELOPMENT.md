# Developing Footprint

Footprint is built like the other Dusk & Dawn apps. The UI is a Svelte 5 page, a Capacitor 8 Android shell hosts it, and a Kotlin plugin does what a WebView can't. Sharing the stack keeps it looking and behaving like its siblings.

## Layout

| Where | What |
|---|---|
| `src/domain/` | Pure logic with no DOM, tested in `tests/unit`. Covers the model (Session, TrackPoint, Waypoint, PlannedRoute), geometry, track smoothing, stats and splits, route following and turns (`navigation.ts`), GPX/KML/GeoJSON (`formats.ts`), units, settings, backup format, tile maths and the offline trail router (`router.ts`) |
| `src/db/` | IndexedDB through Dexie: sessions, points, waypoints, routes, lists, photos (as blobs), settings, map packs; and the tile cache in a database of its own |
| `src/online/` | The opt-in online services: Waymarked Trails, Photon and Open-Meteo, each sending only what its file header says |
| `src/map/` | MapLibre: the style (OpenFreeMap vector tiles, terrain, contours, hillshade, satellite from EOX, POIs in `pois.ts`, the heatmap in `heat.ts`), the `fp://` protocol that serves tiles from the cache or a map file, downloads, PMTiles/MBTiles, and trail-finding for the planner (`trails.ts`) |
| `src/platform/` | The phone: where points come from (`tracker.ts`), the native plugin's interface (`native.ts`) and its stand-in for development and tests (`standin.ts`), files, links, haptics, the screen |
| `src/state/` | Runes state: the recorder, the UI, downloads, backup, and the actions the screens call |
| `src/components/` | The four sections (Map, Activities, Routes, Offline) and the full screens (live, summary, route, planner, area, settings) |
| `android/` | The Capacitor shell. `FootprintPlugin.kt` is the plugin; `tracking/` is the foreground service; `nav/Guide.kt` ports `navigation.ts`; `health/` writes to Health Connect; `maps/` reads map files; `trip/` is the trip plan's reminder, an AlarmManager alarm that posts a notification |

## How recording works

On the phone, `TrackingService` is a foreground service of type location. The page starts it while it is on screen, so "while using the app" location permission is enough; Footprint never asks for background location.

- **Storage.** Each fix goes first into the service's own SQLite store (`PointStore`). It is sent to the page only while the page is awake. When the page wakes it drains what it missed (`drainPoints`), stores the points in IndexedDB, and acknowledges them (`ackPoints`). Only then does the service forget them.
- **Saved state.** The recording's state is saved in SharedPreferences on every change (`Tracking`). If Android stops the service and restarts it, recording carries on where it left off. If Android can't restart it, the page finds the activity paused and offers to carry on.
- **Fix rate.** GPS fixes come every second, or every 5 s in Battery Saver. After 30 s within about 12 m of one spot they slow to 15 s, or 30 s in Battery Saver (`Cadence`).
- **Heights.** Where the phone has a barometer, height comes from air pressure, levelled by a slowly forgetting average of GPS's disagreement (`Altitude`). On Android 14+ GPS height is converted to height above sea level first.
- **Route alerts.** The service runs the same route guide as the page (`Guide.kt` against `navigation.ts`), so alerts come with the screen off. It vibrates, beeps and speaks (`Say.kt`, `Voice.kt`), and posts a heads-up notification. The page only shows the alert on the live screen, so nothing is said twice.

Footprint runs only in the Android app (Android 10 and later). The page has no browser fallbacks: no recording from the Geolocation API, no web notifications, no downloads. For development (`npm run dev`) and the end-to-end tests (`vite build --mode e2e`), `native.ts` registers `standin.ts` as the plugin's web implementation. It plays the tracking service with the desktop browser's location, keeping points until the page acknowledges them, and answers the rest as a phone without a barometer, Health Connect or map files would. `import.meta.env.MODE` is replaced at build time, so a release build (`npm run build`, mode `production`) doesn't contain the stand-in; CI checks that it doesn't.

## Design choices

- **Location.** Footprint uses the platform's own LocationManager (the GPS, else the platform's fused provider) instead of Play services' FusedLocationProvider. It needs no Google services, which suits a privacy-first app.
- **Stationary detection.** This uses GPS fixes staying within a few metres for 30 s, instead of the accelerometer or step detector. It needs no extra sensor permission, and it decides on the same fixes the track is made of.
- **No pure black.** Battery Saver keeps to Dusk, the dark theme, whose surfaces are near-black. The design system has no pure black theme, and its contrast checks cover only Dusk and Dawn.
- **Auto-pause.** The settings have no auto-pause. Moving time already leaves out the stops, and a recording that pauses itself loses the start of the next stretch.
- **Snap-to-trail** runs on the phone with an A* search over trails in cached OpenMapTiles z14 tiles. BRouter is only used online, when the person switches on "Online trail-finding", and is sent only the two points of a leg.
- **Map files.** `.mbtiles` opens only in the Android app (it needs SQLite). Vector map files must use the OpenMapTiles schema, because that is what the style draws.
- **Health Connect** gets the session, its route, its distance and its climb. Footprint asks only for write permissions.
- **Difficulty** is the US National Park Service rating from Shenandoah (√(2 × climb in feet × miles)), so anyone can check it: easy, moderate or hard (`domain/trail.ts`).

## Tests

```sh
npm run check       # dusk-dawn contrast, eslint + no literal colours + no restyled dusk-dawn classes, svelte-check, vitest
npm run test:e2e    # vite build --mode e2e, then Playwright (Pixel 7) with axe in both themes
npm run test:visual # screenshots of every screen and overlay in Dusk and Dawn, plus a tablet width
cd android && ./gradlew testDebugUnitTest lintDebug assembleRelease
```

- `tests/unit` covers geometry, smoothing, stats and splits, navigation, formats, units, the router, and the IndexedDB store (with fake-indexeddb).
- `tests/e2e` drives the test build with a simulated GPS, through the stand-in's tracking service, so it runs the same recording code as the phone. It records a run, imports the fixture GPX as a route and as an activity, deletes with undo, plans a freehand route, changes settings, and sizes an offline area. It also runs axe on every section in both themes. Map tiles are refused, as if there were no signal. `trail.spec.ts` checks that the live controls fit without scrolling, the one-tap pin and its Edit, the first run with and without location, the "no map saved here" notice, and placing a pin on the map.
- `record.spec.ts` and `safety.spec.ts` cover lists and a route's times, editing an activity (type, trim, split, join), photos on an activity with undo, and a trip plan through to the overdue warning (the share sheet is stubbed).
- `tests/visual` compares screenshots at a strict tolerance. Dates, clocks and toasts are masked or hidden. After a deliberate change, run `npm run test:visual:update` and look at every changed picture before committing.
- `android/app/src/test` runs on the JVM:
  - `GuideTest` repeats the cases of `navigation.test.ts`.
  - `TrackingLogicTest` covers the fix cadence, barometer fusion, the notification's odometer and saved state.
  - `MapPacksTest` covers map file detection.

The service, Health Connect, the file pickers and the trip reminder's alarm need a phone. They are not exercised by CI.

## Motion

Motion follows dusk-dawn's rules (style.md §11): springs from its tokens, each animation with a job, none on scroll, nothing anyone has to wait for, and nothing under reduced motion. Footprint's own pieces:

- `src/state/motion.svelte.ts`: `arrival(key)` is true for a moment the first time a list is shown in a run of the app (it adds `.dd-stagger`, and `LineShape`'s `trace`); `flourish` plays a dusk-dawn flourish when an element appears or its key changes; `playOn(id, name)` plays one by element id.
- `src/state/delight.ts`: confetti and the easter eggs. `celebrateFinish` cheers a first activity, a longest, a biggest climb or a new best 5 km or 10 km; `cheerOnce` cheers a moment (the end of a route) only once.
- `MapView`'s `drawIn` draws the track or route from its start the first time it appears (`partialLines` in `map/geojson.ts`), and new pins and photos arrive with `.is-dropping` and `.is-popping`.
- CSS keyframes sit beside what they move (`summary.css` for the profile and splits, `lists.css` for the record's bars, `live.css` for the km pop, `map.css` for pins), each inside `prefers-reduced-motion: no-preference`.

The screenshot tests run with reduced motion, so they show where every animation ends.

## Icons

`assets/icon-source.svg` is the master icon, built like its siblings' (style.md §14): the Dusk tile with its amber corners, and Footprint's mark, a loop trail walked in amber as far as the gold dot (you, now) and faint for the way still to go, around two steps. `npm run icons` renders the adaptive foreground and the themed monochrome icon from `#mark`, and copies the source to `public/favicon.svg`. Footprint needs Android 10, so every launcher takes the adaptive icon and there is no whole-tile PNG. The status-bar icon (`drawable/ic_stat_footprint.xml`) is the two steps alone, and the splash on Android 10 and 11 (`drawable/splash.xml`) shows the mark as Android 12's system splash does.
