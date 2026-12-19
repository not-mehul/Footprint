# Features: what works, what doesn't, and the road to an AllTrails-class app

**Status:** Phases A to E are done. Choices made: phases in order A to E, Waymarked Trails for discovery, a simple published difficulty rule, and satellite imagery as an option with its attribution.

The goal is AllTrails-like functionality without the social and crowdsourced parts. That means:

- finding a trail, and judging whether it suits you;
- getting there and following it with confidence, offline;
- planning your own routes;
- keeping a private record of what you did.

No reviews, ratings, other people's photos, trail-condition reports, followers or leaderboards.

This analysis is based on a read of every feature's code (web and Android) and the production build's screens. Two claims were tested directly against the navigation code; the results are quoted where they come up.

## AllTrails, minus the social parts, against Footprint today

| What AllTrails does | Footprint today | Gap |
|---|---|---|
| **Find trails** near you or a place, filtered by length, climb, type and difficulty | None. Routes only come from a file, the planner or your own activities | **Large**: the biggest missing piece |
| **Search for a place** | None. You can only pan the map | Large |
| **Trail page**: length, climb, loop or out-and-back, difficulty, estimated time, profile, map | Length, climb, descent, estimated time, profile, map | Medium: no route type, difficulty, steepest part or surface |
| **Weather and daylight** at the trail | None | Medium |
| **Offline maps** | Area and route-corridor downloads, auto-cache, PMTiles and MBTiles files | Small: this is a strength |
| **Map layers**: topo, satellite, 3D, POIs | Topo with contours, hillshade and 3D terrain | Medium: no POIs (parking, water, toilets, shelters), no satellite imagery |
| **Navigate**: wrong-turn alerts, progress, remaining distance and time, voice | Off-route and bend alerts with tones and vibration, even with the screen off; distance to go | Medium: two bugs (below), no time to finish, no speech, no way to the start |
| **Custom routes**: snap to trails, drag to edit, loop or out-and-back, reverse | Tap to add points, trail or freehand legs, undo | Medium: you can only add points at the end |
| **Record** with stats, profile, photos | Strong recording; pins with notes | Small: no photos |
| **Lists**: favourites, "want to go" | A flat list of routes with search | Medium |
| **Your stats**: totals, completed trails | This week's totals; history by month | Medium: no year or all-time totals, records, or "done this route" |
| **Safety** (Lifeline) | None | Partly out of scope: live sharing needs a server, but a trip plan and coordinates don't |
| **Export / print** | GPX and GeoJSON; Health Connect | Small |

## What works well (keep it)

1. **Recording is solid.**
   - It runs in a foreground service, and every point is stored as it arrives.
   - A recording survives a crash or a closed app (`recorder.restore()`).
   - Barometer heights are levelled against GPS, and the climb rule is shared by routes and activities.
   - Battery Saver slows down sensibly and stops the GPS when you stand still.
2. **Guidance works with the screen off.** The same alert rules run in the Android service (`Guide.kt`) and in the page (`navigation.ts`), and the same test cases cover both. Each kind of alert has its own vibration and tone.
3. **Offline maps are better than most apps'.**
   - Every tile goes through one cache, so browsing, downloads and side-loaded files all draw offline.
   - Route corridors download only along the line.
   - Downloads pause and resume.
4. **Snap-to-trail works offline.** An A* search runs over the paths in the map tiles already on the phone, with BRouter as an opt-in fallback. Few apps plan offline at all.
5. **Imports are broad:**
   - GPX tracks and routes;
   - KML LineString and gx:Track;
   - GeoJSON;
   - waypoints, sorted into categories;
   - files with times kept as activities.
6. **Privacy is real.** There is no account, the network is touched in only two named places, and Android's cloud backup is off. Backups go to a folder you choose and show a preview before restoring.
7. **Health Connect** writes the session, route, distance and climb.

## What doesn't work, or not well enough

### Bugs found

1. **Walking a route the other way breaks guidance.** This was tested on an L-shaped route walked backwards:
   - "You've arrived" fired at the very first fix.
   - The bend was announced as "Turn left" when it is a right turn for that walker.
   - "To go" climbed to 1205 m instead of falling.

   Loops are walked either way all the time, so this will happen on real hikes. The Android copy has the same rules, so it has the same bug.
2. **A recorded track kept as a route gives false turn alerts.** Turns are found from the line's shape alone, every 10 m, comparing the 20 m before with the 20 m after. On a straight 3 km track with realistic GPS wander:

   | GPS wander | 3 m (open sky) | 5 m (light trees) | 8 m (forest) |
   |---|---|---|---|
   | False "bear left/right" alerts | 0 | 1–35 | 40–140 |

   "Keep as a route" and imported recorded GPX files are exactly these lines.

### Weak spots

3. **Turns aren't junctions.** A fork where the trail stays straight but you must take the other branch gets no alert; off-route catches it only after about 40 m. A switchback with no junction gets an alert you don't need. AllTrails' "wrong turn" means the junctions.
4. **No way to the start.** Following a route from the car park says "Off the route" at once, with no direction or distance to where the route begins.
5. **The live profile looks back, not ahead.** While following, the chart shows the climb so far, not the route's profile with your position on it. There is no climb to go, no estimated finish time, and nothing about daylight.
6. **Alerts are tones only.** There is no speech: "Turn left in 30 metres" can't be told apart from "Bear left", and runners get no split announcements.
7. **The planner only adds to the end.**
   - You can't drag, insert or delete a point in the middle, close a loop, go out and back, or reverse.
   - Editing an imported route turns it into two freehand legs, so it can only be extended.
   - A trail leg is capped at about 12 km across.
8. **Saved routes aren't on the map.** The Map tab shows pins and the active recording only. Finding "that route near here" means going through the list.
9. **The map hides what the tiles already hold.** OpenMapTiles' `poi` layer has parking, toilets, drinking water, shelters, campsites and viewpoints, and the `park` layer has names. None of it is drawn.
10. **No heading.** The position dot doesn't show which way you face, which is the first thing you want at a junction.
11. **Records are thin.**
    - Totals cover this week only.
    - A route doesn't show the times you followed it, although `Session.routeId` already links them.
    - There are no personal bests or year totals.
    - An activity's type can't be changed afterwards, and its start and end can't be trimmed.

## The plan

Five phases, in the order I'd do them. Phase A fixes trust in what exists, and Phase C is the big new capability. Each phase ends with `npm run check`, the e2e and visual suites, and unit tests (Kotlin as well, where the rules are shared).

### Phase A: navigation you can trust

1. **Direction:**
   - `RouteGuide` works out which way you are travelling from progress along the line over the last few fixes, and turns, "to go" and arrival follow it.
   - A **Reverse** action on the route screen flips the route, its turns and its profile.
   - The rules change in `navigation.ts` and `Guide.kt` together, with the backwards walk as a shared test case.
2. **Turns that mean something:**
   - Turns are found on a line simplified to about 8 m, and a bend must hold over 40 m.
   - Where the map tiles are on the phone, the route is matched to the trail network and alerts are given **at junctions** where it leaves the way it was on, with a straight-on cue at a fork.
   - A pure bend with no junction is shown but not announced.
   - Tests use the GPS-wander cases above as fixtures: zero false alerts at 8 m.
3. **Getting to the start:** "Start is 650 m north-east" with an arrow, and "Off the route" is held back until you have joined it once. Following can also begin from the nearest point.
4. **Ahead, not behind:**
   - The live chart draws the route's full profile with your position and the part done.
   - New figures: climb to go and finish time.
   - A daylight line: "Sunset 17:42 · about 1 h 50 min of walking left", worked out on the phone with no network.
5. **Speech:** Android's offline TextToSpeech and the browser's speechSynthesis say alerts in words ("Turn left in 30 metres", "Off the route, 45 metres"). Runners get optional per-km or per-mile splits. A setting chooses tones, speech or both.
6. **Heading:** a cone on the position dot from the compass, and a "map turns with me" option while following.

### Phase B: trail details and a richer map

1. **POIs drawn from the tiles already kept:** parking, toilets, drinking water, shelters, campsites, viewpoints and information boards, with small icons from zoom 13. Park and forest names are drawn too, and a POI can be tapped.
2. **A real trail page:**
   - **Route type** (loop, out-and-back or one way) from the geometry: `endsOf` already finds loops, and out-and-back is the return half retracing the first.
   - **Difficulty** (Easy, Moderate or Hard) from distance and climb, with the rule shown.
   - **Steepest stretch**, highest point, and **surface mix** (paved or unpaved) from the tiles' `surface` attribute.
3. **Scrub the profile:** touching the elevation chart moves a marker on the map, on the summary, the route screen and the planner.
4. **Your routes on the map:** saved routes drawn faintly on the Map tab, tappable to open, with an on/off switch in Layers.
5. **Where I've been:** an optional personal heatmap of every activity, built on the phone.
6. **Coordinates for rescue:** tap your position for latitude and longitude, UTM, and the British National Grid where it applies, with a Copy button and an "Emergency: share my location" link that works by SMS.
7. **Satellite as an option** (added with your choices): EOX's Sentinel-2 cloudless 2024 mosaic, credited on the map, under the trails and labels, kept when browsed and included in downloads when chosen.

Done. Notes from building it:
- Difficulty uses the Shenandoah rule, √(2 × feet climbed × miles): under 50 Easy, up to 150 Moderate, above that Hard. The working is printed under it.
- "What it goes along" goes further than paved or unpaved: path, track, quiet road, road and off the mapped paths, with paved or unpaved where the map says.
- Sentinel-2 is about 10 m a pixel. That is good for woods, crags, clearings and lakes, but past zoom 14 it is soft. Over imagery the map draws light lines on dark halos in either theme.
- Your position opens from the dot on the Map tab and from "My position" in the live screen's menu.

### Phase C: discover trails (opt-in, online)

Each of these is off until switched on, like online trail-finding today. Each says what it sends in the Privacy section.

1. **Place search:**
   - Online: Photon or Nominatim (OpenStreetMap data), sending only the typed words.
   - Offline: a search of the place, peak, park and water names in the tiles already on the phone, so a downloaded area can be searched with no signal.
2. **Trails near here** from OpenStreetMap's signed hiking routes, through Waymarked Trails:
   - **The list:** trails in view or near you, filtered by length, climb, type and difficulty, sorted by distance from you. It sends only the map area on screen.
   - **The page:** a trail opens on the same trail page as your own routes, with the description and website from OpenStreetMap where there is one.
   - **Keeping it:** Save keeps it as a route, with one tap to download the map along it.

   This is map data, not crowdsourced opinion: no ratings or reviews. Their API terms and limits must be checked before building.
3. **Weather at the trailhead:**
   - From Open-Meteo, which needs no key and is sent only the trailhead's rounded position.
   - Shows the next 3 days, with wind, rain and the freezing level for hill days.
   - The last forecast is cached for offline use, with a note of how old it is.

Done. Notes from building it:
- **Opt-in.** Online search and trails share one switch, offered where it's needed ("Turn on online search" on Find a trail) and in Settings. Weather has its own switch, offered on the route page.
- **Offline place search** uses dusk-dawn's GeoNames gazetteer, not tile names. That is about 70,000 mountains, parks, lakes, islands and regions plus 90,000 towns of 3,000 or more, read on the phone, and it works anywhere, downloaded or not. Places near the map rank ahead of famous ones far away. Credit: GeoNames, CC BY 4.0.
- **Waymarked Trails.** The API allows browser requests (CORS `*`). Requests are made only when the screen is open, after the map settles, and answers are kept for 10 minutes, with trail details kept for an hour. A trail's line is joined from its ways in order; heights come from the terrain tiles. The page credits Waymarked Trails and OpenStreetMap, links to the route there, and reminds the walker that the signs on the ground have the last word.
- **Not done as planned.** The trails list can't be filtered or sorted by length, climb or difficulty, because Waymarked Trails' list doesn't carry them. A trail's own page shows them once opened. Fetching every trail's details to sort a list would be too heavy a use of a volunteer-run service.
- **Weather** is for the start, plus "On the top" when the highest point is 200 m or more above the start (Open-Meteo corrects for height). It shows highs, lows, chance of rain and gusts, with warnings for storms, strong or gale-force gusts and an all-day freeze. Open-Meteo's daily forecast has no freezing level, so the summit row stands in for it.

### Phase D: a planner that matches the rest

1. **Edit anywhere:**
   - Drag a point to move it.
   - Tap the line to insert a point.
   - Tap a point to remove it or switch its leg between trail and freehand.
   - Imported and kept routes become editable plans, by matching the line to the trail network where it fits.
2. **Shape tools:** close the loop, out-and-back, and reverse.
3. **Longer legs:** a long leg is searched in pieces, and very long ones fall back to BRouter when that's allowed.
4. **Plan with pins:** add water, camp and hazard pins while planning.
5. **Live estimate:** the planner shows the estimated time and difficulty as you plan.

Done. Notes from building it:
- **Editing.** Points drag with a finger or the mouse; while one moves, its two legs show straight, and they're drawn along the trails again when it's let go. A tap on a point opens a small card (Start, Point n of m, Finish) to remove it or switch the leg into it between Trails and Straight. Double-tap zoom is off in the planner so a second tap lands on a point. Undo keeps the last 50 plans.
- **Taps don't wait.** Each changed leg shows straight at once and is replaced by its trail line when that's found, wherever the leg is by then, so taps can keep coming while the trail search runs.
- **Kept routes** without a plan are cut into points about every 300 m (more apart on long routes, at most about 60), keeping the corners. A leg is marked as following the trails when under a quarter of it is off the paths on the map.
- **Longer legs** are searched along a corridor of map tiles around the straight line (at least 2 km wide), up to 300 tiles; past that the leg goes straight, or goes to BRouter first when online trail-finding is on.
- **Pins** added while planning are saved with the route. A saved route's own pins open in the pin sheet from the planner.
- **The estimate** uses the type of your last activity and your recent running pace, with the climb from the terrain tiles; difficulty uses the same Shenandoah rule as the route page.

### Phase E: your record, and staying safe

1. **Lists:**
   - "Want to go" and favourites, plus your own lists (a holiday, a training block).
   - A route can be in several lists.
   - The Routes tab filters by list.
2. **Route history:**
   - Each route lists the times you followed it, with your best and latest.
   - An activity that matched a route without following it is offered as a link.
3. **Stats:**
   - Totals for the year and all time, by run and hike, with a monthly chart.
   - Records: longest, most climb, and fastest 5 km and 10 km for runs.
4. **Edit an activity:**
   - Change run or hike after the fact.
   - Trim the start and end (the walk to the car).
   - Split an activity, or join two.
5. **Photos:** take or attach photos on an activity or a pin. They're kept on the phone, placed on the map by time or location, and included in backups.
6. **Trip plan, without a server:**
   - Before setting out, share the route, a map image and the expected return time through the share sheet.
   - An optional local reminder: "You planned to be back by 18:00", with your coordinates ready to send.
   - A battery estimate on the live screen: "Battery lasts about 6 h at this rate".

Done. Notes from building it:
- **Lists** are their own table; Want to go and Favourites are fixed ids, so they need no setup and can't be deleted. The filter chips appear once there are three routes or any list in use. Favourite is a heart in the route header; the rest are under More.
- **A route’s times** are the activities that followed it; only those that covered at least 80% of it can be the best. An activity that didn't follow it but went the same way (start within 300 m of either end, length within 20%, 85% of its line within 60 m of the route) is offered with "Count it".
- **Records** are worked out when an activity is kept or edited and stored on it: the fastest 5 km and 10 km anywhere in a run, by a sliding window over the moving parts, pauses excluded.
- **Editing an activity** rebuilds its figures, shape and records from the points that are left, and marks it as not yet sent to Health Connect. Joining keeps the earlier one; a split names its halves "(1)" and "(2)". Each can be undone.
- **Photos** are saved again as JPEG at most 1600 px across, with a 320 px thumbnail, so the camera's EXIF goes. Where a photo has GPS in its EXIF, that place is used; otherwise its time is matched to the track; a photo on a pin goes on the pin. Backups carry them as data.
- **The trip plan** is shared as text, a PNG of the route's map and the GPX. The time to be back by defaults to the estimate plus an hour or a quarter of it, whichever is more, rounded up to the quarter hour. On Android the reminder is an alarm allowed to fire while the phone is idle (Android may delay it by a few minutes; it needs no exact-alarm permission) that posts a notification, so it comes with the app closed; in a browser it fires only while the page is open. Either way, opening Footprint after that time shows the warning with I'm back and your position ready to send.
- **The battery estimate** fits a straight line to readings taken each minute and needs ten minutes and a 2% drop before it says anything; it's hidden while charging.

## Out of scope

- Reviews, ratings, trail-condition reports, other people's photos and activity feeds.
- Live location sharing that needs a server (AllTrails' Lifeline). The trip plan above covers the private version.
- Satellite imagery for now. The free imagery sources have non-commercial or attribution terms that need a decision first. If you want it, EOX's Sentinel-2 Cloudless is the likeliest fit.

## Data sources and privacy

| Feature | Host | What it is sent | When |
|---|---|---|---|
| Map and terrain tiles (today) | OpenFreeMap, Terrain Tiles on AWS | Tile coordinates | Looking at the map online |
| Satellite imagery | EOX (Sentinel-2 cloudless) | Tile coordinates | Only with Satellite chosen as the base map |
| Online trail-finding (today) | brouter.de | The two points of a leg | Opt-in, while planning |
| Place search | Photon | The words typed | Opt-in, while searching |
| Trails near here | Waymarked Trails | The map area on screen | Opt-in, when the list is opened |
| Weather | Open-Meteo | The trailhead, rounded to about 1 km | Opt-in, on a trail page |

Everything else (POIs, trail details, difficulty, sunset, heatmap, coordinates, stats) is worked out on the phone from data it already has.

## Choices for you

- **Order.** A, B, C, D, E as above (recommended: trust first, then the discovery that makes it AllTrails-like). The other option is C first, if finding trails matters more to you now than the navigation fixes.
- **Discovery source.** Waymarked Trails, which covers signed routes and is well curated (recommended). Overpass would also cover unsigned paths, but it is noisier and heavier.
- **Difficulty rule.** A simple published rule from distance and climb, shown on the page (recommended). The other option is a personalised one from your own pace.
- **Satellite imagery.** Leave it out (recommended), or add EOX Sentinel-2 with its attribution.
