# UI and front-end review, and the plan from here

**Status: all four phases are done** (December 2026). See [What was done](#what-was-done) at the end for the choices made and where the build differs from the plan.

This review is based on a walk through every screen and overlay of the production build, in Dusk and Dawn, at phone size (Pixel 7, 412 × 839) and at tablet width. Most screens were seen with real map tiles; the offline case was seen with tiles cut off. It also draws on a read of the components and styles. Each item below names the screen it was seen on.

## What works well (keep it)

- **One design language, both themes.** Fraunces headings, mono labels, hairline stat grids, choice cards and sheets are used consistently. Dawn is as finished as Dusk. Axe passes on every section in both themes.
- **A clear structure.** There are four sections (Map, Activities, Routes, Offline), and starting an activity is always the same yellow button. Each "Add…" button opens the same kind of two-choice modal (plan or import, download or file). These are easy to learn.
- **Empty states that teach.** Each section says what will appear there and offers the one action that fills it.
- **Previews before commitment.**
  - Import shows the line on a map, its length, pins and times before anything is kept.
  - Restore shows a preview first.
  - Downloading an area shows its frame, tile count and size first.
  - Deleting can be undone.
- **The planner.** The Trail/Freehand switch, Undo and Clear in the header, the hint "Tap the map where the route starts", and the live distance, climb and profile all work.
- **The engineering underneath.**
  - Domain logic (stats, splits, navigation, formats) is pure and unit-tested.
  - State lives in a handful of runes classes.
  - Map tiles go through one protocol that handles both the cache and map files.
  - The end-to-end tests drive a simulated GPS.

## What needs work

Items are ranked by how much they matter on a trail, then how much they make the app look unfinished.

### P0: on the trail, and trust in the numbers

1. **The live screen hides its controls.** At phone height the map and six stat tiles fill the screen, and Pause and Finish sit below the fold. You have to scroll to pause, often with a glove or a sweaty thumb (figure 1). Every stat also has the same weight, so the one you want takes reading.
2. **The offline map is just a blank box.** With no saved tiles you see an empty brown panel and a dot, with no explanation and no way forward (figure 2). For an offline-first app this is the most important failure state.
3. **First run opens over Africa.** The Map tab starts at zoom 2 over 0°, 20°, even with location allowed (figure 3). The centre crosshair is always shown, and it's unclear what it's for; it is the drop-pin target.
4. **The numbers disagree.**
   - The same GPX file shows **+584 m** as a route and **+510 m** as an activity, because the two use different climb counting.
   - With no heights, climb reads **"+0 −0"** instead of "–".
   - A 7-second activity reads **"0 min"** in the list but **0:07** on its summary.
   - The area size reads **"≈ 1011 KB"** instead of 1.0 MB.
5. **Toasts outstay their welcome.** "Your first run, kept…" follows you onto the import sheet and the route screen, and sits over the Keep and Follow buttons.

### P1: modern and professional

6. **The map style.**
   - In Dusk, landcover is a muddy olive and the hillshade falls in heavy dark bands. In Dawn it's washed out, and hillshade barely shows.
   - A route is drawn with a blurry pale glow in Dusk.
   - Lines have no start or finish markers and no direction arrows, so a loop's direction can't be read.
7. **The Map tab gives the map only about 70% of the screen.** The date, title and tabs take about 230 px of 839, and the map is an inset card. A map-first screen should give the map the height.
8. **Lists are text-only.**
   - Activities and routes have no shape to recognise them by.
   - Routes use a generic file icon.
   - Route details truncate ("GPX · Friday 18 December · +5…").
9. **The summary.**
   - "Kept on this phone." and "120 points." read like debug output.
   - In the splits table, the KM header is out of line with its column.
   - Pace and Time repeat each other for whole-km splits.
   - Climb mixes "+13 −127" in one cell.
   - The highlighted fastest split has no legend.
10. **The route screen.** "0 Turns alerted" is confusing: it counts the route's bends, and a smooth loop has none. It shows no estimated time or descent. The Run/Hike and Follow bar sits at the very bottom of the scroll rather than pinned.
11. **Dropping a pin is slow.** Six large cards with descriptions push Name and Note below the fold of the sheet (figure 4). On a trail, a pin should take one tap.
12. **The More menus.** There's a large empty gap above "SEND". The three export tiles are small and left-aligned. The same block is built twice, on the activity and route screens.
13. **Small layout and copy slips.**
    - "KEEP IT AS" sits tight under the name field.
    - Stat labels mix "DISTANCE, KM" and "PACE /KM".
    - "Alert past" is unclear in Settings.
    - The Offline tab says "0 B in downloads".
14. **Wide screens.** At tablet width the summary stretches into one long column. Two columns (map beside the stats) would use the space.

### P2: well-built

15. **The app overrides dusk-dawn's own classes.** `base.css` restyles `.btn`, `.btn-row`, `.field`, `.panel`, `.screen-header`, `.stat-tile`, `.t-section-label`, `.choice-grid`, `.menu-row` and `.glow-layer` globally, mostly for spacing. This breaks the package rule that an app never defines a class the package defines, and it will drift as dusk-dawn changes.
16. **Repeated screen scaffolding.**
    - The live, activity and route screens each build their own header, More sheet, map card and stat grid.
    - The export tiles are written twice.
    - `MapView` is the only shared map component.
17. **Display formatting is spread out.** Signed climb, durations, bytes and unit labels are formatted in several places, which is how the disagreements in item 4 happen.
18. **No visual regression tests.** Habitual has `test:visual`. Footprint has none, so a style change can break a screen unnoticed.
19. **Several maps at once.** Each `MapView` opens its own WebGL context. The import sheet, summary and route screen are fine one at a time, but list thumbnails must not become maps.

## The plan

The plan has four phases, each small enough to review on its own. Phase 1 comes first so the later screen work is built on shared pieces and has screenshots to compare against.

### Phase 1: foundations

- **Shared components:**
  - `ScreenHeader` (back, title, status line, actions).
  - `StatGrid` and `StatTile`, with hero, primary and secondary sizes.
  - `ExportActions`: the full-width row of Share GPX, Save GPX and GeoJSON.
  - `ActionBar`: a sticky bottom bar that respects safe-area insets.
- **One place for display formatting** in `units.ts`, with tests:
  - `signedClimb` gives "–" when there are no heights.
  - `duration` gives 0:07, never "0 min".
  - `bytes` gives 1.0 MB from 1000 KB up.
  - One label style: "Distance · km".
- **One climb rule** for routes and activities, in `domain/stats.ts`, so the same file always gives the same number.
- **Remove the package-class overrides** from `base.css`. Replace them with app-scoped layout classes (`.stack`, `.form-stack`, `.section`). Where the package itself should change, raise it on dusk-dawn rather than patch it here.
- **Visual baseline:** a Playwright screenshot suite (`npm run test:visual`) covering every screen and overlay in both themes, recorded before the redesign.

*Done when:* `npm run check` and the e2e and visual suites pass, no app CSS selector starts with a dusk-dawn class, and the four number disagreements in item 4 are covered by unit tests.

### Phase 2: on the trail (items 1–5 and 11)

- **The live screen, rebuilt around one hand:**
  - The map takes the flexible height.
  - Three primary figures stay visible: distance, moving time, and pace for a run or climb for a hike. The rest are in a "More stats" strip below.
  - A sticky `ActionBar` holds Pin, Pause and Resume, and Finish (Finish appears once paused).
  - The status line shows a live recording dot and GPS accuracy ("±5 m").
- **An honest offline map.** Where no tiles are saved, the map says so: "No map saved here." While online it offers "Download this area", and offline it suggests downloading next time there is signal. The position and track still draw over a plain background.
- **A first run that finds you.** With location already allowed, the map centres on you once. Otherwise it shows a small card, "Show where I am", instead of a world view. The crosshair appears only while dropping a pin.
- **Toasts:** a toast ends when its screen closes, and lifts above any sticky `ActionBar`. Celebrations show once, on the summary only.
- **Pins in one tap:** a compact icon grid (3 × 2, icon and word) with the name and note visible straight away. Tapping Pin on the live screen drops a "Note" pin at once, with an Undo/Edit toast; the full sheet is one tap further.

*Done when:* at 412 × 839 every live control is visible without scrolling in both run and hike layouts, the offline-map and first-run states have e2e tests, and dropping a pin takes one tap.

### Phase 3: the map's look (items 6–7)

- **Re-tune the style per theme.**
  - Lighter, cooler landcover in Dusk.
  - Hillshade at a softer strength and a warmer tone.
  - More contrast for water and trails in Dawn.
  - Check every layer for contrast in both themes, and capture before and after screenshots of five fixed places.
- **Lines that say where they go.**
  - Clean route lines (a solid line with a thin casing, no blurred glow).
  - Start and finish markers.
  - Direction chevrons along the line at zoom 13 and above.
  - Pins in the dusk-dawn icon style.
- **A map-first Map tab.** On the Map tab the header collapses to a slim title row with the settings icon. The map runs to the bottom edge, with the FAB and map controls placed on it.

*Done when:* the visual suite is re-recorded with the new style and reviewed side by side, and a loop's direction can be read on every map.

### Phase 4: screens and polish (items 8–10 and 12–14)

- **Lists with shapes:** each activity and route shows a small SVG thumbnail of its simplified line (not a map), two detail lines that don't truncate, and a kind icon (run, hike, planned, GPX).
- **The summary:**
  - Remove the debug lines.
  - Show splits as rows with a pace bar. Hikes show time and climb; runs show pace and climb; a "fastest" marker gets a legend.
  - Draw start and finish on the map.
  - At 840 px and wider, use two columns.
- **The route screen:** show distance, climb and descent, and an estimated time (Naismith's rule for a hike, recent average pace for a run). List the number of bends in the description rather than as a stat. Pin Run/Hike and Follow in the `ActionBar`.
- **More menus:** use `ExportActions`, with no stray gap and actions at full width.
- **Copy pass:** use one label style. In Settings, "Alert past" becomes "Off-route distance". The Offline tab says "Nothing downloaded yet" instead of "0 B in downloads". Every hint should be a single short sentence.

*Done when:* the visual suite passes on the reviewed screenshots, axe passes in both themes, and the full e2e suite passes.

## What was done

All four phases are in, using the recommended choices:

- **The Map tab header** is a slim row (a small wordmark and Settings) on the Map tab only. The other tabs keep the full editorial header. This departs from dusk-dawn's `style.md` §8.8 on purpose: the map gets about four-fifths of the screen.
- **List thumbnails** are line shapes. An activity's shape is worked out once and stored on the session (`Session.shape`); older activities are filled in a few at a time.
- **Pins take one tap.** The pin is dropped at once, and the toast offers **Edit**, which opens the sheet to name it and pick a kind. Delete stays in the sheet.

Where the build differs from the plan, or goes further:

- **Units sit beside the figure** ("6.85 km"), not in the label ("Distance · km"). The labels were being cut off on phones, and the figure reads better this way. The `statLabel` helper is gone.
- **Climb settles at the finish.** Smoothing lagged behind the last few heights, so part of a climb into the finish went uncounted (the test loop read +510 m with −581 m of descent). The counter now catches up at each pause and at the end, so climb less descent always equals finish height less start height. Routes and activities from one file still agree (+565 m on the test loop).
- **Route times** say how they were worked out: by Naismith's rule for a hike, or at the runner's recent pace, or at an easy 6:00 per km until there are a few runs.
- **The route screen** puts the bend count in the sentence about alerts, not in a figure.
- **Checks added:** `scripts/check-classes.mjs` (part of `npm run lint`) fails if an app rule restyles a dusk-dawn class. `tests/e2e/trail.spec.ts` covers the trail items. The visual suite also has a tablet-width pass for the two-column summary and route screens.
