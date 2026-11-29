# 天時-香港 · Teiji HK

**Hong Kong transit timer & multi-modal route planner**  
港鐵 · 九巴 · 專線小巴 · 輕鐵 · 步行 — 最遲出發時間、實時／推算班次、PWA 可安裝

[![PWA](https://img.shields.io/badge/PWA-installable-blue)](#install-as-app)
[![License](https://img.shields.io/badge/license-MIT-green)](#license)
[![Version](https://img.shields.io/badge/version-v66-orange)](#更新日誌--changelog)

---

## 簡介 / About

**天時-香港（Teiji HK）** is a lightweight, installable web app that helps you leave on time for events in Hong Kong.

You set an origin, destination, and arrival deadline. The app plans multi-modal routes (MTR, KMB bus, green/red minibus, Light Rail, walking), estimates travel time, and works **backwards** from your required arrival time to show:

* **最遲出發時間** — latest time you should leave
* **預計到達時間** — estimated arrival
* Optional **notifications** before you need to walk out the door

Designed for daily commuting and one-off appointments across the MTR network, Kowloon Motor Bus (KMB), minibuses, and NWNT Light Rail.

---

## Features

|Feature|Description|
|-|-|
|**Multi-modal planning**|MTR + walk, MTR + bus/minibus feeders, pure bus/minibus, Light Rail, and combinations|
|**Station snap**|If origin/destination matches an MTR station (e.g. 油塘 → 旺角), a single pure MTR path is preferred — no duplicate “MTR + walk” variants|
|**Latest departure**|Given an arrive-by time, computes when you must leave|
|**ETAs**|Real-time or schedule-based ETAs for MTR, KMB, LRT where APIs allow|
|**Path cards**|Expandable itineraries with segment times, line direction, and mode icons|
|**Filters**|Toggle modes (MTR / bus / minibus / LRT / walk / taxi) to narrow results|
|**Settings**|Walking speed levels, preferred modes, path count limit, colour themes|
|**Map**|Hong Kong-oriented map view for endpoints and segments|
|**3D route preview**|Fly the selected path over the Lands Department 3D Visualisation Map (Cesium 3D Tiles) — 4 camera POVs (總覽 / 航拍 / 第三人稱 / 第一人稱), ground-hugging ribbons, 0.02×–1× speed slider, time-of-day clock|
|**PWA**|Add to Home Screen on iOS/Android; works offline for cached shell|
|**Local-first**|Events and preferences stored in the browser (`localStorage`)|

---

## Screenshots

> Add your own screenshots here after cloning, e.g.:

```text
docs/screenshot-list.png
docs/screenshot-detail.png
docs/screenshot-settings.png
```

---

## Quick start

### Requirements

* **Node.js** 18+ (only for the local dev server / API proxy)
* A modern browser (Chrome, Safari, Firefox, Edge)

### Run locally

```bash
# clone
git clone https://github.com/<your-username>/<your-repo>.git
cd <your-repo>

# start static server + KMB/LRT proxy (default port 3000)
node server.js

# open
# http://127.0.0.1:3000
```

The dev server:

1. Serves the static app (`index.html`, `js/`, `css/`, `icons/`, …)
2. Proxies `/api/kmb/*` → [KMB open data](https://data.etabus.gov.hk/) (avoids browser CORS)
3. Proxies `/api/lrt/*` → MTR Light Rail realtime API

No build step and no npm install are required for the basic app.

### Install as app (PWA)

1. Open the site in mobile Safari / Chrome
2. **Add to Home Screen**
3. Launch **天時** from the icon — runs in standalone mode

Icons include maskable assets for Android adaptive icons.

---

## How to use

1. **Create an event** — title, origin, destination, arrive-by time
2. **Plan** — the app generates ranked itineraries
3. **Pick a path** — expand a card, review segments and times
4. **Enable notifications** (optional) — reminders at 10 / 5 / 0 minutes before latest departure
5. **Adjust settings** — walk speed, which modes to include, max number of paths

Tip: when both ends are MTR stations (name match or selected from MTR autocomplete), you should see **one** pure MTR itinerary such as `油塘（觀塘綫）→ 旺角`.

---

## Tech stack

* **Frontend:** vanilla ES modules (no React/Vue build)
* **UI:** custom CSS (terminal / workbench dark theme)
* **Routing engine:** client-side multi-modal graph planner (`RoutePlanningService`)

  * MTR graph + Dijkstra
  * KMB route–stop network (API + cache)
  * LRT graph
  * Walking via OSRM foot routing (with haversine fallback)
* **Data sources (public):**

  * [MTR Next Train / schedule API](https://data.gov.hk/) (`rt.data.gov.hk`)
  * [KMB ETA & static data](https://data.etabus.gov.hk/)
  * MTR Light Rail schedule API
  * [Hong Kong GeoData Store](https://geodata.gov.hk/) for place search
  * OpenStreetMap Nominatim (fallback geocoding)
* **PWA:** `manifest.json` + service worker (`sw.js`)

---

## Project structure

```text
├── index.html              # App shell, title 天時-香港
├── manifest.json           # PWA manifest
├── sw.js                   # Service worker
├── server.js               # Dev server + KMB/LRT proxy
├── css/
│   ├── main.css
│   └── components.css
├── icons/
│   ├── icon-*.png          # App icons (any + maskable)
│   └── modes/              # Transport mode icons (MTR, KMB, walk, taxi, …)
├── data/
│   ├── kmb/                # Optional local KMB snapshots
│   └── lrt/                # LRT graph / routes
└── js/
    ├── app.js
    ├── config.js           # API endpoints \\& defaults
    ├── controllers/
    ├── models/             # Location, Itinerary, RouteSegment, TransportMode
    ├── services/           # Planning, ETA, places, settings, notifications
    └── ui/                 # Views (list, detail, settings, map, autocomplete)
```

---

## 3D 沿路預覽 / 3D route preview

Tap **3D 沿路預覽** on any itinerary card. CesiumJS is lazy-loaded (≈5 MB) only at that
moment, then streams the Lands Department 3D Tiles.

**Camera POVs (cycle with the button, left of the replay icon)**

|Label|Meaning|
|-|-|
|總覽|Whole route fitted on the 3D map (markers + checkpoints)|
|航拍|Aerial chase ~300 m above the corridor|
|三人稱|Third-person: 1.75 m orange stick-figure avatar walking the route, camera 7 m behind|
|一人稱|First-person: head-height eye view straight down the route|

**Rotating around the character.** In 航拍 / 三人稱 / 一人稱 the orbit pivot is the
character itself, not the map centre: drag horizontally to swing the camera around it,
drag vertically to change pitch, and pinch / mouse-wheel to change the orbit radius
(2.2–18 m in third person, 120–1400 m in aerial). The character stays pinned at the same
point on screen while the world turns around them. Tap 回到鏡頭 to snap back to the
mode's default angle. 總覽 orbits around the same point at route-wide distance (300–16 000 m),
so the pivot is never the globe/terrain centre.

Cesium's own `screenSpaceCameraController` (rotate / tilt / translate / zoom, plus inertia)
is switched off and re-asserted every frame, and the preview intercepts pointer events in
the capture phase before they reach the Cesium canvas — otherwise a drag would fall back to
Cesium's default "spin around the 3D map centre" behaviour.

**Playback**

* Speed is a volume-style slider in the HUD, mapped exponentially
  `speed = speedMin × (speedMax/speedMin)^t` with `CONFIG.hk3d = {speedMin: 0.02, speedMax: 1,
  speedDefault: 0.35}` — so the slow end (0.02×–0.2×) gets most of the travel, because
  0.2× was still too fast.
* Total animation length is `clamp(totalMinutes * 1.6, 8s, 45s)` at 1×; the multiplier
  scales the wall-clock duration.
* Scrub bar seeks; the HUD clock follows `latestDeparture + progress × totalMinutes`.

**Route geometry & grounding**

* Rail legs: station-graph BFS (`HK_MTR_LINE_EDGES` / `HK_LRT_EDGES`).
* Walk / bus / minibus legs: OSRM `foot` / `driving`, passing through board/alight stops;
  falls back to a smooth arc when offline.
* Heights come from the photogrammetry mesh **on the path's own column** — never offset
  sideways. Sampling is a multi-pass job, because `Cesium3DTileset.getHeight` only ray-casts
  against tiles that are currently selected:
  1. *Wide pass* — camera still framing the whole corridor, one probe per route vertex
     (stride-capped at 420 probes).
  2. *Re-shoot passes (up to 3)* — every probe that is empty, or that disagrees with its
     neighbours by more than 8 m (distant coarse LOD, tree crowns, rooftops), is clustered;
     each cluster gets its own close camera hop and is re-probed once the fine tiles arrive.
  3. *Filtering* — 5-point median (kills 1–2 point spikes), then a real-slope limit
     (`Δh ≤ 0.45 × horizontal distance`, ≈24°), applied forwards and backwards, so a hillside
     climbs continuously instead of stair-stepping or flattening.
  4. *Verification* — every probe is ray-cast again and any vertex below the surface is lifted
     to ground + 0.5 m; the midpoint between two probes is checked as well, so a convex ridge
     can't be cut by the straight segment joining them. A gentle median + a 31° slope pass runs
     afterwards to keep the lifted profile smooth.
* Gaps are filled by **linear interpolation between the two nearest valid probes** (never by
  copying the previous value forward — that used to carry the 20 m valley height all the way
  up a 480 m hillside, which is what made the ribbon "walk through the mountain").
* `globe.show = false` — only the 3D Tiles are drawn. Keeping the globe on cost a full-screen
  terrain pass every frame, which on mobile GPUs alone cut the frame rate from 30 to <10;
  the earlier "rendering stopped" abort was caused by the NaN camera (see below), not by
  disabling the globe. The scene background `#0a0c10` fills missing tiles.
* The ribbon hugs the road: 2.2 m above the surface in aerial/overview and **1.6 m** in the
  avatar POVs (just enough to avoid z-fighting with the mesh).

**Avatar model**

`assets/models/avatar-stick.glb` (38 KB) — a plain orange stick figure generated procedurally
for this project: capsule torso/limbs, sphere head, one unlit-ish PBR material (base
#FB9230 + emissive lift so it reads as a flat colour whatever the scene light). Built in
metres (1.75 m tall) with a node-hierarchy walk cycle — arms ±24°, legs ±20° about X plus
a 3 cm pelvis bob, 1 s loop, played automatically by Cesium's `runAnimations`. Set
`CONFIG.hk3d.avatarUrl` to an absolute URL to swap in your own model, and
`avatarNativeHeight` to match its modelling height.

**API key & fair use**

The demo key `3967f8f365694e0798af3e7678509421` is public and rate-limited. Apply to
`3dmap@landsd.gov.hk` for your own free production key, then set `CONFIG.hk3d.apiKey`
(or pass `?key=...` in `tilesetUrl`). Documented fair-use caps: 100 concurrent users and
~5 GB/s aggregated bandwidth, so keep `maximumScreenSpaceError` ≈ 30 on mobile.

**Known limits**

* Photogrammetry, not a model: very low camera angles end up inside walls; that's why the
  aerial POV sits high and the avatar modes ride above the sampled surface.
* Tiles and Cesium are online-only — the PWA cache deliberately excludes them.
* If WebGL is unavailable or the tileset fails, the overlay falls back to the 2D map.

---

## 更新日誌 / Changelog

每個版本都可以展開／收起（GitHub 上點一下 summary 即可），最新版本在最上面，v66 預設展開。

Each version is collapsible — tap a row to expand its notes. Newest first; v66 is expanded by default.

<details open>
<summary><strong>v66 — static-hosting release hardening (no server required)</strong></summary>

* **Live ETAs poll every 30 s on the detail screen.** A lightweight `EventService.refreshEtas()`
  re-fetches only the real-time arrivals (MTR / KMB / LRT) and recalculates timetable, without
  re-planning the whole network. Timelines, "預計到達" and the drawer's departure time are
  patched in place, so the map, expanded cards and scroll position are untouched.
* **Freshness stamp.** The detail top bar now shows `更新於 N 秒前` — green under 90 s,
  amber past 90 s, grey past 3 min. If every API call fails, the stamp is **not** refreshed:
  the app never pretends stale data is fresh.
* **No fake "real-time" overwrite.** Headway estimates returned after an API failure no longer
  replace a previously fetched real ETA.
* **Background polling pauses** while the page is hidden and fires immediately on return
  (`visibilitychange`), and the 15-minute global refresh now only updates ETAs instead of
  re-planning every trip.
* **No `/api/*` 404s on GitHub Pages.** `js/services/RuntimeEnv.js` exposes `IS_LOCAL_DEV`;
  the KMB/LRT proxies are probed and used only on localhost, so the hosted build talks to
  `data.etabus.gov.hk` / MTR / LRT CORS endpoints directly.
* **Honest notification copy.** Web notifications only fire while the page is open, and both
  the settings row and the notification body now say so.
* **Service worker precaches every module** (57 files, no stale `?v=61` query strings) and
  `CONFIG.cacheNames.app` matches `v66`, so an update cannot leave a half-old bundle behind.
* **Mid-route stop sequences persist.** `viaStops` / `boardStopId` / `alightStopId` are now
  serialised with the itinerary — previously they were dropped on reload and the 3D preview
  fell back to a straight line between boarding and alighting stops.

</details>

<details>
<summary><strong>v65 — stop cutting corners, sample heights from up close</strong></summary>

* **交通段不再做 Chaikin 平滑。** OSRM 回來的折線本身已經每 5–15 m 有一點，再平滑
  一次會把清水灣道髮夾彎、迴旋處內圈削成捷徑——畫面上就是「路線切過樹林／橫越迴旋處」。
  現在巴士／小巴直接用引擎折線，只做等距重採樣（沿線取點，不會切角）；步行保留一次平滑。
* **貼地取樣改成沿線拉近。** 3D 圖磚按 LOD 串流，相機在總覽高度時樹冠、樓頂、商場上蓋
  會被併成大片斜面，同一點可以取到 160 m（實際路面 10 m）。現在每 ~500 m 把鏡頭移到
  該段上空、用播放時的視角高度（`cam.alt`、`cam.pitch`）取樣，取樣完再回到總覽機位。
  抽驗 坑口站→科大 四個點：29.8 / 9.2 / 27.4 / 156.9 m，對比 SRTM 30 m 地形
  26 / 8 / 26 / 144 m，已經回到地形量級（最後一點仍略高，是路段兩旁的樹冠）。
* **補抬上限 2.5 m。** 舊的「低於地面就抬回」沒有上限，粗層網格一報高就會把整段線抬上
  樹頂；現在最多只抬 2.5 m。

</details>

<details>
<summary><strong>v64 — path sits on the street, walking prefers footways</strong></summary>

* **Height sampling no longer samples rooftops.** A single vertical ray at a road point
  hits whatever is above it — the 3D tiles are extruded buildings, so a footpath beside a
  tower returned the tower roof (measured 165 m for a street at ~10 m). Points are now
  sampled as a ring of nine probes (centre + 8 directions at 12 m) and the **lowest** value
  is used, which lands on the street instead of the roof of the mall above it. Wide flyovers
  still resolve to their deck, because the whole ring sits on it.
* **The line no longer floats in 总览.** Overview mode used to add a flat `+8 m` to the
  sampled ground; it is now `+1.8 m` (aerial `+1.1`, close-up `+0.85`), and the base offset
  dropped from `2.2 m` to `0.85 m` via the new `CONFIG.hk3d.pathOffset`. Both are config
  knobs — raise them if the line ever clips into the terrain.
* **Walking prefers footways.** Walk legs now ask Valhalla for a `pedestrian` route with
  `use_roads: 0.3` and ferries disabled, so the line follows mapped footpaths and crossings
  instead of the OSRM shortest path down the middle of a carriageway. `routed-foot` stays as
  fallback, then the arc.
* Clearing lift reduced from 0.5 m to 0.3 m so the validation pass stops pushing the line
  back up.

</details>

<details>
<summary><strong>v63 — real road-following geometry, no loops, no fake walking</strong></summary>

All of this is generic: it only reads coordinates and the routing engine's own distance,
so it applies to every bus / minibus / walk leg of every trip. No route numbers, no stop
names, no baked polylines.

* **Walking uses an actual foot profile.** `router.project-osrm.org/route/v1/foot` silently
  serves car routing (a 4.3 km walk came back as 10,021 m / 742 s ≈ 48 km/h), which is where
  the “walk straight onto a highway and loop around a one-way block” look came from.
  Foot legs now go to `routing.openstreetmap.de/routed-foot` (also CORS `*`), and
  `CONFIG.osrmWalkApi` points there too, so walk minutes in the planner are realistic.
* **Bus legs are validated instead of blindly trusting the engine.**
  `legCoords()` no longer hands every intermediate stop to OSRM as a hard waypoint (a stop
  on the opposite carriageway, e.g. 牛池灣轉車站's two sides, forced a 2,225 m detour for a
  502 m hop). Legs are now routed in 4-point windows with a detour cap
  (`routedDistance / straight-line sum <= 1.6`); a window that fails is re-routed pair by
  pair, and a pair that still fails is bridged with a short arc instead of a giant loop.
* **Loop detection / trimming.** A route counts as a loop when it travels > 260 m, turns
  > 200° and ends up less than 45 % of its own length away from where it started;
  `trimLoops()` additionally removes excursions that come back within 18 m of an earlier
  point while staying inside a 240 m radius. Hairpins on 清水灣道 are safe: they keep
  advancing, so neither test fires.
* **No corner-cutting on winding roads.** Transit legs get one Chaikin pass instead of two,
  so 91M-style switchbacks are no longer smoothed into a diagonal that looks off-road.
* Measured on 91M (寶林 → 鑽石山, 29 stops): drawn length 17.6 km → 14.2 km, the
  牛池灣 opposite-carriageway hop 2.2 km → 0.5 km, and the 4.3 km 油塘 → 科大 walk 10.0 km
  → 7.2 km with true endpoints.

</details>

<details>
<summary><strong>v62 — pick your transport modes, and watch the planner actually progress</strong></summary>

* New 這次搜尋使用的交通方式 block at the bottom of the 新增行程 form: six toggles
  (港鐵 / 巴士 / 專線小巴 / 輕鐵 / 步行 / 的士). The switch state is prefilled from
  Settings → preferred modes, at least one mode has to stay on, and the choice is stored
  on the event as `modePrefs` so every re-plan (edit / retarget / pull-to-refresh) keeps it.
* `RoutePlanningService.plan(origin, dest, { modes, onProgress })` now takes a per-call
  override set: with a mode switched off, every step that would look for it is skipped —
  no MTR station lookup, no KMB feeder scan, no minibus/LRT branch, no taxi estimate — so
  the search is both narrower and faster. Falls back to the global Settings prefs when
  `modes` is omitted.
* The planning overlay now shows a real progress read-out under the animation: a gold
  track, the current step (載入九巴路網… / 計算港鐵轉乘組合… / 抓取實時班次…), and the
  percentage in the corner. `plan()` reports ~20 anchors (2 → 100 %); the volorf block
  animation is untouched and still runs.
* `LoadingView.showDimmer(variant, msg, { progress:true })` returns a
  `{ setProgress(pct, label), hide }` handle; the bar uses a 0.25 s width transition and
  `tabular-nums`, so the numbers never jitter the layout.

</details>

<details>
<summary><strong>v61 — fix: 收起 actually folds into the circle</strong></summary>

* `.r3d-ghost.is-expanded` declared `display:flex` after `.r3d-ghost[hidden]`, so once the
  panel was expanded the `hidden` attribute no longer hid it; `display:none !important`
  now wins, and the collapsed state (circle) is the only thing left on screen.
* The circle is no longer tied to having live stop data (`_stopsHasData`), so tapping 收合
  can never make the panel vanish with no way back — the `站 1/8` circle always appears.
* The 全站 toggle now reads `全站` / `5站` (instead of `收合`) so it is no longer confused
  with the fold control.
* Full-line mode scrolls only its own list (`list.scrollTop`) instead of `scrollIntoView`,
  which could scroll the whole 3D page and shift the panel off-screen.

</details>

<details>
<summary><strong>v60 — ghost list moves, folds into a circle; route actions move to the left rail</strong></summary>

* The 5-stop ghost list can now be dragged by its header (`⠿` grip). The position is stored
  in `localStorage` (`teiji.r3d.ghostpos`) and clamped so the panel never covers the player
  bar at the bottom.
* A `–` button in the header folds the panel into a 46px circle showing `站 3/8`; tapping the
  circle reopens the full list. The circle keeps the same anchor as the panel.
* `重新計算最短時間與班次` and `刪除行程` moved out of the bottom of the page into the footer
  of the left 交通方式 rail (`.combo-filter-footer`), so route-level actions live with the
  route-level filter.

</details>

<details>
<summary><strong>v59 — every bus leg gets its stop list, even when the planner had none</strong></summary>

* Some legs arrived at the 3D layer with only a boarding and an alighting stop (short
  transfer legs, feeders, cached itineraries), so the panel stayed at `1/2`. The preview
  now hydrates the stop sequence itself before it builds geometry, so a 91M ride shows
  `1/8` with `坑口站 TK941 $7.1 … 香港科技大學(南) SK950`.
* Stop matching got three levels of tolerance: exact name → prefix/contains (so
  `香港科技大學` finds `香港科技大學(南)`) → nearest stop within 3 km.
* `KmbStopSeqService.ride()` now owns that matching and the section-fare trimming;
  `RoutePlanningService._busSeqRide()` just delegates to it.
* Hydration runs in parallel with the Cesium boot and is capped at 9 s per leg, so a slow
  API never blocks the preview.

</details>

<details>
<summary><strong>v58 — ghost list now carries the real KMB stop sequence</strong></summary>

* The 5-row ghost list used to show only the boarding and alighting stop (`1/2`); the
  intermediate stops were missing because `data.etabus.gov.hk` returns stop GUIDs only.
  `KmbStopSeqService` now reads the official KMB website stop list
  (`search.kmb.hk … action=getstops&route=&bound=&serviceType=`) and converts its HK1980
  `X`/`Y` grid coordinates to WGS84 with `HkGrid`.
* Each row shows **stop code** (e.g. `LT960`, `AN201`) and the **section fare** (`$9.1`,
  `$8.2`) exactly as the official list does — fares appear only at the fare-boundary stops.
* Only the ridden stretch is listed: boarding stop → alighting stop, so a 36-stop line
  shows the ~12 stops you actually pass.
* Rows are laid out on a grid (index / name / 上・落 / code / fare) so codes and fares line
  up in columns instead of drifting with name length.
* "Where am I now" is computed by projecting each stop onto the leg polyline and taking
  the nearest cumulative distance, forced to increase — previously it used straight-line
  gaps and could stall on long legs.
* Results are cached for 6 h in `localStorage` under `kmbseq:v2:<route>|<bound>|<st>`.

</details>

<details>
<summary><strong>v57 — ghost list robustness: legs without stop data</strong></summary>

* Some bus legs come back from a candidate path with `viaStops` only, or with nothing at all
  when the KMB network hiccups — the result was a dead-straight line over the hill **and** an
  empty stop panel. `RouteGeometryService` now synthesises a stop list from
  `上車站 → viaStops → 落車站` (synthetic ids `__board` / `__alight`), and the routing chain
  falls back to those stops, so the line bends through the stops again.
* The 3D panel accepts those synthetic boundaries: boarding = row 1, alighting = last row.
* If a transit leg still has no stop data, the console now prints one line
  `[3D] 此路段沒有站序資料…` so the cause is visible instead of silent.

</details>

<details>
<summary><strong>v56 — 3D preview: 5-stop ghost list on the left (bus + MTR)</strong></summary>

* The 3D preview now carries a small translucent stop window pinned to the left edge: **two
  stops behind, the one you're at, two ahead** — never more, never fewer. Past stops fade, the
  current one keeps an amber spine, and the header shows the mode badge (巴士 / 港鐵), the
  route (`214`, `觀塘綫`) and your position (`5/12`). Empty slots at the ends of a line stay
  as faint dashes so the panel never jumps height.
* "Which stop am I at" now uses **progress along the leg** (`leg.__stopFrac`), not straight-line
  distance, so the marker never flickers between two near-neighbours and always moves forward.
* **MTR had no stop data before.** `_dijkstraMtr` now records the ordered station codes of every
  line leg (`stopCodes`), and `_railLegsToSegments` passes them as `routeStops` with
  `boardStopId` / `alightStopId`. 油塘→旺角 now yields 13 觀塘綫 stops; 調景嶺→紅磡 splits into
  8 觀塘綫 + 4 屯馬綫.
* The old footer list is replaced by this window; tap **全站** to expand to the full route list
  (scrollable, click a stop to seek). The expand toggle no longer leaves HUD syncing every
  frame — `_hudForce` is one-shot again.

</details>

<details>
<summary><strong>v55 — search source repair: correct GeoInfo Map host + no proxy spam</strong></summary>

* The console errors came from **a wrong hostname**: `geodata.gov.hk` does not resolve (neither
  in my sandbox nor on the device). The Location Search API actually lives on
  `https://www.map.gov.hk/gs/api/v1.0.0/locationSearch` (Lands Department GeoInfo Map, CORS
  `*`, no key). Config fixed, and the reverse-geocode call was removed entirely —
  `locationReverse` returns 404 there, so Photon reverse is the only reverse source now.
* Map.gov.hk returns **HK1980 grid x / y**, not lat/lng. Added `js/services/HkGrid.js`:
  inverse Transverse Mercator (International 1924) → ECEF → 7-parameter Helmert
  (`Hong Kong 1980 to WGS 84 (1)`) → WGS84, validated against PROJ to <0.1 m.
  `_searchHkGeoData` now reads `nameZH/nameEN/addressZH/districtZH` and converts the grid
  point, so results land on the map (旺角 → 22.320104, 114.171488).
* CORS proxy fallbacks are **off by default** (`corsProxyEnabled: false`): ALS, Photon,
  map.gov.hk and Nominatim are all CORS-enabled, and `corsproxy.io` now returns 401 (needs a
  key) while allorigins 400s on double-encoded URLs. No more red 400/401 lines per keystroke.
* Failed sources enter a **5-minute cooldown** (`sourceFailureCooldownMs`), so a rate-limited
  or unreachable endpoint is tried once, then skipped instead of on every query.

</details>

<details>
<summary><strong>v54 — stop list in 3D preview + "what to take" label on route cards</strong></summary>

* **Every stop of the route, in the 3D preview.** The planner now also exports the *complete*
  stop sequence of the direction it picked (`routeStops` on each transit segment, built by
  `_fullStopsOf(grp)`), alongside `boardStopId` / `alightStopId`. `RouteGeometryService` copies
  it onto the leg, and the 3D HUD renders a 「路線站序」panel above the clock: all stops numbered,
  the ridden span in accent, 上 / 落 markers on boarding and alighting stops, and the nearest stop
  highlighted as the traveler moves (auto-scrolls to keep it in view). Tapping a stop seeks the
  playhead to that stop. Panel collapses with 收起 / 展開 and is hidden for legs without a stop
  list (e.g. MTR).
* **搭乘 chips on itinerary cards.** Each card now carries a bold row under the horizontally
  scrollable route line: 「搭乘 · 巴士 214 · 港鐵 觀塘綫 · 小巴 88A」 with mode-coloured borders
  and icons, so the vehicle and route number are readable before expanding the card. The
  route-summary chain keeps its horizontal scroll and is unchanged.

</details>

<details>
<summary><strong>v53 — steady camera + bus paths that visit every station</strong></summary>

* **Camera no longer rotates with the route.** `_cameraHeading()` returns 0 (north-up) unless
  `CONFIG.hk3d.cameraFollowHeading` is true, so the view keeps a stable compass orientation
  while the traveler moves. A new HUD button (`鎖北` / `跟路`) toggles it live; the position
  still follows the traveler, only the yaw is locked.
* **Bus / minibus legs now go through every stop.** The planner attaches `viaStops` to each
  transit segment (`_viaStopsBetween(grp, boardIdx, alightIdx)` — intermediate stops in service
  order, read from the KMB/minibus stop map), and `RouteGeometryService` feeds them to OSRM as
  waypoints (`osrmRouteChain`, 9-point windows in parallel so long routes don't hit the demo
  server's waypoint limit). Route 214 with 29 intermediate stops now bends along 長沙灣道/龍翔道
  through each stop instead of drawing one straight line from boarding to alighting stop.
  Verified: every intermediate stop is within 29 m of the polyline.
* Bus legs get a higher resample cap (640 points) so the smoothing doesn't shave off the
  corners between adjacent stops.

</details>

<details>
<summary><strong>v52 — location search: more accurate + whole-HK coverage</strong></summary>

Search now queries five sources and merges them with a relevance score instead of
concatenating them:

| Source | What it is | Key / cost |
|---|---|---|
| Local DB | MTR stations, landmarks, `hkPlacesDb`, KMB/minibus stops | bundled, 0 ms |
| **ALS** `www.als.gov.hk/lookup` | Lands Department **Address Lookup Service** — the official address + building register for the whole of HK, with lat/lng and a match score | free, no key, CORS open, XML |
| GeoData Store `geodata.gov.hk/gs/api/v1.0.0/locationSearch` | Government facilities / venues | free, no key |
| **Photon** `photon.komoot.io` | OSM POIs, malls, streets (bilingual names) | free, no key, CORS open |
| Nominatim `nominatim.openstreetmap.org` | OSM fallback | free (usage policy), often rate-limited |

Ranking: name similarity (exact > prefix > contains > per-character coverage, with a
penalty proportional to extra characters) + source weight + ALS's own match score. Bilingual
expansion pairs 中／英 names (`HK_PLACES_DB` + MTR + a 70-entry district table), so 「旺角」
also finds "Mong Kok" and "Mong Kok Road" results. House-number queries ("德輔道中188號")
switch to address-first scoring: street + number must match (金龍中心/GOLDEN CENTRE 188
beats 德輔道中 308), and a 門牌 without the street is pushed down.

Behaviour:

* results appear progressively — local matches render instantly, each network source
  appends as it arrives, hard cap 2.8 s so one dead endpooint can't stall the dropdown
* local-only results are still ranked through the same scorer (no "station always first")
* queries cached in memory for 5 minutes; the whole result set is filtered to HK bounds
* ALS is asked for Traditional Chinese (`Accept-Language: zh-HK`) — without that header it
  silently returns English-only records

</details>

<details>
<summary><strong>v51 — version status + HK-only bounds + faster 3D loading</strong></summary>

*Settings → 版本與快取* shows the running version (`CONFIG.appVersion`, kept in lock-step
with `index.html?v=` and the service-worker `CACHE` name), the install date, whether the
service worker is live, whether an update is waiting, and how many 3D tiles are cached
locally. Three actions: *檢查更新* (`registration.update()`), *清除 3D 圖磚*, *重新載入*
(post `SKIP_WAITING`, then reload). `CONFIG.cacheNames` is the single place the cache names
live; `sw.js` keeps matching literals.

3D performance / bounds:

1. **HK-only view.** Camera centres are clamped to `HK_BOUNDS` (113.82–114.46 E,
   22.13–22.57 N), overview range is capped at 3.2 km and `maximumZoomDistance` dropped
   4000 → 3200 m, so the view can never drift to Shenzhen or open water where no tiles
   exist (that only wasted requests and GPU).
2. **Adaptive detail.** While the animation plays, `maximumScreenSpaceError` relaxes to
   `42` (touch) / `26` (desktop) and returns to `30` / `18` about 1.2 s after pause —
   motion hides the coarser LOD.
3. **Tiles are cached.** `sw.js` keeps a second cache (`teiji-3d-tiles-v1`, ≈1,800 tiles,
   oldest evicted in batches) for `data.map.gov.hk/api/3d-data/*`. The first visit streams
   the tiles, later opens of the same stretch come (almost) straight from disk.
4. **Shorter opening path.** The tileset starts streaming in parallel with the route
   geometry instead of after it; the opening camera jump is a `setView` (no 1.2 s `flyTo`
   whose completion event is unreliable at low fps); waits after the first frame and
   warm-up dropped 12 s/1.5 s/0.9 s/1.2 s → 6 s/0.5 s/0.4 s/0.7 s; ground sampling runs
   at a coarse LOD (SSE 44–64) because it only needs approximate heights; probe count
   420 → 260; re-shoot clusters are merged (≥24 samples apart, max 5 camera stops, 500 ms
   each) instead of up to 30 stops × 1.1 s. In the software-rendered test harness this
   took the opening from ~20 s to ~14 s; on a device with a warm tile cache it should be
   a fraction of that.

</details>

<details>
<summary><strong>v50 — 修正 · frame rate regression</strong></summary>

The 3D preview dropped to <10 fps after v48/v49 on both desktop and mobile. The per-frame JS
was measured at 0.02 ms, so the loss was entirely GPU/draw cost. What changed:

1. `globe.show` had been switched back on in v48 (a stab at the render abort); it is off again —
   no full-screen terrain pass per frame.
2. **Render resolution is now capped to a pixel budget** instead of `CSS px × devicePixelRatio`:
   `resolutionScale = 0.7` on touch devices and `0.8` when `devicePixelRatio ≥ 2` on desktop.
   A 3× phone was previously asking the GPU to fill 9× the pixels; this is the single largest win.
3. `antialias` (MSAA ×4) is disabled on touch devices; Cesium's FXAA stays off and the
   slightly upscaled framebuffer hides the edge stair-steps.
4. The HUD no longer touches the DOM every frame — `_syncHud` is throttled to 8 Hz (120 ms),
   with forced updates on seek / mode change.
5. `cacheBytes` / `maximumCacheOverflowBytes` / `foveatedScreenSpaceError` restored to the v47
   values, and `maximumScreenSpaceError` is back to 30 (mobile) / 18 (desktop).

`CONFIG.hk3d` gained no new keys; tune `resolutionScale` in `_initViewer` if you want sharper
(v1) or smoother (0.6) output on a specific device.

</details>

<details>
<summary><strong>v49 — 修正 · "Rendering has stopped / Invalid array length"</strong></summary>

The camera ray in `_warmUpCamera` was built with the ribbon offset *before* that offset exists
(`_offset` is only set after sampling), so the destination height was `NaN`. A NaN camera makes
Cesium's frustum split count `Math.ceil(log(far/near)/log(ratio))` non-finite, and assigning
that to `frustumCommandsList.length` throws `RangeError` — killing the whole render. `_offset`
is now initialised to 2.2 m in the constructor, the warm-up camera falls back to a finite
altitude, and `_tick` / `_frameOverview` refuse to push a non-finite anchor into Cesium.

</details>

---

## Configuration

Edit `js/config.js`:

|Key|Meaning|
|-|-|
|`useRealTransitApi`|`true` = client multi-modal planner; `false` = backend `/api/plan-trip`|
|`walkingSpeed`|Default m/min (overridden by settings walk level)|
|`maxReasonableWalkMeters`|Walk legs beyond this are marked impractical|
|`notificationLeads`|Minutes before latest departure to notify|
|`defaultOrigin`|Fallback when GPS is unavailable|
|`kmbProxyBase` / `lrtProxyBase`|Local proxy paths used by the browser|

---

## Data & attribution

This project uses open data and public APIs from:

* **MTR Corporation / data.gov.hk** — train & Light Rail schedules
* **Kowloon Motor Bus (KMB)** — routes, stops, ETA (`data.etabus.gov.hk`)
* **Lands Department GeoData Store** — place search
* **OpenStreetMap / OSRM** — geocoding & walking routes

Not affiliated with MTR, KMB, or the HKSAR Government. Schedule and ETA accuracy depend on upstream feeds.

---

## Browser support

* Chrome / Edge (desktop & Android) — full PWA
* Safari (iOS 16.4+ recommended for better PWA behaviour)
* Firefox

Geolocation, notifications, and “Add to Home Screen” depend on the host browser and HTTPS in production.

---

## Roadmap (ideas)

* [ ] Stronger taxi / ride-hail estimates (experimental toggle exists)
* [ ] Citybus / NWFB integration
* [ ] Shareable event / path links
* [ ] Better offline ETA caching
* [ ] English UI toggle

---

## Contributing

Issues and pull requests are welcome. For planning logic changes, please test at least:

1. **MTR–MTR** (e.g. 油塘 → 旺角) → single pure MTR path
2. **Landmark → station** → MTR + reasonable walk
3. **Bus / minibus-only** corridors

---

## License

MIT — free to use, modify, and distribute.  
If you publish a fork, a link back to this repo is appreciated.

```text
Copyright (c) 2026 Teiji HK contributors
```

---

## Name

|Language|Name|
|-|-|
|中文|**天時-香港**|
|English|**Teiji HK**|

*Teiji* echoes the idea of **timing** (天時) — leaving at the right moment to arrive on time across Hong Kong’s transit network.


> （注：部分内容由豆包 AI 生成）