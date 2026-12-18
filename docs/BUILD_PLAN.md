# Footprint — Android App Build Plan

**Footprint** is a client-only, offline-first native Android application for runners and hikers. It combines high-accuracy GPS tracking, offline topographic vector maps, route planning, and battery-conscious navigation with zero server dependency and full local data ownership.

---

## 1. Core Design Principles

* **Client-Only & Offline-First:** Every core feature—tracking, map rendering, elevation profiling, off-route alerts, and route summaries—must work reliably without an internet connection.
* **Privacy by Default:** All tracks, waypoints, and stats live strictly on-device in SQLite. No accounts, no forced cloud sync, no telemetry.
* **Activity-Adaptive UX:** Fast, high-contrast glanceability for running; detailed topo, waypoints, and battery conservation for long hikes.
* **Zero-Friction Start:** One-tap Quick Start to begin recording immediately.

---

## 2. Tech Stack & Dependencies

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Language** | Kotlin | Native Android development |
| **UI Framework** | Jetpack Compose + Material 3 | Declarative UI, custom HUDs, OLED dark mode |
| **Architecture** | MVVM + Clean Architecture + Coroutines/Flow | Reactive state management for live GPS streams |
| **DI** | Hilt (or Koin) | Dependency injection for services and repositories |
| **Mapping** | MapLibre GL Native (Android) | Open-source vector topo maps, 3D terrain, offline tile packs |
| **Location & Sensors** | FusedLocationProvider + `SensorManager` | Background GPS tracking + barometric altimeter fusion |
| **Local Storage** | Room (SQLite) + DataStore | Tracks, trackpoints, waypoints, preferences |
| **Offline Routing** | BRouter (local engine) + Freehand Polyline | Offline snap-to-trail route planning |
| **Health Integration** | Health Connect Jetpack SDK | Exporting workouts and routes to Android Health Connect |
| **File I/O** | Android Storage Access Framework (SAF) | Importing/exporting `.gpx`, `.kml`, `.geojson`, `.pmtiles`, `.mbtiles` |

---

## 3. Project Structure

```text
com.footprint.app/
├── data/
│   ├── local/
│   │   ├── db/             # Room Database, DAOs, Entities
│   │   ├── datastore/      # User settings (units, battery mode, last profile)
│   │   └── files/          # GPX, KML, GeoJSON parsers & serializers
│   ├── maps/               # MapLibre style configs, offline tile manager
│   └── health/             # Health Connect repository
├── domain/
│   ├── model/              # Core domain models (Activity, Route, Waypoint, Stats)
│   ├── navigation/         # Off-route math, turn-angle detection, grade/pace calcs
│   └── usecase/            # StartTracking, ExportGpx, PlanRoute, etc.
├── service/
│   ├── TrackingService.kt  # Foreground Service for background GPS & barometer
│   └── BatteryManager.kt   # Adaptive polling & stationary detection
└── ui/
    ├── map/                # Main map screen, Quick Start FAB, Live HUD
    ├── planner/            # In-app route builder
    ├── summary/            # Post-activity summary & splits
    ├── history/            # Saved activities & imported routes list
    ├── offline/            # Offline map region downloader & file importer
    └── components/         # Elevation chart, stat tiles, waypoint dialogs
```

---

## 4. Local Data Model (Room Schema)

### `ActivitySession`
Stores high-level metadata for a completed or active run/hike.
* `id`: `Long` (Primary Key)
* `name`: `String`
* `activityType`: `Enum` (`RUN`, `HIKE`)
* `startTime`: `Long` (Epoch ms)
* `endTime`: `Long?`
* `totalDistanceMeters`: `Double`
* `movingTimeMs`: `Long`
* `elevationGainMeters`: `Double`
* `elevationLossMeters`: `Double`
* `syncedToHealthConnect`: `Boolean`

### `TrackPoint`
Stores individual GPS/sensor samples linked to an `ActivitySession`.
* `id`: `Long` (Primary Key)
* `sessionId`: `Long` (Foreign Key -> `ActivitySession.id`, Indexed)
* `timestamp`: `Long`
* `latitude`: `Double`
* `longitude`: `Double`
* `altitudeMeters`: `Double` (Barometer-fused when available)
* `accuracyMeters`: `Float`
* `speedMps`: `Float`

### `Waypoint`
Stores custom pins and trail notes (can be linked to a session, a planned route, or standalone).
* `id`: `Long` (Primary Key)
* `sessionId`: `Long?`
* `routeId`: `Long?`
* `name`: `String`
* `note`: `String`
* `category`: `Enum` (`WATER`, `CAMP`, `HAZARD`, `VIEWPOINT`, `TRAILHEAD`, `GENERAL`)
* `latitude`: `Double`
* `longitude`: `Double`
* `elevationMeters`: `Double?`
* `createdAt`: `Long`

### `PlannedRoute`
Stores imported GPX/KML routes or routes built in the in-app planner.
* `id`: `Long` (Primary Key)
* `name`: `String`
* `source`: `Enum` (`IMPORTED_GPX`, `IMPORTED_KML`, `IN_APP_PLANNED`)
* `distanceMeters`: `Double`
* `elevationGainMeters`: `Double`
* `geometryJson`: `String` (Serialized GeoJSON LineString with elevation)
* `createdAt`: `Long`

---

## 5. Core Feature Specifications

### 5.1 Quick-Start & Live Tracking HUD
* **Quick Start:** Floating Action Button (FAB) on the main map screen starts recording immediately using the last-selected profile (`RUN` or `HIKE`).
* **Live Stats Dashboard:** Displays Distance, Elapsed Time, Moving Time, Current/Average Pace, Current Elevation, Elevation Gain/Loss, and Live Grade (%).
* **Live Elevation Profile:** Interactive bottom-sheet chart displaying the elevation curve of the current track or loaded route, with a live position indicator.

### 5.2 Battery Saver Mode
* **Adaptive GPS Polling:** Switches from `1 Hz` (every 1s) to `0.1–0.2 Hz` (every 5–10s) when moving at hiking speeds.
* **Stationary Detection:** Uses the device accelerometer/step detector to pause high-accuracy GPS polling when the user stops for >30 seconds.
* **Barometer Fusion:** Uses `Sensor.TYPE_PRESSURE` to calculate smooth elevation gain/loss without relying on noisy GPS altitude.
* **OLED & Render Throttling:** Pure black (`#000000`) dark theme, reduced map FPS, and paused map rendering when the screen is locked.

### 5.3 Hybrid Offline Map Strategy
1. **Passive Auto-Cache:** Automatically caches vector tiles as the user pans/zooms while online.
2. **Region Downloader:** User draws a bounding box or selects an imported route corridor to download vector topo tiles + contour data over Wi-Fi.
3. **Local File Side-Loading:** Supports loading `.pmtiles` or `.mbtiles` directly from device storage via SAF.

### 5.4 Navigation, GPX/KML Import & Alerts
* **Import:** Parse `.gpx` and `.kml` files into `PlannedRoute` and `Waypoint` entities.
* **Off-Route Alerts:** Continuously computes perpendicular distance from current GPS coordinates to the nearest segment of the active route polyline. Triggers vibration/audio alert if distance exceeds a configurable threshold (default: `40m`).
* **Offline Turn Alerts:** Scans the loaded route polyline ahead of the user's current position for bearing changes exceeding $45^\circ$. Triggers an alert ~30m prior to the turn without needing a routing server.

### 5.5 In-App Route Planner
* Tap-to-place control points on the map.
* Toggle between **Snap-to-Trail** (via local BRouter data or online OSM routing when connected) and **Freehand / Off-Trail** straight segments.
* Real-time calculation of total route distance and estimated elevation gain as points are added.

### 5.6 Route Summary, Export & Health Connect
* **Summary Screen:** Auto-opens upon stopping a session. Shows a static route map, core stats, elevation chart, mile/km splits, and dropped waypoints.
* **Manual Export:** One-tap export of any session or route to `.gpx` (including `<wpt>` tags for waypoints) or `.geojson` via Android Share Sheet or local save.
* **Health Connect Sync:** Writes `ExerciseSessionRecord`, `ExerciseRoute`, `DistanceRecord`, and `ElevationGainedRecord` directly to Health Connect.

---

## 6. Phased Development Roadmap

### Phase 1: Core Tracker & UI Foundation
* [ ] Initialize Android project (Kotlin, Jetpack Compose, Material 3, Hilt, Room).
* [ ] Integrate MapLibre GL Native with an OpenStreetMap/topo vector style.
* [ ] Build `TrackingService` (Foreground Service) with `FusedLocationProvider` and notification controls.
* [ ] Implement Room database (`ActivitySession`, `TrackPoint`) and live stats calculator.
* [ ] Build Main Map screen with **Quick-Start FAB** and **Live Stats HUD**.
* [ ] Build **Post-Activity Summary** screen with splits and elevation chart.

### Phase 2: Offline Maps & Navigation
* [ ] Implement Hybrid Offline Maps (auto-cache, bounding-box downloader, `.pmtiles`/`.mbtiles` loader).
* [ ] Build GPX & KML parsers and route rendering overlay.
* [ ] Build **Live Elevation Profile** & live grade (%) calculator.
* [ ] Implement **Off-Route** and **Offline Turn Alert** engine (vibration + audio cues).
* [ ] Build **Custom Waypoints & Trail Notes** UI and persistence.

### Phase 3: Route Planning, Battery Mode & Integrations
* [ ] Implement **Battery Saver Mode** (adaptive GPS polling, stationary detection, barometer fusion, OLED theme).
* [ ] Build **In-App Route Planner** (freehand + snap-to-trail).
* [ ] Implement **GPX & GeoJSON Export** via Storage Access Framework.
* [ ] Integrate **Health Connect SDK** for local workout & route syncing.

### Phase 4: Field Testing & Polish
* [ ] Conduct real-world 1-hour run and 4+ hour hike tests in Airplane Mode.
* [ ] Tune GPS smoothing filters (Kalman/moving average) to eliminate elevation and distance jitter.
* [ ] Profile battery drain per hour in Standard vs. Battery Saver mode.
* [ ] Verify background service resilience across Android Doze mode and OEM battery optimizers.

---

## 7. Verification Checklist (Pre-v1.0)

* [ ] App launches and records a complete activity in Airplane Mode with zero crashes.
* [ ] Foreground service survives 6+ hours with the screen off.
* [ ] Exported `.gpx` files open cleanly in external tools (Strava, Gaia, QGIS, CalTopo).
* [ ] Off-route alert triggers reliably within 10 seconds of leaving a loaded trail.
* [ ] Health Connect displays the synced workout with accurate distance, time, and GPS map.