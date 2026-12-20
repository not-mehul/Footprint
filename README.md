<p align="center"><img src="assets/icon-source.svg" width="96" height="96" alt=""></p>

<h1 align="center">Footprint</h1>

<p align="center"><em>A private companion for runs and hikes.</em></p>

<p align="center">
  Android 10+&nbsp;·&nbsp;MIT&nbsp;·&nbsp;Created by <strong>Mehul Sen</strong>
</p>

---

Footprint records where you went, keeps it on your phone and works with no signal. It has no account, no cloud and no tracking. Start a run or a hike with one tap. Follow the live figures with the screen on or off, and follow a route without looking at the phone. Afterwards you get a summary with a map, splits and the climb.

## Install

Footprint is an Android app for Android 10 or later. It isn't on the Play Store: download the APK from the latest [GitHub release](https://github.com/not-mehul/Footprint/releases) and open it on the phone, allowing the install when Android asks. Later versions install over it and keep your data.

It asks for three things, each when it first needs it:

- **Location, while using the app,** to record and to show where you are. Recording carries on with the screen off through a foreground service, so it never asks for background location.
- **Notifications,** for the recording's Pause and Finish controls, route alerts and trip reminders.
- **Health Connect,** only if you choose to send an activity there. It asks to write, never to read.

## Finding your way around

| Tab | What's there |
|---|---|
| **Map** | The topo map, where you are, and Quick Start. Find a trail or a place, and change the map's layers |
| **Activities** | Everything you've recorded, by month, with weekly totals and your record |
| **Routes** | Routes you've planned, imported or saved from Waymarked Trails, with your lists. The planner starts here |
| **Offline** | Map areas downloaded for no signal, map files, and how much the phone keeps |

The gear at the top of every tab opens Settings: units, alerts, the map's look, Health Connect, backup and the easter eggs you've found.

## Features

### Record

- **Quick Start.** One tap on the button records your last kind of activity, a run or a hike. Hold it to choose, or to follow a route.
- **Live figures** for each kind: distance, time, moving time, current and average pace (speed for a hike), height, climb and descent, and grade. A live elevation profile grows as you go.
- **With the screen off.** Recording runs in an Android foreground service with a notification that has Pause and Finish. Each point is stored as it arrives, so a crash or a flat battery loses nothing already recorded.
- **Barometer heights** where the phone has a barometer, levelled against GPS. The climb counts the stairs, not GPS noise.
- **Pins along the way:** water, camp, hazard, viewpoint, trailhead, or just a note.
- **Battery left.** After ten minutes the live screen says how long the battery should last at the rate it's going, with a warning if that's before you'd finish the route.
- **Battery Saver.** The GPS asks every 5 seconds instead of every second, and less often while you stand still. The app keeps to the Dusk theme and draws the map at a lower resolution without hillshade or 3D terrain. While you stand still for more than 30 seconds, it asks less often in either mode.

### Follow a route

- **Import GPX, KML or GeoJSON** from a file, or open one with Footprint from another app. Waypoints come along too. A file with times can be kept as an activity instead.
- **Either way round.** Footprint works out which way you're walking, so a loop walked backwards gets the right turns and counts down to its real end. **Reverse direction** turns a route round for good.
- **Junction alerts** where the route turns or forks, read from the trail network in the map: "Turn left", "Keep right". Going straight on past a side path says nothing, and GPS wander on a recorded track raises no false alarms. Off the trail network, the line's own bends are called.
- **Off-route alerts** when you are more than 40 m from the line (you can change the distance). They wait until you've reached the route; until then an arrow points to its start.
- **Spoken, buzzed or both.** Each kind of alert has its own vibration and tone, and the words are spoken too if you like ("Turn left in 30 metres"), with the screen off. Runners can have each km or mile read out.
- **The route ahead:** its profile with the part walked, distance and climb to go, your finish time at your pace so far, and the sunset, with a warning if you'll finish after dark.
- **Heading:** a cone on your position shows which way you face, and the map can turn with you.

### Know the trail

- **What a route is like:** loop, out and back or one way; Easy, Moderate or Hard by the US National Park Service's Shenandoah rule, with the working shown; its highest point and steepest climb; and what it goes along (path, track, quiet road, road), read from the map on the phone.
- **Run a finger along the profile** to see that spot on the map, with its distance and height, on a route, an activity or a plan.
- **Places on the map:** car parks, toilets, drinking water, shelters and huts, campsites, signposts and viewpoints, and park names. Tap one to see what it is and how far, and pin it.
- **Your routes on the Map tab,** faintly, a tap to open; and if you like, a heatmap of everywhere you've recorded.
- **Satellite or topo.** Satellite imagery (Sentinel-2, about 10 m a pixel) can sit under the trails and labels, and downloads include it when it's on.
- **Your position for a rescue team:** latitude and longitude, degrees-minutes-seconds, UTM and the British National Grid reference, worked out on the phone. Copy it, share it, or send it as a text, which needs no data.

### Find a trail

- **Search places on the phone,** with no signal: mountains, parks, lakes, islands, regions and towns from GeoNames. With online search switched on, Photon searches OpenStreetMap too.
- **Trails here.** The waymarked hiking routes in view, from Waymarked Trails, which maps OpenStreetMap's signed routes. Open one to see its line, profile, difficulty and forecast, then save it to your routes to follow and download.
- **The forecast** on any route, if you switch it on: three days at the start and on the top, from Open-Meteo, with warnings for gales, storms and freezing days. The last one is kept for when there's no signal.

### Plan

- **A route planner.** Tap the map to add points. Each leg either follows the trails or runs straight. Distance, climb, the time it should take and its difficulty update as you go.
- **Edit anywhere.** Drag a point to move it, tap the line to add one there, tap a point to remove it or change how its leg is drawn. Undo takes back each change.
- **Shape tools:** close the loop, go out and back, or turn the route round.
- **Pins while planning.** Mark water, a camp or a hazard; they're kept with the route.
- **Any route can be edited.** An imported or kept route opens as points to move, with its legs following the trails where it already did.
- **Trails found on the phone** from the map tiles it has cached, along a corridor for long legs. Online trail-finding through BRouter is a setting, off unless you switch it on.

### Maps that work offline

- **Map areas downloaded for offline use.** Frame an area, or take a route's corridor, and download it with its trails, contours and hillshade. A download can pause and resume.
- **Map files**: `.pmtiles` and `.mbtiles`, picked from the phone's storage.
- **Auto-cache** keeps what you browse for a while, so the map you just looked at is still there on the trail.

### Afterwards

- **A summary** with the map, stats, the elevation chart, splits by km or mile, and your pins.
- **Export** as GPX (with waypoints) or GeoJSON, to share or to save in a folder.
- **Health Connect** gets the session with its route, distance and climb if you ask, or after every activity if you turn that on. Footprint only writes; it reads nothing back.
- **History** grouped by month, with weekly totals, a filter for runs or hikes, and search.
- **Your record:** totals for each year and for all time, a month-by-month chart, and your longest, biggest climb and fastest 5 km and 10 km runs.
- **Fix an activity:** change it from a run to a hike, trim the walk to the car off either end, split it in two, or join two into one. Undo takes any of these back.
- **Photos** on an activity or a pin, placed on the map by where the photo says it was taken, or where you were on the track at the time.
- **Lists:** Want to go, Favourites and your own lists, to filter the Routes tab. Each route shows the times you've done it, your best and your latest, and offers activities that went the same way to count.

### Keep it safe

- **Tell someone you're going.** Before you set out, share the route, a map of it, when you're starting and when you'll be back, through any app on the phone. An optional reminder at that time asks whether you're back, with your position ready to send. No server is involved: the reminder is the phone's own.
- **Backup to a folder** that Syncthing, Drive or Nextcloud keeps in sync, plus a dated copy to save anywhere. Restoring shows a preview first.

### Little moments

- **Things move when something happens.** A route traces itself on the map when you open it, the finish riding the tip of the line. Lists settle in, thumbnails draw their lines, charts draw from start to finish, and pins drop onto the map.
- **On the trail,** each km or mile pops up out of the distance, an off-route alert gives a shake, and reaching the end of a route throws confetti.
- **Worth marking:** your first activity, a longest or biggest climb, a new best 5 km or 10 km, your first map for no signal, and getting back from a trip you told someone about. The heart beats when you favourite a route.
- **Easter eggs,** four of them, and a pair of footprints to play with if you leave the app alone.
- With reduced motion turned on in Android's settings, none of this moves; the words that go with it still show.

## Private by design

Footprint has no account, no analytics and no crash reporting, and it never sends your location anywhere. It goes online for only these things:

- **Map tiles** from OpenFreeMap and terrain tiles from the public Terrain Tiles bucket, and satellite tiles from EOX if you choose satellite. These are fetched for the area on screen, like any map.
- **BRouter**, only if you switch on online trail-finding. It is sent the two points of the leg you are planning.
- **Photon and Waymarked Trails**, only if you switch on online search. Photon is sent the words you type; Waymarked Trails the map area on screen, or the number of a trail you open.
- **Open-Meteo**, only if you switch on the forecast. It is sent a route's start and highest point, rounded to about a kilometre.

Photos stay on the phone. They're made smaller and saved again when added, which drops the camera's metadata; only the time and place are kept, and they go into backups with everything else.

Android's Auto Backup is turned off, so tracks are not copied to Google. They leave the phone only as a backup, an export or a Health Connect entry that you chose.

## The Dusk & Dawn apps

Footprint is one of the apps by Mehul Sen that share one design system, [Editorial Dusk & Dawn](https://github.com/not-mehul/dusk-dawn), and a common link scheme: `footprint://open` brings it to the front.

| App | What it is for |
|---|---|
| [Waymark](https://github.com/not-mehul/Waymark) | Your whole trip, offline: flights, stays, plans and costs on one timeline |
| [BookShelf](https://github.com/not-mehul/BookShelf) | Books, films, shows and the lines worth keeping |
| [Ledger](https://github.com/not-mehul/Ledger) | A record of cities, scored on what matters to you |
| [Rosetta](https://github.com/not-mehul/Rosetta) | A quiet library and reader for books, papers and notes |
| [Mise](https://github.com/not-mehul/Mise) | Recipes from anywhere, cooked one step at a time |
| [Habitual](https://github.com/not-mehul/Habitual) | The upkeep of a life, kept as a long game |
| [Footprint](https://github.com/not-mehul/Footprint) | A private companion for runs and hikes |

## Build from source

Svelte 5 and TypeScript, built by Vite, in a Capacitor 8 app for Android, with a Kotlin plugin for recording, alerts and Health Connect. You need Node 22.12 or later, JDK 21 and the Android SDK (or Android Studio).

```sh
npm install
npm run android:run  # build, sync and run on a phone or emulator
npm run android      # build, sync and open Android Studio
npm run android:apk  # build, sync and make a debug APK
npm run dev          # the page alone in a desktop browser, with a stand-in for the phone (development only)
npm run check        # tokens, lint, types and unit tests
npm run test:e2e     # a test build in Chromium at phone size, with the stand-in, axe included
npm run test:visual  # screenshots of every screen in both themes
npm run icons        # the launcher icons, from assets/icon-source.svg
cd android && ./gradlew testDebugUnitTest lintDebug   # the Kotlin side
```

The stand-in for the phone is only in development and test builds; a release build talks to the Android plugin alone.

| Document | What it covers |
|---|---|
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | The code's layout, how recording works, design choices, motion, the tests and the icon |
| [android/README.md](android/README.md) | The Android project: the plugin, the service, building from Android Studio |
| [RELEASING.md](RELEASING.md) | Signing and publishing a release |

## Credits

Footprint is designed and built by **Mehul Sen** ([@not-mehul](https://github.com/not-mehul)).

- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL), served by [OpenFreeMap](https://openfreemap.org) in the [OpenMapTiles](https://openmaptiles.org) schema.
- Satellite imagery: [Sentinel-2 cloudless 2024](https://s2maps.eu) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024), CC BY-NC-SA 4.0.
- Terrain: Mapzen's Terrain Tiles, from the [AWS Open Data](https://registry.opendata.aws/terrain-tiles/) bucket.
- Maps drawn with [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause); contours with maplibre-contour; offline map files with [PMTiles](https://protomaps.com/docs/pmtiles).
- Online trail-finding, when switched on: [BRouter](https://brouter.de).
- Waymarked trails: [Waymarked Trails](https://hiking.waymarkedtrails.org), data © OpenStreetMap contributors. Place search online: [Photon](https://photon.komoot.io) by komoot. Places on the phone: [GeoNames](https://www.geonames.org), CC BY 4.0, through dusk-dawn.
- Weather: [Open-Meteo](https://open-meteo.com), CC BY 4.0.
- Icons: [Lucide](https://lucide.dev), ISC.
- Fonts and design: Fraunces (SIL Open Font License) through [dusk-dawn](https://github.com/not-mehul/dusk-dawn).

## Licence

[MIT](LICENSE) © 2026 Mehul Sen.
