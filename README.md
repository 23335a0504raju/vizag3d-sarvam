# Vizag 3D: a geographically accurate 3D map of Visakhapatnam

An interactive 3D map of real Visakhapatnam (Vizag). It shows:
- **242,709 building footprints** from OpenStreetMap, Microsoft and Google Open Buildings, with heights from OpenStreetMap and Google Open Buildings 2.5D;
- **30 m Copernicus terrain**;
- the **OpenStreetMap road network**;
- optional aerial imagery;
- walking, cycling and driving routes;
- place search;
- city buses: where the published timetable puts them, plus live GPS from an unofficial feed, with how late each bus runs and when it should reach the next stops (when the feed is down, as on 2026-12-25, the app says so).

Click any of the 14 landmarks to fly to it and read its history, facts and sources. Click any building to see its height and where that height came from.

Built with **Vite, React 19, TypeScript, CesiumJS, Zustand and Tailwind CSS v4**.

## Sarvam AI Year-End Hackathon (Dec 25–30, 2026)

**Disclosure:** the 3D city (buildings, terrain, roads, buses, landmarks, routing) is a personal project that predates the hackathon; its history is every commit up to `709c082` (2026-12-23). Everything Sarvam-related was built from 2026-12-25 on, in the commits after that.

What Sarvam adds, all through a server-side proxy ([`api/sarvam.js`](api/sarvam.js)) so the key never reaches the browser:

| Feature | Sarvam products | Where |
|---|---|---|
| **Ask Vizag**: a city guide you talk to in Telugu, Hindi or English. It answers bus and place questions from the app's own data (timetable trip planner, place index, verified landmark texts) and walking, cycling and driving questions from openrouteservice, through tool calling. Telugu or Hindi typed in English letters ("gajuwaka nundi rk beach ki bus unda?") is answered in its own script. It moves the 3D map, draws the route or shows the real timetable cards, and speaks the answer | Saaras v4 (speech-to-text), **Sarvam 105B** (`sarvam-105b-conversations`, tool calling), Bulbul v4 Flash (text-to-speech, **streamed**: the voice starts under 1 s after the answer shows; falls back to a whole clip, then to v3) | "Ask Vizag" button |
| **Listen**: a landmark's story read aloud in Telugu, Hindi or English, the sentence being read highlighted | Sarvam Translate + Bulbul v3, pre-made by [`scripts/sarvam/narrate.mjs`](scripts/sarvam/narrate.mjs) (40 kbps MP3, instant, no per-visit cost); live when a story has changed since | Landmark panel |
| **The guide runs the app**: "రాత్రి మోడ్ చూపించు" (show night mode), "start the tour", "hide the map names", "show me the buses at 6 pm", "take me to street level at RK Beach", "open the Kailasagiri card", "directions from RK Beach to Kailasagiri by walk": light, tour, street level, Control Room, Discover, buses, every map layer, zoom, my location, directions and closing panels, from one `control_app` tool | Sarvam 105B (tool calling), Saaras v4, Bulbul v4 Flash | "Ask Vizag" button |
| **Directions with Listen**: one panel, From and To (Telugu or Hindi script works too: names are transliterated before the search), swap, and Bus · Walk · Cycle · Drive with each one's time; A and B pins framed on the map. **Listen** reads the way shown ("Take bus 300C at about 9:13 am, get off at …") in Telugu, Hindi or English. The words are built from the timetable or the road route, never by a model, so every number spoken is the one on screen. **Copy link** shares the way (`?from=Kancharapalem~lon,lat&to=RTC+Complex~lon,lat&by=walk`); "My location" is never put in a link | Sarvam Transliterate, Sarvam Translate, Bulbul v4 Flash (streamed) | Directions button (rail), any place card, the search box ("Urvasi to RTC Complex") |
| **Trip plans**: "plan a 3 day trip from RTC Complex": the model picks places and order, then the app checks them on the map (places moved or swapped between days so each day stays in one part of the city) and fills in the buses | Sarvam 105B | Ask Vizag |
| **"Tell me the story" by voice**: ask the guide "కైలాసగిరి కథ తెలుగులో వినిపించు" ("tell Kailasagiri's story in Telugu") and it plays the landmark's recorded story in the answer, with the part being read shown, instead of speaking a reply over it (`read_story` tool, `GuideStory.tsx`) | Sarvam 105B (tool calling), Bulbul v3 narration (pre-made) | Ask Vizag |
| **Narrated cinematic tour**: the tour reads each landmark's story and circles it until the story ends | Bulbul v3 (pre-made) | Tour (rail) |
| **Voice search**: speak a place or a bus question; the app shows what it heard and searches the English version, Vizag place names passed as keyterms | Saaras v4 (transcribe + translate) | Search box mic |

The directions tool is offered to the model only when routing is configured (`ORS_API_KEY`, and on Vercel `VITE_ORS_BASE_URL=/api/ors`, see below); without it the guide answers buses, places and landmarks as before.

How the guide stays honest: its first step on every question must be a tool call (answering from memory, it invented landmark facts in testing), bus numbers and times come only from the planner, and its replies say the timetable is published, not live. Every number in a reply must come from a tool result, the question or the clock ([`groundedNumbers.ts`](src/services/groundedNumbers.ts): digits in Latin, Telugu and Devanagari, number words as a backstop); a reply with any other number is asked for once more, then replaced by "I couldn't get that information" in the user's language. Before this, a Telugu answer gave "15 km, 20 minutes" after the map service failed.

When Sarvam or the connection stalls, nothing waits without end: every call has a time limit (12 s for a guide turn) and one retry, then a plain message asks to try again; a voice stream that stays silent for 7 s is fetched as a whole clip instead ([`fetchWithTimeout.ts`](src/utils/fetchWithTimeout.ts), [`sarvam.ts`](src/services/sarvam.ts)).

Set `SARVAM_API_KEY` in `.env.local` (development) or in Vercel's Environment Variables (production). Without it, the map works as before and the voice buttons say voice is off.

> The earlier hand-built miniature (React Three Fiber) is archived in [`_legacy-miniature/`](_legacy-miniature/README.md). It is not compiled or bundled.

---

## 1. Quick start

Requirements: **Node.js 20 or newer** and npm.

```bash
npm install
npm run dev                    # http://localhost:5173
```

That is enough. With no keys at all, the map runs on open data that ships with the site:
- Copernicus terrain;
- the open 3D buildings;
- OSM roads;
- a relief map drawn from the terrain.

The blue notice at the top says so. Keys only add extras:

```bash
cp .env.example .env.local     # then fill in the keys you want, and restart npm run dev
```

| Key in `.env.local` | Adds | Free plan | Card needed |
|---|---|---|---|
| `VITE_CESIUM_ION_TOKEN` | Bing aerial and road imagery, Cesium World Terrain, Cesium OSM Buildings (for comparison), Earth at Night | Cesium ion Community | No |
| `VITE_ARCGIS_API_KEY` | Esri World Imagery (aerial) | ArcGIS Location Platform, 2M basemap tiles a month | Check at sign-up; see §6 |
| `ORS_API_KEY` | Walking, cycling and driving routes; place search | openrouteservice Standard: 2,000 routes a day | No |

Vite reads `.env.local` only at start-up, so **restart the dev server after editing it**.

`.env`, `.env.local` and `.env.*.local` are git-ignored, so never commit a real key. Only `.env.example` is tracked.

### Cesium ion token

1. Create an account at <https://ion.cesium.com/signup>.
2. Open <https://ion.cesium.com/tokens>. Use the *Default* token, or create one with the `assets:read` scope.
3. Add `VITE_CESIUM_ION_TOKEN=eyJ...` to `.env.local`.
4. Before publishing, restrict the token to your site's URL in the ion dashboard. It ships to the browser.

For a quick look without an account, `VITE_CESIUM_ALLOW_EVAL_TOKEN=true` uses CesiumJS's bundled evaluation token. This works in the dev server only; production builds ignore it.

### openrouteservice key (routing and place search)

1. Sign up at <https://account.heigit.org> (Standard plan, free, no card) and copy the key.
2. **Development:** add `ORS_API_KEY=...` to `.env.local` (no `VITE_` prefix).
   - The Vite dev server proxies `/api/ors/*` and adds the key on the server side, so the key never reaches the browser.
   - The proxy forwards only directions and place search inside the Vizag area.
   - It enforces daily caps (`ORS_DAILY_LIMIT_DIRECTIONS`, `ORS_DAILY_LIMIT_GEOCODE`) and a per-minute limit.
   - It logs each request with the day's count.
3. **Production:** on Vercel, [`api/ors.js`](api/ors.js) does the same job (see *Deploying on Vercel*). On any other static host, deploy [`deploy/ors-proxy.worker.js`](deploy/ors-proxy.worker.js), a Cloudflare Worker with the same allow-list, area check, CORS origin lock and daily caps (setup steps are in the file), and set `VITE_ORS_BASE_URL=https://<your-worker>/` before `npm run build`.
   - `VITE_ORS_API_KEY` also works, but it puts the key in the browser, where anyone can copy it and spend the quota. Use it only for private demos.

### Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Dev server. Cesium's static files are served from `node_modules` at `/cesium/`. |
| `npm run build` | Type-checks, builds into `dist/`, and copies Cesium's Workers, Assets, ThirdParty and Widgets to `dist/cesium/`. |
| `npm run preview` | Serves `dist/`. |

**Bundle:** the main chunk is about 597 kB (187 kB gzipped). CesiumJS is a separate lazy chunk of about 4.2 MB (1.12 MB gzipped), loaded only when the map mounts.

### Hosting

`dist/` is a static site, but it is large because the open data ships with it:

| Folder | Raw | Gzipped |
|---|---|---|
| `dist/data/buildings` | ≈27 MB | ≈16 MB |
| `dist/data/terrain` | 3.7 MB | 1.6 MB |
| `dist/data/roads` | 1.5 MB | 0.45 MB |

- Enable gzip or Brotli for `.b3dm`, `.json` and `.bin`. Building geometry is already Draco-compressed, so gzip on `.b3dm` mostly shrinks the batch tables (heights, names, ids), which roughly halves those files.
- Only the tiles in view are downloaded. A typical city-centre view fetches a few MB.
- Keep `dist/cesium/` next to `index.html`. If the app is served from a sub-path, set Vite's `base`.

### Deploying on Vercel

`vercel.json` sets the build (`npm run build` → `dist/`), cache headers for `/data` and `/cesium`, and a rewrite of `/api/ors/*` to the routing proxy function `api/ors.js`. Import the GitHub repository in Vercel, then set these under **Project Settings → Environment Variables** and redeploy:

| Variable | Value | Notes |
|---|---|---|
| `VITE_CESIUM_ION_TOKEN` | your ion token | Built into the page, so visible to visitors. In the ion dashboard, restrict the token to your Vercel URL. |
| `ORS_API_KEY` | your openrouteservice key | Server-side only (no `VITE_` prefix); used by `api/ors.js`. |
| `VITE_ORS_BASE_URL` | `/api/ors` | Tells the app to route through the function. |
| `ALLOWED_ORIGIN` | optional, e.g. `https://your-app.vercel.app` | Default: only the deployment's own host may call the proxy. |

The function forwards only the app's two calls (routes and place search), only for the Vizag area, and keeps a per-instance daily cap. The openrouteservice free plan stops at its own quota and never bills. Vercel's Hobby plan is for non-commercial use, as is openrouteservice's free plan.

---

## 2. Features

- **3D city:**
  - every building is extruded to its best known height and placed on the terrain;
  - click a building for its height, the height's source and its OSM way or Microsoft footprint;
  - the **Building height data** button colours buildings by height source.
- **Map data panel** (layers button). Switch, live:
  - terrain: Copernicus, Cesium World Terrain or flat;
  - buildings: open buildings, Cesium OSM Buildings or none;
  - imagery: Bing aerial, Esri World Imagery, Bing road, open relief map or Natural Earth.
  - Sources that need a key are shown disabled with the reason.
  - It also holds the roads, landmark-outline and height-colour toggles, service status, today's usage counters and the full attribution list.
- **Roads:** the OSM road network painted like real roads: grey asphalt, light footpath kerbs along the main roads and, close up (zoom 18-20), white edge lines, dashed centre and lane lines, zebra crossings and flyovers with a shadow. Carriageway width comes from OSM `lanes` (3.4 m a lane) on the 582 ways that map it, otherwise from the class; one-way carriageways (the halves of divided roads) are narrower. Markings follow the lanes and one-way tags: they show the likely layout, not a survey of the paint. 325 marked crossings and 742 bridge ways come from OSM. Major roads show from far away; footpaths only close up.
- **Water:** the sea and harbour basins are flat at sea level (the terrain is flattened where OSM maps the sea; the first 25 m of water slope down from the shore’s height, so the coastline stays smooth), with stylised shallows that lighten towards the shore, a surf line, and a lighter rim inside lakes. The shading is decoration, not depth data.
- **Surf:** within 2.5 km, waves and foam move along the coastline where it borders a mapped beach (drawn map and Copernicus terrain only). three.js builds the strips, loaded only when a beach is near; Cesium draws them, so buildings and hills hide them. While surf is on screen the map redraws at about 30 frames a second; it stays still for people who ask their system to reduce motion. The motion is decoration, not tide or swell data.
- **Beaches:** the OSM beach polygons, painted from the water up: soaked, damp and dry sand, then a warmer, patchier backshore, with soft dunes, patchy wind ripples, grain, a tide line and sparse specks. Where a polygon stops short of the coastline, the gap of up to 45 m is painted as sand too. Within about 100 m of the ground (the closest the camera can get is 35 m, and the drawn map now goes one zoom level deeper, to level 20, about 7 cm a pixel) it adds ripple marks on the wet sand, tiny wind ripples on the dry sand and the texture of the grains. All of it is decoration; OSM maps no sand type, dunes or tide.
- **Rushikonda groyne:** the rock groyne at the south end of Rushikonda Beach (OSM way 630150420, `man_made=breakwater`, `area=yes`, about 120 m long) is a 3D rock mound (`groyneLayer.ts`, `groyneGeometry.ts`; three.js builds it, Cesium draws it, in the same lazy chunk as the surf). Only the outline is mapped. The height (2.3 m crest), the side slopes, the faceted rock, the sand on top and the foam at its foot are invented. It used to be a flat grey-beige patch painted at water level. The other `breakwater` and `pier` polygons (the port's) are unchanged.
- **Golf bunkers:** 54 OSM sand traps (`golf=bunker`, 40–500 m², on the golf course near 83.30°E 17.767°N) have their own `bunker` class, so they are no longer painted as beach. Position and outline are mapped; the pale sand, the darker lip and the rake lines (close up only) are decoration.
- **Ground cover:** where OpenStreetMap maps no land use (about 71 % of the land in the study area on 2026-12-15), the drawn map paints ESA WorldCover 2021 under its fills: tree cover, grass, cropland, shrub and wetland, blended between its 18 m cells so edges are soft. Built-up neighbourhoods (more than 15 % built-up within about 40 m) are left plain, since WorldCover counts street trees there and the blocks are full of buildings; bare ground and water are left to the relief and OSM. It colours the ground only: the 3D trees still follow OSM land use. Where WorldCover says tree cover, that is a satellite classification, not a survey. 137 kB PNG, painted into each tile (about +1 ms).
- **Trees:** low-poly 3D trees within about 3 km of the camera: OSM-mapped trees at their positions, and a stylised scatter inside mapped woods, scrub, parks and the Kambalakonda sanctuary. Toggle in the Map data panel.
- **Beach statues:** the 8 statues OSM maps beside RK Beach (`artwork_type=statue`, within 150 m of a beach polygon) stand at their mapped positions as generic figures on plinths. Their size, pose and facing are not mapped: the figures face the sea by assumption. Boats, umbrellas and lifeguard posts are not mapped on any Vizag beach, so none are drawn.
- **Simhachalam temple:** the walled compound (OSM way 397989468) on a terrace cut into the hill, facing west as Wikipedia describes: red-and-white striped walls, a five-tier rajagopuram rising from the plaza at the west gate, a smaller gopuram on the north gate, the wedding and porch halls on the axis and the three-tier stepped-pyramid vimana with a gold dome; the four ranges of halls along the walls stand where OSM maps them. Every height and proportion is invented and the colours follow Wikimedia Commons photos. The 5 footprints inside the compound are hidden.
- **Kailasagiri:** the Shiva–Parvati statue now has crowns, Shiva's trident, a red-edged white platform and steps; the ropeway (OSM way 320483633: its line, 2 stations and 3 pylons; 322 m) with cables and cabins; the toy-train track (`railway=miniature`, way 320483634); the glass skybridge (way 1583758834, 52 m); and the hillside KAILASAGIRI sign, each white letter at its mapped position and width. Invented: pylon height (16 m), stations, cabins (standing still), letter height (7 m), the bridge deck height (it clears the 30 m terrain, which smooths away the gully it crosses). Three Microsoft footprints that were the sign's letters detected as buildings are hidden.
- **ACA-VDCA cricket stadium** (Madhurawada): two tiers of stepped seats under a roof, a banded front, field markings and four floodlight masts (`stadiumModel.ts`). Real: the outlines of the three stands and the gaps between them (OpenStreetMap relation 6719981) and the two tiers (Wikipedia); the look follows Wikimedia Commons photos. Invented: every height, the rows, which block has which colour, where the masts stand and their height (OSM maps none), which way the pitch runs; the markings use cricket's standard sizes. The lamps are drawn unshaded, so they look lit at Night; that is decoration, not a match schedule. The three flat stand footprints are hidden and the terrain is levelled under the whole stadium (the 30 m DEM reads the stands as raised ground).
- **Landmark models:** simple 3D models, built in code, of the INS Kursura submarine, the TU-142 aircraft, the Victory at Sea memorial, the Tenneti Park shipwreck, the Dolphin's Nose lighthouse, the Simhachalam temple, the Kailasagiri Shiva–Parvati statue, the Thotlakonda Buddhist ruins (OSM maps only the site outline, so their layout is invented), and the industrial belt's OSM objects: 328 storage tanks, 16 cranes, 4 chimneys and 8 goods conveyors (8.5 km) at the port, the HPCL refinery, Gangavaram port and the steel plant. At the steel plant, which OSM maps only as buildings, a stylised blast furnace and four gas holders stand on structures read from Google's 2.5D heights (position, size and height measured; what each is, is a guess from its shape). Each OSM object stands at its OSM position, turned and sized from its OSM outline. Clicking one opens its landmark (objects outside the port open nothing). The high-rise apartment models have separate window panes in 3.4 m bays (invented), lit at random at Night.
- **Routes** (openrouteservice):
  - walk, cycle or drive between any two landmarks, or from a searched place;
  - the route is drawn on the terrain and framed beside the drawer;
  - shows distance, time, and climb and descent from the route's elevation profile.
- **Search:**
  - landmarks match as you type;
  - so do **named places from OpenStreetMap** (2,262: villages, neighbourhoods, colleges, hospitals, stations, temples, malls, parks... across 83.0-83.6 E, 17.5-18.0 N, 161 kB, 51 kB gzipped, `public/data/places/vizag-places.json`, built by `scripts/data/build_places.py`). They match by name, alias or the initials of a long name (NSRIT), come right after landmarks, and each row shows its coordinates (several villages share a name, e.g. three Anandapuram). "near X" is the nearest mapped settlement in a straight line, not a boundary. No network call, no quota;
  - bus stops and routes appear in the list only while the bus layer is on, or when the text looks like a route number (28A);
  - when the local index has fewer than 3 answers, a street or address lookup runs by itself 0.8 s after you stop typing (4+ characters, same cache and quotas as Enter); press Enter, or choose "Search places", to geocode any place in Vizag (openrouteservice / Pelias);
  - the place gets a pin, a card with its elevation, and directions.
- **Live buses:** while the bus layer is on and the clock is at the present, the page asks `/api/live` every 20 s (`api/live.js`: the statewide GTFS-Realtime feed of reclaim.city, cut to buses on a trip inside the map, number plates dropped, cached 15 s; the Vite dev server runs the same file). A live bus is a 3D bus (a green-ringed dot from further off) labelled with its route number and, past 90 s, the position's age; past 5 min it is hidden. Reports are a minute or more apart, so a bus that reported a speed is carried on along its route at that speed for up to 2 minutes; that movement is an estimate, and the card says so. Public route numbers (6A, 28K, 222V and so on) come first from the route-number table in findmybus.live's published schedule data (ODbL 1.0, 62 routes, `scripts/data/vizag-route-numbers-findmybus.json`), then from the OpenStreetMap wiki table (CC BY-SA 2.0, `scripts/data/vizag-route-numbers.json`) matched by both ends and the via places; routes in neither show APSRTC's code. Names, stops and paths come from `public/data/buses/vizag-live-routes.json` (`scripts/data/build_live_routes.py`: 498 routes of every service type that call inside the map). The panel's **Live** tab lists them by number; a bus's card gives its next stop and draws its route. Long-distance buses passing through show too, in grey. The timetable bus it matches (same service number, else the nearest of the same code within 5 km) is hidden, which is a best guess because the bundled timetable is older than the feed. The feed is unofficial, has no permission from APSRTC that we know of, and may stop. **When it has no buses** (on 2026-12-25 it was up, but its source had delivered nothing new since 12:37 IST, so all 3,620 buses were dropped as stale and not one bus in Andhra Pradesh was in it), the app never shows "0 live" as if it were a count: `/api/live` also reads the feed's `status.json` and answers `feed.state` live, quiet (buses report elsewhere in the state, none inside the map) or offline (none anywhere, with `since`, when the source last delivered). The bus panel then reads **Timetable** and "Live GPS is offline (no positions since 12:37 IST). Buses shown are where the timetable puts them, not GPS"; the Live tab reads "Live (off)"; the Control Room shows **Off**; and the guide is told that no bus is live, so it says live tracking is offline instead of guessing where a bus is or whether it is late. No other licensed, public source of APSRTC positions was found (checked 2026-12-25): APSRTC publishes no open feed, and the others read the Live Track app directly.
- **Real buses only, while GPS is up (since 2026-12-28):** the map then draws only the live buses. The timetable's buses, which are estimates, come with **Show timetable buses** in the bus panel, smaller and fainter; a picked route still shows its own. They return by themselves when GPS is down, has not answered in 6 s, or the clock is moved. Before this both were drawn together and were easy to confuse. Coverage is the feed's: on 2026-12-28 about 16:19 IST it had 25 buses in the city centre (Dwaraka Nagar to MVP Colony), only 6 of them with a position under 2 minutes old, so the centre can look emptier than it is, and the panel says that other buses are running.
- **Live arrivals:** `/api/live` also reads the feed's TripUpdates (the timetable plus how late the bus runs now). A live bus's card shows how late it is and its next three stops with expected times; the A to B list shows when a live bus should reach your stop; the guide can say both. Always written as "about". Left out: trips that have not begun and lateness over 90 minutes, which were hours off. Checked on 2026-12-28 against the buses' later positions: 182 predictions up to 9 minutes ahead, all within 5 minutes, about 80 % within 2 (a bus not yet there counts by how late it is so far). Not checked further ahead.
- **Free travel:** route panels of City Ordinary and Metro Express buses say that women, girls and transgender persons of Andhra Pradesh travel free with photo ID ([Stree Shakti scheme](https://en.vikaspedia.in/viewcontent/schemesall/state-specific-schemes/welfare-schemes-of-andhra-pradesh/stree-shakti-scheme?lgn=en)). The app has no other fares.
- **City buses (scheduled):** the bus button on the control rail shows the city buses: live ones while GPS is up (above), otherwise every bus due on the road at the current time in India, or at a time set with the slider. Dots from far away, 3D buses nearer (stylised; a little larger than life in the middle distance); click one, or pick a route (also from the search box, by number or stop name), to open the route panel. Buses follow the OSM roads in the left-hand lane, and those waiting at the same spot are drawn one behind another. **Route numbers and hover:** the 45 nearest buses within 6 km carry their number in their service colour (the number on the bus where findmybus.live or the OpenStreetMap wiki gives one, 56 of 221 routes, otherwise where it is going, "→ Gajuwaka"); hovering a bus with the mouse shows a card with its route, destination, next stop and time (from the map's copy of the timetable, so "about"), and APSRTC's code when the label shows the public number. Hover is a screen-space test against the drawn buses (`busLayer.ts`, `BusHoverCard.tsx`); phones have no hover, a tap still opens the route. The route panel gives each direction’s published timetable: stops and times with the bus moving down them, every departure with its service number, and a button that rides the camera along with a bus. The map draws that direction with flowing chevrons and numbered stops. **These are timetable positions, not GPS** (live ones are described above), and the panel says which is which. **Bus stops:** with buses on, every stop inside the map is a cream dot (named within 1.5 km); click one, or search its name, to see the next buses leaving it and every route calling there, as published. Same-named stop points within 150 m (usually the two sides of a road) are shown as one stop; a bus ending its run at a stop isn't listed as leaving it. Picking a bus opens its route at that departure. **Telling routes apart:** APSRTC reuses one route code for several variants (142 of the 221 routes share a code with another, each with its own name), so routes that could be confused show their type and trips a day in the list and in search, and a route's panel links to the others with its code. **Map against timetable:** the panel shows the published times. The map's bus agrees with them within 2.5 minutes at 90 % of stops (median 0), but 2.5 % of stop times (1,101 of 44,081, measured 2026-12-15) differ by more than 10 minutes, because the feed's times there would need more than 55 km/h and the build evens them out. The timeline marks any stop where the map's bus differs by 2 minutes or more ("On the map at 18:17"). **Playback:** Pause, 1×, 10× and 60× under the clock run the bus time faster from where it stands (the slider still jumps anywhere; Now goes back to real time). Buses stand still for 18 s of bus time at each stop: the feed gives one time per stop, so the wait is invented. At 60× frame rate is lower than at 1× (measured about 57 against 84 close to RTC Complex). **Plan a trip** (tab in the bus panel) opens the Directions panel by bus: pick a bus stop, a landmark or any place for both ends, get every bus from A to B door to door, and the timed journeys leaving from the time shown, direct first, then trips with one change at a shared stop (3 to 40 min to change). A landmark is joined to its nearest stops within 1.2 km by straight-line distance (75 m a minute); no footpaths are routed, and only the feed's stops are used. **Links and location:** the address follows the open route and stop (`?buses&route=B011&stop=RTC+Complex`; a route is its APSRTC code, with `~2`, `~3` where several routes share one; a stop is its name), and "Copy link" in either panel copies it. "Stops near me" and "My location" in the planner use the browser's location, once allowed, to pick the nearest stops by straight-line distance; the position stays in the browser. Deep link: `?buses`.
- **Bus numbers and stops from OpenStreetMap (no timetable):** APSRTC's open timetable uses internal route codes, and only 6 of its routes could be matched to a public number from OSM paths (since 2026-12-26, 56 carry one, from findmybus.live and the OSM wiki). Search (and the bus panel's route search) also finds the routes OpenStreetMap maps by the number on the bus: 38 directions under 28 numbers (28A, 28K, 222V, 211V, 900K, 38Y, 12D, 541, 69, 99 and others) plus one unnumbered route, and 181 named bus stops (RK Beach, Dwaraka bus stand, Seethammadhara, Andhra University, Jagadamba…). A route opens a slate route sheet and line with its stops in order and says plainly there are no times and no buses for it on the map; a stop opens a sheet with the timetabled stops within 900 m (straight line) and the mapped routes calling there. A number in neither source (for example 111V) gets a "No bus numbered …" line. Routes and stops are as volunteers mapped them (data of 2026-12-15) and may be out of date. `services/osmBuses.ts`, `MappedSheet.tsx`, `geo/mappedRouteLayer.ts`.
- **Elevation:** each landmark and place shows its height above sea level from the bundled Copernicus DEM, without an API call. Kailasagiri reads ≈173 m, which matches its published height.
- **On a phone** (under 768 px) cards are kept small so the map stays in view. The landmark card, bus route, stop and mapped-route sheets open 164 px tall with the essentials and expand to 62 % of the screen with a drag, a tap on the grip or "Show more" (`PhoneSheet.tsx`); they start compact every time they open. The bus panel opens as title, clock and search. A searched place's card folds its directions behind a button. While the bus panel, a place or a building card is open, the landmark strip is hidden.
- **Landmarks:**
  - 13 pins clamped to the terrain;
  - hover shows a tooltip; click flies there and opens a short card (photo, name, area) with tabs: Overview (key numbers, nearby), Story (history, culture, facts), Directions and Sources (coordinates, heights, references); Previous/Next, ←/→/Esc;
  - picking a category in the About section dims the pins that don't match and narrows the bottom strip; the chip in the strip clears it.
- **Morning / Sunset / Night:**
  - real sun positions over Vizag on 15 January 2026, at 09:00, 16:45 and 21:00 IST;
  - Night adds NASA city lights when ion is available;
  - at Night the sky and haze are lit by the moonlight and darkened to a deep slate, a little lighter at the horizon, so the far hills show as a skyline instead of vanishing into a black sky (decoration, not a model of the night sky);
  - at Night the buildings, trees and buses get a dim blue ambient light in place of the sky's own, which kept them near daytime brightness over the dark ground;
  - at Sunset the buildings and trees get a warm ambient light, so walls in shade read warm rather than blue-grey;
  - at Sunset the drawn map paints its water (sea, shallows, lakes) divided by the orange sunlight, so under that light it stays sea-coloured instead of olive; the land still takes the warm light. The map's tiles are repainted when the light changes colour, at the end of the 1.6 s transition (no cost per frame).
- **Tilt-shift lens:** below about 3.5 km the top and bottom of the view blur gradually, for a miniature-model look; at 1.2 km and below it is at full strength. It's a two-pass screen blur (no measurable frame cost in tests) and is off by default on low-power devices. Toggle it with the lens button on the control rail. Map markers (landmark pins, stop and route labels, bus dots, a searched place) are drawn after the blur, so they stay sharp anywhere in the frame.
- **About the builder** (`#builder`, after Attractions; linked from the footer): a profile header (square photo, name, role, GitHub and LinkedIn as labelled buttons, then Portfolio, Résumé and LeetCode), then bio, skills, experience and three projects, taken from raju-codes.me and the résumé (the résumé wins where they differ: B.Tech CSE, MVGR, 2026). The photo (`public/builder/raju.jpg`, 480 px square) is cropped from the portfolio's cover image; every photo on the portfolio is black and white. No phone number or email is shown.
- **Realistic look** (View menu; on by default on computers, off on phones, tablets and slow computers): plaster normal maps and reflecting window glass, sun shadows, water reflections of what is on screen, sun shafts, HDR glow from lit windows, motion blur, and steam on the mapped chimneys (decoration, not data).
- **Deep links:** `?landmark=<id>`, `?time=morning|sunset|night`, `?explore`.
- **Honest loading:** progress reflects real pending terrain, imagery and building tiles.
- **Lifecycle:** one viewer per mount, destroyed on unmount. The render loop pauses when the tab is hidden.

---

## 3. Architecture

```
src/
  services/                      provider-independent services (no Cesium)
    types.ts                     RoutingProvider, GeocodingProvider, ElevationProvider, ServiceError
    registry.ts                  picks the provider for each service from env config
    providers/openrouteservice.ts  ORS directions + Pelias search
    elevation/localDem.ts        bundled Copernicus DEM: sea-level and ellipsoidal heights
    quota.ts                     per-browser daily and per-minute caps, usage counters
    cache.ts                     localStorage response cache with TTL
    routeRunner.ts               runs a route request and writes the result to the store
  geo/                           the 3D engine (Cesium)
    config.ts                    keys, mode, catalogue of terrain/building/imagery sources (no Cesium import)
    sources/terrain.ts           Copernicus heightmap provider, Cesium World Terrain, relief map
    sources/buildings.ts         open-buildings tileset, Cesium OSM Buildings, styles
    sources/imagery.ts           Bing, Esri, Natural Earth, night lights
    engine.ts                    GeoEngine: staged loading, fallbacks, store sync, picking, teardown
    roadsLayer.ts, routeLayer.ts, placeMarker.ts, landmarkLayer.ts, overlays.ts
    camera.ts, lighting.ts
  components/ui/                 search, drawer, Directions, DataPanel, MapCards, rail, notices
  store/useCityStore.ts          Zustand: selection, sources, routing, place, picks, camera requests
public/data/                     open data built by scripts/data (see §4)
deploy/ors-proxy.worker.js       production proxy for openrouteservice
scripts/data/                    the data pipeline (Python)
```

**Swapping a provider:**
- The UI and the 3D engine only talk to the interfaces in `services/types.ts`.
- A new routing or geocoding service, such as a self-hosted openrouteservice, Valhalla or GraphHopper, is one file in `services/providers/` plus one line in `registry.ts`. Routes come back as plain `[lon, lat, height]` arrays, so the engine draws them the same way whatever the provider.
- Terrain, building and imagery sources are entries in the catalogue in `geo/config.ts`, each with a factory in `geo/sources/`.
- `engine.ts` asks for a source by id and falls back down a chain if it fails:
  - terrain: Cesium World Terrain → Copernicus → flat;
  - buildings: Cesium OSM Buildings → open buildings.

React state lives in Zustand. `GeoEngine` subscribes to the store and drives Cesium directly. `geo/config.ts` and `services/` import no Cesium, so the UI can read them without pulling Cesium into the main bundle.

---

## 4. The open data

Built once by the Python pipeline in [`scripts/data/`](scripts/data/README.md), which gives the order, commands and download links. Study area: 83.15–83.45 °E, 17.60–17.93 °N (it ended at 17.86 °N until 2026-12-15, when a strip of 13,128 buildings, 4,235 road ways, 660 land-use polygons and about 410,000 trees was added to the north to reach Sontyam, NSRIT and Anandapuram).

### Buildings: OpenStreetMap + Microsoft + Google footprints, OSM + Google heights

| Footprints | Count |
|---|---:|
| OpenStreetMap buildings (extract 2026-12-10T09:43Z; north strip 2026-12-15) | 40,037 |
| Microsoft footprints in the area (the release has none north of 17.862 °N) | 145,875 |
| of which overlap an OSM building by ≥ 20 % (dropped as duplicates) | 17,095 |
| Microsoft footprints added | 128,706 |
| Slivers under 12 m² dropped | 88 |
| Google Open Buildings v3 footprints in the area (confidence ≥ 0.70, ≥ 12 m²) | 344,048 |
| of which overlap an OSM or Microsoft building by ≥ 20 % (dropped) | 199,335 |
| of which Google's 2.5D raster reads under 2.5 m (dropped: sheds, slabs or false detections) | 70,747 |
| Google footprints added (2026-12-16) | 73,966 |
| **Total in the map** | **242,709** (6.1 × OSM alone) |

OSM is preserved untouched and is the primary source. Microsoft fills the large areas where OSM has no buildings mapped yet, and Google Open Buildings v3 fills what both leave empty. Before it was added, footprints covered only 4–7 % of the area Google's 2023 height raster sees as built north of 17.86 °N (Microsoft's release stops at 17.862 °N), 25 % between 17.83 and 17.86 °N and about 70 % in the city; Anandapuram village and much of Madhurawada were mostly empty. The Google footprints are machine-detected from 2022–23 imagery; their outlines are rectangles and blobs, not survey.

| Height source (first match wins) | Buildings | Share |
|---|---:|---:|
| OSM `height` tag | 39 | 0.02 % |
| OSM `building:levels` × 3.2 m | 878 | 0.5 % |
| Google Open Buildings 2.5D Temporal, 2023 (median of 4 m pixels in the footprint) | 201,656 | 83.1 % |
| Default 3 m (no data) | 40,136 | 16.5 % |

**How good are the Google heights?** I compared them with OSM where OSM has a value:

| Compared with | n | Median error | Mean absolute error | Correlation | Within 3 m |
|---|---:|---:|---:|---:|---:|
| OSM `building:levels` × 3.2 m | 796 | −1.2 m | 3.6 m | 0.85 | 58 % |
| OSM `height` | 40 | −0.3 m | 2.7 m | 0.68 | 68 % |

Google reads slightly low and is good to about a storey. That is far better than the flat default height that Cesium OSM Buildings shows for most of Vizag (66–89 % of buildings in the views measured). Resulting heights (2026-12-16): median 4.5 m, 90th percentile 9.0 m, 99th percentile 18.5 m, with 312 buildings over 30 m. On 2026-12-15 the Google raster was refetched for the whole area: the first one (x 733,000–757,500 m, UTM 44N) missed the western 5 km, so 24,152 buildings had been left at the 3 m default; 16,784 buildings now have a Google height (median change +2.5 m). The default share fell from 29.4 % to 23.8 % even though the new strip is 91 % default: its OpenStreetMap buildings are small (median 26 m² against 119 m²), mostly huts that Google's 4 m model doesn't see.

The buildings are served as a 3D Tiles tileset (Draco-compressed geometry) in two levels: big buildings from far away, everything close up. Each building carries its height, height source, footprint source and OSM id.

### Terrain: Copernicus DEM GLO-30

- 30 m, converted from EGM2008 to WGS84 ellipsoidal heights (the geoid is about −72 m here).
- Packed as two grids: the city at 1″ and the surrounding hills at 6″.
- In the app, the surface is flattened to sea level where OSM maps the sea, and where OSM maps water less than 4 m above sea level (harbour basins). GLO-30 is a surface model and reads ships, cranes and noise over water as ground.
- It is the default terrain in every mode. Cesium World Terrain (ion) remains selectable.
- Served as a Cesium heightmap terrain from `public/data/terrain/`, about 1.4 MB gzipped.
- The same grid gives every elevation in the app and draws the open relief map.

Compared with Cesium World Terrain at 440 points across the city: median difference 0.3 m, mean absolute 2.2 m; on land, median −1.6 m and mean absolute 3.1 m. Landmark checks:

| Landmark | Cesium World Terrain minus Copernicus |
|---|---:|
| RK Beach | −0.3 m |
| Kailasagiri summit (Copernicus: ≈174 m above sea level; published height 173 m) | +3.9 m |
| Dolphin's Nose | −3.9 m |
| Simhachalam | +5.1 m |
| Kambalakonda | +3.1 m |

Where the terrain varies by 1 m or more under a footprint (69,948 buildings, `public/data/buildings-pads.json`), the app levels the terrain under it to the building's base height and blends it back over 5 m (`src/geo/sources/pads.ts`), so walls are even; heights are guesses from the 30 m model. Trees within the blend zone can float or sink slightly, and roads are not levelled.
The open buildings sit correctly on either terrain. Walls extend 4 m below the estimated ground to absorb the difference, or down to the lowest terrain under the footprint on a slope.

### Roads: OpenStreetMap

All `highway` ways from motorways to footpaths: 30,292 ways, about 6,480 km (extract 2026-12-10T10:54Z, north strip 2026-12-15). They are simplified at 1.5 m and grouped into five classes: major 479 km, secondary 1,077 km, local 3,414 km, service 1,270 km, paths 245 km. They are stored as compact delta-encoded JSON in `public/data/roads/vizag-roads.json` (1.5 MB), each with flags for lanes, one-way, bridge and marked crossing, and painted into the drawn map (draped on the terrain over aerial imagery).

### Trees: OpenStreetMap land use and mapped trees

876,011 instanced low-poly trees (10 MB), built by `scripts/data/build_trees.py`. 1,867 are trees mapped individually in OSM, at their real positions. The rest are a stylised scatter: they show that an area is wooded, not where each tree stands. See `scripts/data/README.md` for densities and rules.

### Landmark models: OpenStreetMap outlines

`scripts/data/build_landmarks.py` measures each modelled object from its OSM outline (position, heading, length, width) and writes `public/data/landmarks/vizag-landmark-objects.json` (7 landmarks, 128 tanks, 12 cranes). `src/geo/landmarkModels.ts` builds the shapes from boxes, cylinders and ellipsoids. The Microsoft or OSM footprints that stood in for these objects (56 buildings) are hidden so the model and a block don't overlap.

---

## 5. Data sources, licences and attribution

| Data | Source | Licence / terms |
|---|---|---|
| Building footprints, roads, land use, trees, landmark coordinates, park and beach outlines | OpenStreetMap, extracted once via Overpass | © OpenStreetMap contributors, ODbL |
| Additional footprints | Microsoft Global ML Building Footprints; Google Open Buildings v3 | CDLA-Permissive-2.0; CC BY 4.0 / ODbL |
| Building heights | Google Open Buildings 2.5D Temporal v1 (2023) | CC BY 4.0 / ODbL |
| Terrain, elevations, relief map | Copernicus DEM GLO-30 | © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA |
| Routes, place search | openrouteservice (HeiGIT) | © openrouteservice.org by HeiGIT, map data © OpenStreetMap contributors. Shown under every result. |
| Optional imagery and terrain | Cesium ion (Bing Maps, Cesium World Terrain, Cesium OSM Buildings, NASA Black Marble) | Cesium ion terms, credited on screen |
| Optional imagery | Esri World Imagery via ArcGIS Location Platform | Esri terms, credited on screen |
| Offline imagery | Natural Earth II (bundled with CesiumJS) | Public domain |
| Bus timetables and stops | [reclaim.city APSRTC GTFS](https://github.com/reclaimchennai/apsrtc), collected from APSRTC’s Live Track app; paths and route numbers checked against OpenStreetMap | ODbL 1.0; the derived file in `public/data/buses/` is offered under ODbL too |
| Ground cover (hills, fields, grass) where OpenStreetMap maps no land use | ESA WorldCover 2021 v200 (10 m, read once, cut down and masked by `scripts/data/build_cover.py`) | CC BY 4.0: © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. Shown in the map credits. |
| Facts | Wikipedia, Wikidata, Indian Navy, Ministry of Commerce SEZ notifications, DGLL, Incredible India, APTDC, Visakhapatnam Port Authority (see each landmark's Sources) | Cited per fact |
| Photos | Wikimedia Commons | CC BY / CC BY-SA. Author and licence are shown on every photo. |

Attribution appears in three places:
- Cesium's credit line at the bottom right, which is always visible;
- the footer;
- the Map data panel, which lists every source in use.

---

## 6. Third-party services: evaluation

Every service below was checked on 2026-12-10 for:
- free allowance;
- whether billing details or a card are required;
- key handling;
- terms that limit integration;
- coverage of Visakhapatnam.

| Service | Free allowance | Card / billing | Vizag coverage | Decision |
|---|---|---|---|---|
| **Google Maps Platform** (Map Tiles, Photorealistic 3D, Places, Geocoding, Routes, Elevation) | Monthly free calls per SKU (e.g. 10k Essentials, 1k Photorealistic 3D, 5k Elevation) | Billing account required | **No photorealistic 3D for India** in Google's coverage table | **Not used.** The terms (§3.2.3(e), "No Use With Non-Google Maps") forbid showing Places, Geocoding or Routes results on a non-Google map such as this Cesium scene. The Elevation API terms forbid building terrain models from it. 2D tiles add nothing over Bing or Esri here. |
| **Google Open Buildings 2.5D Temporal** (dataset, not an API) | Free download, no key | None | Yes, India | **Used** for building heights. |
| **Google Open Buildings v3** (dataset, not an API) | Free download, no key | None | Yes, India | **Used** for footprints where OSM and Microsoft have none. |
| **openrouteservice** (HeiGIT) | Standard plan: directions 2,000/day and 40/minute. Geocoding has a separate daily quota, shown on your dashboard. | No card | Global OSM, good in Vizag | **Used** for routing and place search, through a proxy. Commercial use needs HeiGIT's approval. The old `api.openrouteservice.org` host is deprecated, so this app uses `api.heigit.org`. |
| **reclaim.city APSRTC feed** (dataset, checked 2026-12-11) | Free download from GitHub, no key | None | Yes | **Used** for scheduled buses. Unofficial: collected from APSRTC’s Live Track app, and APSRTC’s own terms for that data are unclear. Its live GTFS-Realtime feed is used for live positions since 2026-12-16 (see "Live buses"); it is unofficial and may stop. |
| **Microsoft Global ML Building Footprints** | Free download | None | Yes (no heights for India) | **Used** for footprints. |
| **Copernicus DEM GLO-30** | Free download (AWS open data) | None | Yes | **Used** for terrain. |
| **Cesium ion** | Community plan, free with usage limits (see cesium.com/pricing) | No card | Bing imagery and World Terrain cover Vizag. OSM Buildings covers it with default heights. | **Optional.** Kept for aerial imagery and comparison. |
| **ArcGIS Location Platform** | 2M basemap tiles a month | Stops at the free tier unless pay-as-you-go is switched on. Card requirement could not be confirmed without signing up. | Esri World Imagery covers Vizag | **Optional** aerial imagery. |
| Open-Meteo / OpenTopoData elevation APIs | Free, rate-limited | None | Yes (GLO-90 / SRTM) | **Not used.** Lower resolution than the bundled 30 m DEM. Open-Meteo's free tier is non-commercial only. |
| EOX Sentinel-2 cloudless | Free | None | Yes | **Not used.** CC BY-NC-SA, non-commercial only. |
| GlobalBuildingAtlas (heights) | Free download | None | Yes | **Not used.** CC BY-NC. |

### Quotas, budgets and monitoring

A free allowance does not by itself stop charges. Each service needs its own checks:

- **openrouteservice:**
  - the Standard plan has no billing, so it can't charge; over quota it returns HTTP 429, which the app reports as "daily limit reached";
  - in front of that, three caps apply:
    - the proxy's global daily caps (dev proxy or Worker; `ORS_DAILY_LIMIT_*`);
    - a per-browser daily cap (`VITE_ORS_CLIENT_DAILY_LIMIT`, default 200);
    - per-minute limits;
  - routes are cached for 24 hours and searches for 7 days;
  - geocoding runs on Enter or click, or once after a pause in typing when the local place index has fewer than 3 answers, never on each keystroke;
  - remaining quota is shown in the HeiGIT dashboard.
- **Cesium ion:**
  - the Community plan has no card attached;
  - watch usage on the ion dashboard;
  - restrict the token to your domain.
- **ArcGIS:**
  - leave pay-as-you-go **off**, so the service stops at the free tier instead of billing;
  - if you do switch it on, set a budget alert in the ArcGIS Location Platform dashboard;
  - scope the key to basemaps and your referrer.
- **Google Cloud:** not used, so there is no billing account to protect.
- **In the app:** the Map data panel shows the active providers and today's request counts. In development it also shows the dev proxy's global counts.

---

## 7. Landmark coordinates

Every landmark stores `[lon, lat]`, the OSM element it came from, and an access date (2026-12-10). Polygon features use the polygon's centroid.

| id | Landmark | lon, lat | Source |
|---|---|---|---|
| rk-beach | Ramakrishna Beach | 83.31936, 17.71132 | OSM way 63133082 |
| ins-kursura | INS Kursura Submarine Museum | 83.33013, 17.71728 | OSM way 170618228 |
| tu-142 | TU-142 Aircraft Museum | 83.32993, 17.71817 | OSM way 635586146 |
| victory-at-sea | Victory at Sea memorial | 83.33210, 17.71864 | OSM way 224491094 |
| kailasagiri | Kailasagiri | 83.34177, 17.74926 | OSM way 63130714 |
| tenneti-park | Tenneti Park | 83.34981, 17.74769 | OSM way 1058239064 |
| rushikonda | Rushikonda Beach | 83.38548, 17.78100 | OSM way 562030077 |
| it-sez | IT SEZ, Hill No. 3, Madhurawada | 83.38810, 17.81121 | OSM node 13586469143 |
| dolphins-nose | Dolphin's Nose lighthouse | 83.29273, 17.67646 | OSM node 1054461946 (agrees with DGLL's 17°40.5′N 83°17.7′E) |
| yarada | Yarada Beach | 83.26615, 17.65420 | OSM way 1528782011 |
| vizag-port | Visakhapatnam Port | 83.28497, 17.70136 | OSM relation 14721813 (a point on the quay east of the inner harbour channel; the area's centre fell in the water) |
| simhachalam | Simhachalam temple | 83.25052, 17.76633 | OSM way 397989468 |
| kambalakonda | Kambalakonda Eco Park / Wildlife Sanctuary | 83.33793, 17.77537 | Eco Park, OSM way 1583758813; checked to lie inside sanctuary relation 9332867 |

---

## 8. Known limitations

- **Heights are estimates for most buildings.**
  - Google's 2.5D heights are model output from satellite imagery, good to about a storey (mean absolute error 2.7–3.6 m against OSM).
  - 16.5 % of buildings have no height source and use 3 m (mostly small huts, many in the northern strip).
  - Microsoft's footprint release has no buildings north of 17.862 °N, so there the buildings are OpenStreetMap's and Google Open Buildings v3's. 70,747 v3 footprints that Google's 2.5D raster reads under 2.5 m are left out (decided 2026-12-16), so some real low buildings are missing.
  - Roofs are flat.
  - Adding `building:levels` or `height` in OpenStreetMap, then re-running the pipeline, improves them.
- **Microsoft footprints are machine-detected.**
  - Some are merged blocks of terraced houses, and a few are false positives.
  - Where OSM and Microsoft disagree, OSM wins.
- **Copernicus GLO-30 is a surface model** (it includes trees and some buildings), sampled at 30 m, so small features and cliffs are smoothed. A building's base is the median of the terrain under its footprint (the terrain the app draws), and its roof is flat at base + height. On a steep slope the terrain under the footprint is levelled to that base (pads), so the roof is no longer buried and walls are even; the cost is a small ramp of changed ground around the building.
- **The model map is drawn, not photographed.** Since 2026-12-10 the default base is a drawn "model map": the OSM coastline and land use over Copernicus hill shading, drawn in the browser so it is sharp at every zoom. Its detail is only as good as OSM's land-use mapping in Vizag, which is patchy outside the centre. Buildings are coloured by use: from their own OSM tags (5 %) or the land use around them (41 %); the rest (54 %) are a neutral cream. Bing aerial imagery is still in the Map data panel.
- **Most trees are decoration on real land use.** Apart from the 918 trees mapped in OSM, tree positions are a scatter inside mapped woods, scrub, parks and the Kambalakonda sanctuary. Densities are chosen for the look, not measured.
- **The data is a snapshot:** OSM from 2026-12-10, Google heights from June 2023, the Microsoft release in the index at download time. Re-run the pipeline to refresh it.
- **Most bus positions are not guaranteed live.** Buses without a fresh GPS report are drawn from the timetable.
  - There, a late or cancelled bus still shows on time.
  - The feed has a single “daily” calendar, so services that skip some days show every day.
  - Only routes the feed classes as City are included, and a trip that leaves the map is cut at the edge.
  - Between stops, positions are interpolated; where the timetable implies an impossible speed, the stretch is evened out, and trips impossible over their whole length are left out.
  - Public route numbers (28A, 6A, 500…) are known for 56 of the 221 timetabled routes (findmybus.live and the OpenStreetMap wiki, matched by APSRTC code and route name, `scripts/data/apply_route_numbers.py`); the others show APSRTC's code in lists and where the bus is going on its map label.
- **Routing and place search depend on openrouteservice's OpenStreetMap data.** Routes and search results are only as complete as OSM is in Vizag; if a request fails, the error appears in the panel. Commercial use of openrouteservice needs HeiGIT's approval.
- **No photorealistic 3D city mesh exists for Vizag** from any free source. Google Photorealistic 3D Tiles, which Cesium ion also offers, don't cover India.
- **Landmark models are stylised.** Positions, headings and footprint sizes come from OSM outlines, but the shapes are simple solids, not surveyed models. The statue's height (12.2 m, "40 ft") is from the national tourism portal; the lighthouse uses its OSM levels × 3.2 m. Crane heights, the conveyor gallery (9 m) and trestle spacing are estimated. Tank heights come from Google 2.5D heights or the building under them; 44 of 328 are estimated from their diameter. Three chimney heights come from Google 2.5D heights (64.2, 35.4, 41.0 m), one is estimated (45 m). No licensed detailed models were found; see §9.
- **"Best time to visit" is "Not verified"** for every landmark. No authoritative source was found, and it is not invented.
- **IT SEZ has no photo.** No freely licensed photograph exists on Commons.
- **Sources disagree on two facts**, and the app shows both:
  - Dolphin's Nose lighthouse range: DGLL gives 32 nmi (≈59 km); Wikipedia gives 64 km.
  - Kambalakonda: the year the sanctuary was notified varies; the *Indian Forester* paper gives 2002.
- **Eval mode** shows Cesium's long "default access token" credit line. It disappears with your own token.

---

## 9. Adding a licensed 3D model later

1. Get a glTF/GLB with a licence that allows web redistribution (CC BY or CC0, or your own). Record the author, licence and URL.
2. Put it in `public/models/<id>.glb`.
3. Load it with `Model.fromGltfAsync({ url, modelMatrix: Transforms.headingPitchRollToFixedFrame(position, hpr) })` at the landmark's `location` and sampled terrain height (`LandmarkLayer.heightOf(id)`).
4. Add its attribution to the landmark's `sources` and to the footer.

---

## 10. Verification

Checked in headless Chrome against the dev server and the production build:

- **Open-data mode (no keys):**
  - terrain, open buildings and the relief map load in about 11 s;
  - pins sit on the terrain;
  - Kailasagiri reads ≈173 m above sea level;
  - no console errors.
- **Cesium ion mode:**
  - the open buildings line up with Bing aerial imagery;
  - the height-source colours and legend work;
  - clicking a building shows its card.
- **Map data panel:**
  - live switching of terrain, buildings (open buildings and Cesium OSM Buildings) and imagery;
  - unavailable sources are disabled with the reason.
- **Routes and place search (live openrouteservice, 2026-12-10):**
  - RK Beach → Kailasagiri: walk 7.4 km, 1 h 29 min, ↑274 m; cycle 9.6 km; drive 9.8 km, 14 min, by the ghat road. All end at 172 m, matching the hilltop;
  - responses match the expected shapes: GeoJSON `[lon, lat, ele]` coordinates, `summary`, `ascent`/`descent`; Pelias `geometry` and `properties.label`;
  - search: "Jagadamba" → 17.712 °N, 83.302 °E; "Siripuram" → 17.724 °N, 83.317 °E;
  - the dev proxy counts calls against its daily cap (`/api/ors/_usage`).
- **Layout and behaviour:**
  - the 390 × 844 mobile layout;
  - landmarks, drawer, filter, keyboard, time presets;
  - the production build with Cesium in its own lazy chunk.
