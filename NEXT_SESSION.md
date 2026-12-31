# Handoff: next session

Updated 2026-12-31 (the Sarvam hackathon closed on the night of Dec 29). Read this first, then `README.md` (architecture, data, services, Vercel) and `scripts/data/README.md` (data pipeline).

## Prompt for the next chat (paste this)

```
Continue Vizag 3D (c:\New projects\personal projects\VizagCity), my solo entry in the Sarvam AI
Year-End Hackathon (closed on the night of Dec 29, 2026; repo github.com/23335a0504raju/vizag3d-sarvam, live at
https://vizag3d-sarvam.vercel.app). Read NEXT_SESSION.md first: "Session 2026-12-31", "Rules to
keep", "GitHub", "How to test", "Test notes". Then README.md.

CONFIRMED BY ME (Dec 31; don't ask again): the map and voice questions work on my phone and my sister's, the side
buttons work, the live buses look right, the Telugu and Hindi voices sound natural.

WHERE IT STANDS (2026-12-31)
- The contest is behind us (my words, Dec 31): work and push normally.
- Last work: "Session 2026-12-31": the Realistic look (View menu; on by default on computers, off on phones), street level at night no longer black.
- Not known to be checked: iPhone Safari (the phone models were not given).
- Watch: one live voice answer took 20 s on Dec 31 (speech-to-text 11 s of it), right after a deploy; 11 s earlier that day.
- The live bus feed (reclaim.city) is unofficial and can stop.

HOW TO PRESENT IT
- Do not claim it beats Google Maps, or that it is the only app with live buses (APSRTC has its own
  Live Track app). Whether Google Maps shows live city buses in Vizag is not known.
- The point: a person in Vizag asks by voice in Telugu, Hindi or English and hears the answer in that
  language, and the guide moves the map. Lead the video with the Telugu voice question.

DO, IN ORDER
1. Nothing is reported broken. Ask me what I want next; the open items further down are optional.
No new features unless I ask.

HOW TO WORK
- Work through these without waiting for my approval. For each code change: build, test desktop
  1440x900 and phone 390x844, run the UI audit and rail check, commit, push, check the live site,
  report briefly in simple words.
- Nothing that works may break: guide, directions, Listen, tour, street level, buses, live arrivals,
  shared links, hiding/showing the bottom landmark names.
- Keep a speed change only if it is measured faster, back to back in both orders, and looks the same.
- Push only from 23335a0504raju: switch, verify, `git push hackathon main`, switch back to
  rajuspotmies. If the switch fails, do not push.
- Never touch my dev server on 5173. Never read, print or commit .env.local. Use Sarvam sparingly.
  No Google Maps Platform, no scraping, licensed data only. Do not spawn agents unless I ask.
- Test server: VITE_CESIUM_ION_TOKEN=" " npx vite --port 5195 --strictPort --bypass-lock (stopped
  now). Scripts are in .data-work/test-scripts; run slow ones in parts side by side, 4 at most.
```

## Test notes

FILES TO KNOW
- src/utils/fetchWithTimeout.ts: fetchData (downloads that stall), askServer (server calls: limit and
  one retry). Limits per Sarvam call: LIMIT in src/services/sarvam.ts.
- src/geo/shaderWarmup.ts: patches Cesium's DrawCommand.execute so shaders compile in the
  background. Trap: every finished shader must be collected, or loading waits 25 s.
- src/utils/: breathe.ts (long jobs in slices), device.ts (lowPower), fonts.ts (map waits up to 4 s
  for its fonts), prefetch.ts (early downloads with retry).
- src/components/sections/BelowTheMap.tsx: lower page, loaded when scrolled near.
- scripts/data/split_pads.py: makes buildings-pads-large.json; run it after build_pads.py.

TESTING (scripts in .data-work/test-scripts, git-ignored)
- Test server: VITE_CESIUM_ION_TOKEN=" " npx vite --port 5195 --strictPort --bypass-lock (restart
  it after editing the store). All test servers from last time are stopped.
- Run slow scripts in parts side by side, 4 browsers at most.
- UI: audit2.mjs desk|phone 1/2 and 2/2 (halves side by side), rail.mjs desk|phone, dir.mjs desktop|phone, leaveat.mjs, stopname.mjs,
  early.mjs desktop|phone (things opened before the map is ready).
- Known and fine: the audit's phone flag "world / A" (Cesium logo), and rail.mjs printing
  "Escape leaves Cinematic tour -> true".
- Guide: battery.mjs battery.json desktop|phone [ids] (31 questions, 4 parts; keep te-return after
  te-gaj-rk and hi-return after hi-gaj-rk); live-guide.mjs for the live site.
- Speed: vite build to a scratch folder, `serve.mjs <dir> <port>`, then
  `perf-prod.mjs <url> phone|desktop out.json`. This computer's speed drifts up to 2x, so only
  compare two builds back to back. Look: same.mjs <oldUrl> <newUrl>.
- Loading hangs: `ground5.mjs <url> <rounds>` on a local build must say "slow 0". On the live site
  use livenet.mjs <url> <rounds>, because ground5's 14 s limit is too short for real downloads.
- Demo on the live site: demo-live.mjs voice|guide|walk|listen (listen alone). Stalls, on a production
  build: stall.mjs <dir> <port> (downloads), stallsarvam.mjs <dir> <port> desktop|phone [cases] (no credit used).
- After a push: `live-check.mjs <text>`, where the text survives minifying (a file name or
  attribute, not a function name).
- Puppeteer request interception can lose a worker file and leave the ground black. That is the
  test, not the app.
- Two builds compared: `ab.sh <dirA> <dirB> [phone|desktop]`, then again the other way round. Picture at rest on a slow
  phone: `restlook.mjs <url> <name>`. Tree tiles: `trees.mjs`. Live arrivals: `live-eta.mjs desktop|phone [ask]`.

## Session 2026-12-31, later: the Realistic look (asked for: PBR materials and a list of 11 effects)

- View menu > Realistic look, or ask the guide. `src/geo/realistic.ts` turns it on and off.
- **On by default on computers, off on phones (the user asked, Dec 31).** `realisticAtStart` in utils/device.ts: also off on tablets and on
  computers with 4 cores or 4 GB or less. Not remembered between visits. Test: `default.mjs desk weak phone sideways tablet`.
  Old build against new, back to back in both orders, desktop: city shown after 6.5/7.1 s and 7.5/7.4 s; frame rates within drift.
- Normal maps (walls), PBR glass and walls: `facadeShader(true)` in sources/buildings.ts, textures in realMaterials.ts.
  Alpha maps: tree crown edges (within 250-500 m) and steam. Shadows: 1.6 km, none at night. Image-based light: Cesium's sky map.
  Emissive windows with HDR bloom (own bright pass, sky left out). Water reflections, sun shafts, motion blur: one pass, screenLight.ts.
  GPU particles: steamLayer.ts, on the 4 mapped chimneys; decoration, not data. Clear coat: the buses, in both looks.
- Limits: reflections mirror only what is on screen; landmark models get shadows but no new materials; no motion blur with reduced motion.
- Traps: `czm_windowToEyeCoordinates` wants the raw depth, not czm_readDepth. In HDR a negative brightnessShift gives pure black
  (lighting.ts lowers the light instead). MSAA is swapped for FXAA while it is on, or the speed halves.
- **Street level's ground was black at night, in the plain look too:** the ground haze must be off below the ellipsoid, and that check
  did not run at street level (`matchAtmosphere`, camera.ts).
- Speed on this computer, morning, off then on (fps, two readings each): desktop towers 34/34 and 31/25, harbour 49/39 and 35/37, city
  69/77 and 67/69; phone size towers 115/142 and 74/101, harbour 158/137 and 98/77, city 129/161 and 61/110. Not tried on a real phone.
- Tests: `real.mjs shots|fps <views> <times> desk|phone`, `realstreet.mjs plain|real <time>`, `realoff.mjs desk|phone [time]` (nothing left
  behind after switching off), `realbus2.mjs plain|real [time]`, `blur.mjs`.

## Session 2026-12-31: live site checked, then leftovers fixed

- Passed on the live site before the changes: page load on a phone size, no failed requests; `bot.mjs` desk and phone; one Telugu question by
  voice (heard right, bus 99 with bus 1T after it; the answer came 11 s after the mic tap and was spoken in about 26 s);
  `whereami.mjs` near and denied; `walkstreet-live.mjs` at desktop size (Walk shows the whole route). The bus feed was live.
- **ATM answers:** banks were called ATMs ("The nearest ATM is HSBC BPO"). OSM has 10 ATMs and 298 banks here: banks are still
  listed, but called banks, and offices (`BANK_OFFICE` in guide.ts) are left out.
- **Bus answers shorter:** `plan_bus_trip` gives the model times for the first bus only (`first_bus`, `other_buses`); asked about
  another, it calls again with `bus` ("1T ...?"). Telling it to be brief did not work while it had the times. The other bus is
  no longer said to be "for the way back".
- **A page opened during a deploy** (its script or stylesheet gone) reloads itself up to 3 times, then says so (inline script in
  index.html). The sections below the map failing to download no longer blank the whole page (App.tsx).
  Test: `stale.mjs <build dir> <port> [case,...]`, 8 cases.
- Battery has 35 questions now (`te-1t` after te-gaj-rk, `en-atm`, `te-atm`).
- `walkstreet-live.mjs` needs `desk|phone` as its first argument; without it, it runs at desktop size.

## Session 2026-12-29: Walk's blank, sea-coloured screen fixed

- Cause: with street level on, anything that flew the camera (Directions, Walk, my location, a landmark) was pulled down to
  eye height where the flight ended. The route from Kancharapalem to Siripuram is framed from over the bay: only sea.
  Now every flight, the tour and a followed bus leave street level first (`dropStreet`, camera.ts).
- The same cause stopped the tour at once when it was started from street level.
- Street level looks up to 4 km for a road when there is none within 250 m (on a phone the middle of the screen was the harbour).
- "Where am I" passed on the live site (`whereami.mjs exact`). Test: `walkstreet.mjs desk|phone streetfirst,walkfirst,dirfromstreet,mefromstreet,tourfromstreet,busfollow,stay,esc`.
- dir.mjs `swap` on a phone fails right after `search`: the button is inside the folded sheet (the test, not the app).

- **The guide is a robot now (the user could not recognise it or its mic).** GuideBot.tsx: on the opening screen it pops up large,
  waves and greets, then flies to its corner (after about 4 s, or at once on Explore; a tap opens the guide; skipped by links into the
  map and reduced motion). There it floats with an "Ask me" tag, and a ring pulses until the guide is first opened. In the chat a solid
  coral microphone ("Tap to speak" / "Tap to stop", `MicButton` in GuidePanel.tsx) replaced the liquid orb (VoiceOrb.tsx removed).
  Test: `bot.mjs desk|phone [url]` (no Sarvam credit).
- The floating took about 7 % of a slow phone's frames while the map turned, so there it holds still while the view moves
  (`holdStill`, frameCost.ts). Measured in one page, on and off in turn: `botcost.mjs <url>`; now no difference.

## Session 2026-12-28 night: trip on the map, "where am I"

- Trip plan days are drawn on the map (`tripRoute.ts`, `tripLayer.ts`). Tests: `tripmap.mjs <w> <h> [phone]`, `trip-live.mjs`.
- The guide finds the person itself (`askLocation` in myLocation.ts, tool `where_am_i`): area, road, nearest place, bus stop.
  Worse than 150 m (a computer without GPS): the area only, said to be approximate. Test: `whereami.mjs exact|rough|denied|near|outside [url]`.

## Session 2026-12-28 evening: ready to submit

- **Deadline, from the official FAQ (sarvam.ai/year-end-hackathon/faq):** 12 AM IST on Dec 30, the midnight between Dec 29 and
  30. The final form is shared on Discord; the site's update form is only for leaderboard points (10% of the score).
  Judges ask: does it work, Sarvam depth, usefulness, originality, polish. One track per entry; Open Initiative fits.
- `tidyAnswer` (guideText.ts) drops a sentence about the answer itself and spells Gajuwaka right in Telugu.
- New test: `nad-live.mjs desktop|phone` (the live arrival step on the live site); battery has `te-night`.
- During a deploy the CDN can serve the old page while its script is already gone (404): that visit never loads; a
  reload fixes it. Seen once by live-check.mjs, which passed when run again. (Since 2026-12-31 the page reloads itself.)

## Session 2026-12-28: demo rehearsed on the live site

- **Bus answers were spoken for 28 s; now about 20.** `plan_bus_trip`'s note asks for two short sentences (first bus, where
  to board, one time, the ride; then one other direct bus). When the first bus stops short of the place, `firstWalk`
  tells the model to say the walk: asked in general it left it out 2 times in 3. No place names in such notes: they came
  out in English letters in Telugu answers. Distances go to the model rounded (`metresText`: "1494 metres" was read out).
- **A stalled download no longer leaves the guide thinking for good** (seen live: no answer in 45 s; even the favicon took
  19 s then). Bus, place, timetable, narration and landmark-model files use `fetchData` (`utils/fetchWithTimeout.ts`: 5 s
  without a byte, then again, 4 times). `stall.mjs` hangs the first request of each: guide answers in 11.5 s, Listen in 5 s.
- **Calls to `/api/sarvam` have a time limit and one retry** (`askServer` in `utils/fetchWithTimeout.ts`; limits in `LIMIT`,
  services/sarvam.ts: guide 12 s, speech-to-text 20 s, translate 15 s, live narration 40 s, transliterate 6 s; trip plan
  25 s, asked again by makeTripPlan). After that: "The guide is taking too long to answer. Please try again." A streamed
  voice silent for 7 s (`playClip(url, stallS)`) is fetched whole, once. The guide's live-bus reading stops at 22 s a try.
  Test: `stallsarvam.mjs <dir> <port> desktop|phone [case,...]` on a production build, own mock server, no credit used:
  9 cases (hangs once, mid-answer, for good, New conversation, voice, mic, trip, directions Listen). Run `mic` alone.
- Same day, after it: battery 31/31 (slowest answer 5 s), audit and rail check clean.
- **My sister's bug: phone lag, and the map not shown properly.** Once a phone was judged slow, the map stayed at 0.85x
  CSS pixels for good, scaled up as hard blocks (Cesium sets `image-rendering: pixelated`): jagged names and buildings even
  at rest. Now the lower steps are for moving only (`sharpenIfFast`), a view at rest is drawn at 1.5x, and scaling is
  smooth. Speed: ground tiles are painted one at a time with pauses while the view moves on a slow phone
  (`drawnMap.ts`, `viewMoving` in frameCost.ts); the 437 tree cells are grouped (`scripts/data/group_trees.py`, run it
  after `build_trees.py`; `trees.mjs`: same tiles drawn). Emulated phone (4x slower CPU), old -> new back to back:
  landmark tap 9.8 -> 14.3 fps, pan 19 -> 24, pan again 26 -> 30, orbit 27 -> 33; buses on unchanged (13 -> 12). The
  computer drifted a lot that evening (the same old build panned at 5, 9 and 19 fps). `ab.sh <dirA> <dirB>` compares two
  builds; `restlook.mjs <url> <name>` shows the picture at rest. The rest of the cost is JavaScript in Cesium's frame.
- **Live buses checked and extended.** The feed was live again: 173 buses in the map, every one on a known trip, typical
  position 48 s old and 8 m from its own route (88 % within 100 m), none moving impossibly fast. Our timetable is the newest
  published (feed 202611111411: same 6,459 trips). Added from the same source: TripUpdates (api/live.js `arrivals`, fields
  `late` and `eta` by stop_sequence; `arrivals`, `arrivalNear`, `lateText` in liveBuses.ts; `liveArrival` in abBuses.ts),
  shown in LiveBusCard, LiveList, AbList and the guide; the Stree Shakti line in RouteSheet and the guide.
  `build_live_routes.py` now writes each stop's stop_sequence. The guide asks again when a Telugu or Hindi answer holds
  whole English words (`englishWords`). Tests: `live-eta.mjs desktop|phone [ask]`.
  Looked at and not used: other Vizag bus apps on GitHub (same reclaim.city source), Neo2308/apsrtc-gtfs (December 2025, has
  fares, older; no licence seen), no official APSRTC API found, no published city fare table found.
- Final check on the live site after that push: all demo steps work; DEMO_SCRIPT.md's numbers still hold. Run demo-live.mjs `listen` alone:
  four at once fill the connection and the story starts late. Tests go faster side by side: audit in halves, battery in 4 parts (ids).
- dir.mjs: `landmark` on a phone fails after `search` (the folded sheet hides the From box the script types in); run it alone.
- The "Drag to orbit" hint showed through the Directions panel's title: it now goes for good once a panel opens.
- DEMO_SCRIPT.md retimed from measured speaking times; new order: Telugu bus by voice, "bus back?", Hindi walk, night.
- Battery: 29/31, the two failures were the test's own patterns (fixed), then both passed. Tests can now run in halves.

## Session 2026-12-27: directions done (pieces 1-5)

`e1ba0d2` A/B pins; `ddbbcf8` the directions panel (DirectionsPanel.tsx, services/dirEnds.ts, store `directions`,
`openDirections`, `closeDirections`). From/To, swap, Bus · Walk · Cycle · Drive with times. Bus: every bus A to B ranked
by arrival, door to door, the first drawn, dashed walks; Walk/Cycle/Drive: ORS route in blue (walk dotted). Ways in: the
guide (plan_bus_trip, live_buses near+via, get_directions), top search "X to Y [by car/walk]", place card and landmark
"Directions / Start here", rail button, bus panel's Plan a trip (PlanTab removed; the store's busPlan is gone). Phone:
peek with the tabs (72% map), half, full; hidden under the guide or a card. Desktop beside the guide: compact.
- Map visible: desktop 69% (bus) / 80% (road); with the guide 69%; phone peek 72%, half 44%.
- **Vercel:** Walk/Cycle/Drive need `VITE_ORS_BASE_URL=/api/ors` and `ORS_API_KEY` set by the user; without them the tabs
  show a straight-line guess and say so.
- Fixed after (`7964edd`): the half sheet reframes the map; a place with a same-named stop nearby becomes the stop
  ("Urvasi"); Seethammadhara finds the suburb; "Beach Road" means RK Beach.
- `control_app` (guide drives the app): light, tour, street level, Control Room, Discover, buses, layers, reset, zoom,
  my location, directions, close panels. Rail audit: every option works on desktop and phone (rail.mjs).
- UI list item 3 ("options that don't work"): the audit found none broken; ask the user which ones they meant.
- Test scripts: scratchpad of session 173611170998 (dir.mjs flows, guide.mjs real model, guide-mock.mjs with a trace).
- **The user's link for 3D objects** (if models are needed): https://midi-garment-d51.notion.site/Build-Your-Own-3D-Room-From-100-000-Free-3D-Objects-5cf13d90aa8f8398a8168135db73711b
  Check each object's licence and attribution before using any (Rules to keep).
- Later the same day: `cef2ce4` trip plans checked on the map (tripPlan.ts `tidyDays`: moves and swaps between days
  until no change shortens the plan's spread by 1.5 km; a real 3-day plan had Rushikonda with Dolphin's Nose and Yarada,
  now north and south are separate days). `145dde4` directions **Listen** (spokenWay.ts builds the words from the
  timetable or the ORS route; ListenWay.tsx translates with Sarvam Translate and streams Bulbul; same language choice as
  landmark Listen). Tested te/hi/en on desktop and phone (listen.mjs). README table and DEMO_SCRIPT step 5 updated
  (the guide runs the app; optional directions Listen).
- Then: `ab461b9` phone overlaps from the audit (directions and the Control Room hide under Map data, the bus panel
  under the guide, the guide button moves up over the trip plan); `3dc8818` directions links
  (`?from=Name~lon,lat&to=…&by=walk`, DirLinks.tsx; My location never written; Copy link in the panel).
  Audit now has directions states 22-27 (scratchpad 173611170998 `audit2.mjs`): desktop and phone clean, the only
  flag left is the Cesium ion logo under phone sheets (was so before). Rail check clean on both.
- Then: `e4591a5` the trip plan comes back on a phone when the story card it stepped aside for closes; guide
  `read_story` tool (GuideStory.tsx): "కైలాసగిరి కథ వినిపించు" plays the pre-made narration in the answer, the reply is
  shown but not spoken, and the tool result tells the model to reply in one sentence (Hindi retold facts otherwise).
  Tested te/hi/en with the real model, plus a bus/walk/Hindi regression (right tools).
- Then: live site checked 2026-12-27 (vizag3d-sarvam.vercel.app): latest bundle served, **ORS works in production**
  (the user set `VITE_ORS_BASE_URL`; walk link drew 7.4 km), no errors. Cold first visit 62-76 s from this machine:
  12 MB at ~0.2-0.35 MB/s from Vercel (0.76 MB/s from Cloudflare's speed test), so mostly this connection; biggest files
  buildings-pads.json 1.5 MB, terrain core.bin 1.4 MB, CesiumCityViewer js 1.1 MB (all compressed, CDN HIT).
  `259faa8` the guide button's box (as wide as the reply bubble) covered the strip's last names on desktop: only the
  bubble and button take clicks now. Phone directions peek: Listen in the header (language last picked).
- Then: real-model battery of 12 (q10.json) + retests (q11, q12), te/hi/en. Fixed: (1) "bus from Gajuwaka to
  Hyderabad" planned to "Hyderabad Irani Chai": far cities (OUTSIDE in guide.ts) are not looked up and the tool says
  "outside Visakhapatnam, try a long-distance bus or train"; (2) the answer led with bus 99, the map drew 411V:
  drawNamedBus draws the first offered bus the answer names, and the tool no longer tells the model which bus is drawn;
  (3) weather and news made it call control_app (round 0 must call a tool; at night that would switch the light):
  new `cannot_answer` tool. **api/sarvam.js tool cap raised 12 -> 16** (13 tools now; the proxy said "Bad
  conversation"). Follow-ups ("there", "from there") resolve to the last place correctly.
- Then `2b90d61`: far cities matched loosely (Telugu/Hindi come back as "haidaraabaad", "dillii"), also in the
  search box ("Gajuwaka to Hyderabad" -> notice, To left empty) and the directions boxes; `firstNamed` (bus names as
  whole words, not times/minutes/km, Telugu endings like "28లో" allowed) tested on 10 cases (scratchpad named.mjs).
  First-visit size left as is: pads must load before the terrain, and prefetch.ts loads it behind the landing page.
- Then: control_app `bus_time` (HH:MM or now; buses on first, then setBusOffset), `open_card` (landmarks), and
  `street_level` with `place` (store `streetAt` / `enterStreetAt`; camera.setStreet(..., move) walks over while
  already at street level, Esc still returns to where street level began). Real model: 6 pm, Telugu 8 pm, RK Beach ->
  Tenneti Park street, Hindi card, all right.
- Then: directions Bus tab "Leave at" (a time box on the bus clock, Leave now; the drawn bus follows a new time:
  AbList `pickKey`), tabs take arrow keys / Home / End; the guide's plan_bus_trip with leave_at sets the same clock, and
  a question with no time puts it back to now (it stayed at 6 pm before).
- **Phone lag (the user, 2026-12-27: "in mobile it is getting very lag").** Causes found by profiling (phoneperf.mjs,
  prof.mjs, anims.mjs in test-scripts; 390x844 at 3x, CPU slowed 4x): the guide's idle orb redrew 15 times a second and
  waited on the GPU; 66 looping effects in the sections below the map ran while only the map showed (main thread 100%
  busy with nothing moving, now about 25%); live blur behind the bars; all names of a map square made at once; surf and
  buses asked for more frames than a slow phone can draw. Fixed: the orb holds still when idle on low-power devices;
  `data-still` (App.tsx, index.css) pauses out-of-sight sections; no backdrop blur under 768 px; map names made when
  first shown, 6 a pass; `frameCost.ts` paces surf and buses; `restWhenIdle` (engine.ts) idles CesiumJS at 10 Hz;
  sharpness steps 1.5 / 1.2 / 1 / 0.85 judged on moving frames only. First drag's worst frame 1.8-2.4 s -> about
  0.3 s. Not checked on a real phone.
- Then: **guide regression battery** `battery.mjs` + `battery.json` (31 questions, te / hi / en and Telugu or Hindi in
  English letters; pass or fail on the tool, its arguments, the A and B pins, the reply's script and length):
  `node battery.mjs battery.json desktop|phone [ids]`; run it in 3 parts at once, about a minute. Fixed from it:
  "what can you do" opened the Control Room (new `about_guide` tool, 14 now); "remove the trees" hid the names and said
  the trees were gone (control_app now says what changed); tomorrow's times read as today's; the first bus named is the
  first to arrive (`forTheModel`); other scripts' letters and half-English words in answers (`guideText.ts`);
  "gajuwaka nundi bus unda" / "kaise jaye" now get a Telugu / Hindi reply (`askedLanguage`).
- `live-check.mjs <text in the new build>`: after a push, waits for the new build, opens it on a phone, lists errors.
- Still to ask the user: which rail options they find broken.

## Page first, then the map (2026-12-27 evening: `3bcb53d`, `b864c66`, and the commit after)

From the user's Stranger Test (a phone: laggy, 3D before the UI). What the bug itself was: still to be told by the user.
- **Page first** (`App.tsx`, `LoadingScreen.tsx`): the map mounts after the first paint behind a picture of itself
  (`public/poster/`, own renders: `posters.mjs`). Things opened early land once it is ready (`engine.catchUp`; test:
  `early.mjs`, 14 cases). Sections below the map (`BelowTheMap.tsx`) load when neared.
- **Shaders in the background** (`shaderWarmup.ts`, patches Cesium's `DrawCommand.execute`): only things never drawn wait.
  Trap: a finished shader must always be collected, or loading waits 25 s for one nobody draws with any more
  (`ground5.mjs <url> <rounds>` opens the page cold many times; it must say slow 0).
- **Ground before buildings**: the tileset is hidden until the ground is drawn. `buildings-pads-large.json` (from
  `scripts/data/split_pads.py`; run it after `build_pads.py`) for the opening view, all pads after it.
- Built in slices (`utils/breathe.ts`): landmark models, pads, surf. Bus stop names only within 1.9 km of the camera.
- **While moving on a phone found slow**: 0.8x pixels and coarser tiles; full again 0.35 s after it stops (`sharpenIfFast`).
- The map waits for its fonts, 4 s at most (`utils/fonts.ts`): names are drawn once and kept a fallback font for good.
- Measure: `build.sh`-style production build, `serve.mjs <dir> <port>`, `perf-prod.mjs <url> phone|desktop out.json`. The
  computer's own speed drifts by 2x: compare two builds back to back only. Look: `same.mjs <oldUrl> <newUrl>`.
- Original `58b4dd7` vs now, back to back (files `final-*.json`). Phone (4x slower, slow 4G): buttons 40.0 -> 3.5 s, city
  40.0 -> 28.3 s, load stalls 9.0 -> 4.6 s; frames/s: pan 14 -> 18, buses on 8 -> 17, landmark 7 -> 9, orbit 23 -> 24.
  Desktop: buttons 6.8 -> 0.9 s, city 6.8 -> 3.9 s, stalls 4.3 -> 1.3 s. Live, unthrottled phone size: city 7-13 s, once 26 s
  (downloads stalling on this link: `livenet.mjs <url> <rounds>`).
- puppeteer's request interception can lose a worker's file: black ground in a test with it is the test, not the app.

## Next feature: Directions like Google Maps (set by the user on 2026-12-26, afternoon)

The user asked the guide (Telugu) about Kancharapalem and RTC Complex: it answered with `live_buses` near+via
("Live buses via Kancharapalem and RTC Complex"), the map stayed on RK Beach, only an RTC Complex place card opened.
The user: "when searched for particular stop to stop it showed but not showed in map showing that two places like in
google maps they show at directions section ... think in that way more proper and correct manner and features".
What a directions view needs (to plan with the user, then build piece by piece):
- Both ends on the map at once, as A and B pins with their names, and the camera framed on both and the way between.
- One directions panel (From / To boxes, swap, mode tabs Bus · Walk · Cycle · Drive) instead of separate cards; the
  guide, the top search ("X to Y"), a place card's "Go to..." and the bus panel's Plan a trip all open it filled in.
- Bus tab: the A to B list (AbList) with walk to the boarding stop, ride, walk from the stop at the end, total time;
  the picked option drawn as walk (dashed) + bus stretch + walk, framed whole.
- Walk / Drive tabs: the openrouteservice route (needs `VITE_ORS_BASE_URL=/api/ors` set in Vercel by the user).
- Guide: any question with two places (live_buses near+via included) opens the directions view; never only one end.

## Asked repeatedly: hide the landmark strip (done 2026-12-26, `e6948fa`)

The user asked several times for a way to hide the bottom row of landmark names and said it kept being forgotten.
Done: a down-arrow button at the start of the strip hides it; a "Places" pill brings it back; kept per device.
Keep it working in any change to the strip or the bottom of the screen.

## Speed on phones and slow machines (2026-12-26, `4203bc9`)

Map names in 1.6 km squares (one 5,021-name collection was rewritten whole while panning: 62% of frame drawing);
panning 200 vs 137 frames in 4 s. Orb idle at 30/15 fps; bus panel first 40 routes; resolution check keeps watching.
Still heavy on a 4x slowed phone: turning buses on (~0.9-1.3 s to first paint, Cesium shader compiles and stop labels)
and a landmark tap (pins, beach and surf build). Not measured on a production build (the scripts use dev hooks).

## Session 2026-12-26 late night: last phone sheets, A to B by bus done (4 local commits, NOT pushed)

On top of the 10 commits below (all 14 unpushed). Commits, oldest first:
- `fc477de` **MappedSheet and TripPanel on the three-height sheet** (peek / half / full). Trip plan peek: "Day 1 · CH16 › A024 · board Railway Newcolony 08:30 · 55 min"; it no longer covers the rail; "Show on map" drops it to the peek, "Its story" still steps it aside; on phones it is framed as a card (camera.ts no longer treats 'trip' as the guide's tall sheet). Old two-size helpers (`useSheet`, `SHEET_HEIGHT`, `SheetGrip`, `SheetMore`) removed. Route sheet and guide full = 80svh. Map visible at peek on 390x844: mapped route 78%, mapped stop 78%, trip 74%.
- `e0ca908` **A to B piece 2, the stretch**: `BusPath.span` (metres on its first shape), `BusSchedule.cut()`, `abPath(schedule, option)`, store `showBusStretch(path)` (buses on, no route card; null clears; `selectBusRoute` gives the whole route). The bus layer draws and frames only the stretch, ends named "Board at …" / "Get off at …" (names run inward, `inward` in busRouteLine.ts) and fades other routes' buses. Route framing on phones now keeps clear of the rail (RAIL_PX) for all routes.
- `846f4c2` **piece 3, the list**: `AbList.tsx` in the bus panel's Plan a trip (above the timed journeys, which are unchanged). Pickers also offer OSM-mapped stops (Urvasi) and named places; `Endpoint.at`. A tap draws that bus's stretch; the picked row has "Show the whole route 28A". Phones: list scrolls into view, a pick lowers the sheet to a peek "28A Urvasi → RTC Complex · All buses · show ↑" (opens full at the picked row). Urvasi -> RTC Complex: 58 buses, 37 direct, 6A first.
- `a655b54` **piece 4, guide and search**: `plan_bus_trip` adds `all_buses_a_to_b` for the model (numbered first, board/get off, next times about, every, live on the way), pushes an `ab` guide card (AbList, `bare`) and draws the first bus's stretch instead of opening a whole route (old behaviour kept when no bus passes both ends). `abEndFor` uses a stop of the very name asked within 1.5 km (OSM "Urvasi"). Top search: "A to B" / "from A to B" / "... by bus" offers "Buses from A to B" first, which opens Plan a trip filled in (store `busPlan`, `planBusTrip`; PlanTab's `suggest()` resolves the names).
- **Not checked with the real model**: the guide was tested with a stand-in for Sarvam (puppeteer answered `/api/sarvam/chat`); 0 real Sarvam calls this session. Check one real "Urvasi to RTC Complex" in English, Telugu and Hindi before the demo. The answer still names the start as the place index has it ("Urvasi Theater") in `from`.
- Known, not changed: on phones the bus panel's half height shows clock, speed and pickers before the list (the list is scrolled to); the place pins the guide adds for both ends sit next to the stretch's own end dots; 28A is 7th for Urvasi -> RTC Complex (sorted by walk, live, number, soonest).
- Test scripts (scratchpad of this session): sheets2.mjs (sheets), stretch.mjs, plan.mjs (Plan tab flow), guide.mjs (guide with a mock model), search.mjs.

## Session 2026-12-26 night: phone sheets and bus numbers (10 local commits, NOT pushed)

The live site still has the old numbers and the old phone cards until these are pushed. Commits, oldest first:
- `6192792` **A to B matcher** `src/services/abBuses.ts` (piece 1 of "A to B by bus"; no UI uses it yet). `busesAtoB(schedule, from, to, minute, {routes, live, stops})` snaps A and B onto every route path and keeps those passing A then B; near-B buses (up to 1.5 km walk) after the direct ones; intercity/highway left out; next 3 times at A (interpolated, so "about") plus "every ~N min". Urvasi -> RTC Complex: 58 options in 17 ms (6A, 28, 300C, 38Y, ..., 28A, 28K; CH03 last of the direct ones; 541 as "get off at Gurudwara Jn, 1.3 km walk").
- `121a393` labels, `857e5be` **bus numbers everywhere**: `scripts/data/apply_route_numbers.py` writes the number on the bus (findmybus / OSM wiki table, via vizag-live-routes.json) into field 2 of `vizag-buses.json` routes: 56 of 221 numbered. Rerun it after every rebuild of the bus data (`.venv-data/Scripts/python -I scripts/data/apply_route_numbers.py`). `numbersOf(route)` in buses.ts splits "68K/28K". Fixed: map labels, top search (28A -> KV03), stop sheet, guide tools, planner, trip plan. The old guesses had 9 of 15 wrong (A016 is 12V, not 12D).
- `ce2f8ef` **closing the bus panel keeps the buses on the map** (`closeBusSheet`; the rail button: off -> on with card; on, card closed -> card back; card showing -> off; Escape closes only the card).
- `30d3ea8` guide, `145c820` Discover, `c661477` bus panel + route sheet, `992accf` stop sheet + landmark card: **phone sheets with three heights** (`SheetGrip3`, `useIsPhone`, `type Sheet3` in `PhoneSheet.tsx`). Pattern: `const [size, setSize] = useState<Sheet3>('peek')`, reset to peek on close, `data-sheet={size}`, height `phone ? (full ? 'h-[80svh]' : half ? 'h-[52svh]' : '') : ''` (auto height at peek), a peek line ending "... · show ↑" that sets half, the scroll area `hidden` at peek. Desktop unchanged. Map visible at peek on 390x844: guide 75%, Discover 69%, bus panel 73%, route 79%, stop 78%, landmark 78% (all were 30-67%).
- Still on the old two-size sheet (`useSheet`, `SHEET_HEIGHT`, `SheetGrip`, `SheetMore`): only `MappedSheet.tsx`. Remove those helpers once it moves. Trip plan (`TripPanel.tsx`) covers the rail on phones (already so before this session).
- Noticed, not changed: opening a stop with `selectBusStop` from the store did not fly the camera to it in a test (map clicks may differ; check).
- Real Sarvam calls this session: 3. The guide's `plan_bus_trip` still picks CH03 for Urvasi -> RTC Complex until A to B piece 4 wires in `abBuses.ts`.
- Tests: puppeteer scripts drove a second Vite on port 5195 (`npx vite --port 5195 --strictPort --bypass-lock`, since the user's own server runs on 5173 and must not be stopped); map-visible % = share of a 12 px grid where `elementFromPoint` hits the canvas.

## Next feature: A to B by bus (set by the user on 2026-12-26, evening)

**What the user saw:** the guide, asked "Urvasi to RTC Complex", opened CH03 (Madhavadhara VUDA Colony -> Old Head Post Office) and drew its entire route across the city to Old Head Post Office (screenshot: `?buses&route=CH03`). The user expected every bus that runs Urvasi -> RTC Complex (they name 28A, 6A, 28K, and 541 that goes via the highway), only the Urvasi -> RTC Complex stretch drawn, a tap on one bus highlighting its stretch, then an offer to show that bus's whole route.

**Root cause (checked 2026-12-26):**
- `public/data/buses/vizag-buses.json` (APSRTC timetable via reclaim.city, 221 routes) has **no stop named Urvasi**. Its stops are sparse timing points (CH03: Madhavadhara VUDA Colony, Madhavadhara, Nggos Colony, Madhusudhana Nagar, Akkayyapalem, RTC Complex, ...). So `planner.ts plan()` walks from the Urvasi place to the nearest timing points and picks whatever bus serves those, which is why CH03 came up.
- `vizag-live-routes.json` (1,035 GPS paths) also has no Urvasi stop; its paths carry only a few named stops each.
- `vizag-osm-routes.json` (OpenStreetMap, only 34 routes with refs) has 2 stops named Urvasi: OSM is the only open source that knows that stop.
- Public numbers: only 58 of 243 city routes have one (findmybus + OSM wiki); `LiveRoutes.tag()` falls back to "-> destination".

**What a fix needs (to plan with the user):**
- Match by *path*, not stop names: a route serves A -> B if its road path (shapes in vizag-buses.json, paths in vizag-live-routes.json) passes within ~300 m of A and then of B, in that order. `LiveRoutes.passingAll()` (services/liveBuses.ts) already does the "passes both" test for live routes; it needs the order and the A -> B slice (metres along at A and at B, from `snap()`).
- Draw only the slice: `BusRouteLine` (geo/busRouteLine.ts) draws a whole shape; it needs a from/to metres range, plus pins at A and B (`showPlaces`).
- The UI: a "Buses from A to B" card (guide card and the bus panel's Plan tab) listing every route, numbers first; tap -> highlight that slice; then "Show the whole route?" -> the existing full route view (`selectBusRoute`).
- Data gaps to close: Urvasi and other common local stop names (Urvasi, Kancharapalem, Convent Junction, Gurudwara, Siripuram, NAD...) as aliases onto path points; more public numbers (28A, 6A, 28K, 541 are known locally: ask the user or a local for a code -> number list).

**State at handoff:** all work is committed; `3bd7a28` (Show my location) is local, not pushed. Earlier today's commits are pushed (`8064a17`).

## Next session: plan first (set by the user on 2026-12-26)

The user wants the next session to start as a discussion, then build:

- **Goal:** the app must stand out from Google Maps for Vizag, not be "a Google map with an AI inside" (the user's words: today it is formal, not comparable to Google Maps and works less). Use Sarvam fully and efficiently, with better usability. Research from all sides before proposing; no new feature until a plan is agreed.
- **Order:** (1) what exists and how well it works; (2) research and a short list of unique directions; (3) a 2-day plan (hackathon ends 2026-12-30) with what to drop; (4) what the user must get from others; (5) the user's own UI list (cards, the right rail), which they will give next session.
- **Nothing that works may break.** Test every change on desktop and a 390x844 phone; rerun the UI audit (below) before any push.

### What exists today (inventory for the discussion)

- **3D city:** Cesium, open data (OSM, Microsoft, Google Open Buildings 2.5D heights, Copernicus terrain), 242,709 buildings, 14 landmarks with photos, cards, stories and models; time of day; tour; street level; Control Room (population density); Discover (places near the view).
- **Buses:** the APSRTC timetable (reclaim.city, 221 routes) with buses moving on it, a journey planner (walk, board, ride, change, arrive), OSM-mapped routes (34), live GPS (reclaim.city feed, sometimes empty).
- **Sarvam today** (proxy `api/sarvam.js`): Saaras v4 hears the guide's and search's mic (transcribe); Sarvam 105B (`sarvam-105b-conversations`) runs the guide with tool calls (bus planner, place search, directions, landmark texts, live buses, the camera) and plans multi-day trips (a second JSON-only call); Bulbul v4 Flash speaks the guide's replies (streamed, conversational voices per language), Bulbul v3 narrates landmarks; Sarvam Translate translates stories; transliteration turns Telugu and Hindi typing into search. Answers are checked so no number appears that a tool did not give.
- **Weak spots seen:** walking and driving directions are off on the live site until `VITE_ORS_BASE_URL=/api/ors` is set in Vercel; live GPS goes empty for hours (APSRTC's input stops); the trip planner sometimes puts far-apart places on one day; Telugu and Hindi landmark names and the new voices have not been checked by a person; nothing tested on a real phone mic or iPhone Safari; first visit after a deploy can be slow (CDN cold).

### Session 2026-12-26: footer, rail and UI audit (pushed)

- Footer wordmark through the Rushikonda photo (React Bits MaskedHeading, `94af548`).
- Rail audit problems fixed (`e0491a9`): menu above Discover and Map data, Map data clear of the rail and the guide button on phones, the Control Room puts the buses back as it found them.
- UI audit (`d51a217`): 21 states (every card, panel, rail option, trip plan, and combinations) at 1440x900 and 390x844, checking for covered buttons, sideways-shifted boxes and errors; then every rail button and option tapped as a visitor would. Fixed: the guide's round button sat on the card's corner on desktop; selecting a far landmark shifted the whole app 45 px sideways (`scrollIntoView` in the strip); the strip ran under the guide's button and the trip plan; on phones the trip sheet hid what its own buttons showed and any card opened while it was up. All rail options work and switch off again on both sizes.
- **Seen, left for the user's list:** on phones the folded route card shows its title over an empty band (the next row is cut by the peek); on phones Map data covers the folded Control Room bar; once the trip sheet steps aside on a phone, only the card under the guide's answer opens it again; the reply bubble hiding beside Discover / Map data was not checked with a real answer (it needs a Sarvam call).
- **Audit scripts** (rerun before a push; they need the test server on 5195): scratchpad `265527437845/audit.mjs` (states, `node audit.mjs [desk|phone]`) and `rail.mjs` (taps). They block `/api/sarvam`, so the trip plan uses the app's own fallback and no credits are spent.

## Session 2026-12-25: functionality (local commits, not pushed)

- **Guide number check** (`4822a9d`, `src/services/groundedNumbers.ts`): every number in a guide answer must come from a tool result, the question or the clock; otherwise one retry, then a fixed "couldn't get that" line in the user's language. Tested with 105B: route service failing in te/hi/en (6/6 honest), normal bus/walk/landmark answers pass unchanged, forced fake answers corrected or replaced. Telugu answers used to spell numbers in words ("తొంభై రెండు"); the prompt now asks for digits and it complies.
- **Live GPS honesty** (`3326c32`): /api/live answers `feed.state` live / quiet / offline (+ `since`, from reclaim.city `rt/status.json` `input_time`). Panel badge Timetable, "Live GPS is offline (no positions since 12:37 IST)...", Live tab "Live (off)", Control Room Off, guide told no bus is live.
- **Why the feed is empty (2026-12-25):** reclaim.city's generator is fine (`ok: true`), but its input (APSRTC Live Track) was last delivered at 12:37 IST, so all 3,620 buses are dropped as stale. `feedVersion 202611111411` is the static GTFS version, not a stop date. No other licensed public source exists (APSRTC publishes none; other apps read Live Track directly). Sampler log: scratchpad `437983552690/feedsample.log` (every 10 min).
- **Rail audit (report only, user to decide fixes):** zoom, reset view, auto-rotate, tour (Esc stops), street level (2 m above ground, W walks, Esc leaves), Control Room, height data and buses work, desktop and 390x844. Problems: (1) ~~Miniature lens out of step with its switch~~ **fixed** (`ce2b0af`): a Cesium composite's `enabled` is its first pass's, and the height fade turned the passes off, so the lens read itself back as off; it now keeps its own flag. (2)-(4) **fixed 2026-12-26** (`e0491a9`): the rail rises above Discover and Map data while its menu is open; on phones Map data leaves the rail column free and ends clear of the Ask Vizag button (the reply bubble hides while either panel is open); leaving the Control Room turns buses back off if it turned them on, unless the bus panel was opened inside.
- **Pushed 2026-12-25** (`3e52549..2f33602` to hackathon/main); `ce2b0af` (lens) is local only. **Live site tested** after the push: all Sarvam routes 200 (translit, translate, tts, stt, chat); `GET /api/sarvam?path=say` streams, first audio 0.63-0.66 s (te/hi/en), 5-6 chunks; live buses back (feed recovered between 16:55 and 18:49 IST; panel "211 live by GPS"); Telugu bus question answered end to end. **Directions are off in production**: the deployed bundle has no `/api/ors` (`VITE_ORS_BASE_URL` was not set at build), so the guide is not offered `get_directions` (it said so and gave no numbers). `/api/ors` itself works (ORS_API_KEY set; route HTTP 200). User to add `VITE_ORS_BASE_URL=/api/ors` in Vercel, then redeploy. First visit right after the deploy took 73 s (CDN cold: core.bin 44 s, buildings-pads.json 33 s, HTTP/2 ping failures, retries recovered); the next cold browser 14.4 s.
- Test scripts (scratchpad `437983552690`): `guide.cjs` (QFILE=questions file, BLOCK_ORS=1), `guide.inj.cjs` (INJECT=n FAKE=answer), `gntest.mjs` (checker cases, `node gntest.mjs`), `live.cjs` (FAKE_LIVE=1), `audit.cjs`, `overlap.cjs`, `lens3.cjs`, `phonepanels.cjs`, `feedsample.cjs`. Restart the test server after editing the store (two store copies otherwise). Port 5195 was held by an older server (PID 12516) not started by this session; this session used 5196.

## Open work (2026-12-23)

1. **UI/UX pass: done 2026-12-23** (see that session). Left as they are: the 22 px sheet grip ("Show more" and swiping do the same), inline text links, dimmed disabled buttons; in the route panel "Next stop" and "On the map at ..." sit close to the next row.
2. **Real-phone check (user):** night lighting, folded Control Room, terrain retry, industrial facades, Sky Park skywalk. Only emulated so far.
3. **Famous places (ask):** Simhachalam, Kailasagiri, Thotlakonda, Sky Park done. Ask which others and what is wrong with each.
4. **Buildings:** 29 % use the 3 m default height; option: add the 70,747 Google v3 footprints with no 2.5D height (more density, ask). Steel plant: no coke ovens or rolling mills modelled (OSM maps none).
5. **Buses:** buses already pause 18 s at timetable stops (`DWELL_MIN`, since 2026-12-15; this item was stale) and since 2026-12-21 brake into and pull away from them (`BRAKE_MIN`, `eased` in `buses.ts`); they do not stop at the many OSM-mapped stops between timetable stops (median gap 5 min), whose times don't exist; one-way tags not checked road by road; live positions left out on purpose (APSRTC terms unclear, don't add without asking).
6. **Ground detail:** trees rebuilt 2026-12-21 (clear of the new landmark models, on pad-levelled ground; see scripts/data/README step 14). Still not pad-aware: the drawn-map shading (hillshade from the DEM, so levelled pads show slope shading; roads and colours drape on the terrain and follow pads). Pads are still applied only on terrain tiles with samples within 6 m, so far-away trees use DEM heights.
7. **Performance:** one-off shader compile stalls (0.3-0.5 s, first visit); phone 1.5x render scale never checked on a real device.
8. **Small (user):** restrict the Cesium ion token to the Vercel URL; second Vercel project `vizag` builds on every push (keep?); Thotlakonda's managing body unverified.
9. **Sky Park leftovers (only if asked):** the north-west tower (`w1346852831`) has no side terrace (no spot clear of the bridges).

## Session 2026-12-23: UI/UX pass (local commit, not pushed)

- **Escape** is one listener (`hooks/useEscape.ts`), closing the top thing only; before, one press closed every open panel, and Discover, map cards, tour and Control Room ignored it. New panels must be added to `closeTop`.
- **Focus** (`hooks/usePanelFocus.ts`): moves into a panel on opening and back on closing. Panels need `data-panel` and `tabIndex={-1}`. Search announces its highlighted row and keeps it in view; arrow keys work on the landmark tabs.
- **Contrast**: small text is at least 65 % ink (about 5:1; it was 2.5-4.4:1). Don't go below `text-ink/65`. Category colours used as text go through `categoryText`.
- **Reduced motion** (`utils/motion.ts`): camera flights jump, the intro doesn't orbit, the tour is a slideshow, scrolling doesn't glide.
- **Failures**: "Try again" (`LoadError.tsx`, store `retry`) for timetable, mapped routes and places; a message when a photo or the map code can't be downloaded (the latter used to leave a blank page).
- **Layout**: Discover has a close button and no longer covers the rail on phones; tour caption clear of the landmark strip; the rail scrolls on short phones (zoom was under the top bar at 375x667); phone bus sheet scrolls instead of spilling; phone tap targets about 40 px or more.
- **Light change**: the drawn map was removed before its replacement was painted, so 75-84 % of the view flashed bare globe for 0.2-0.5 s. The old map now stays until the new tiles are in (`dropOldLayers` in `engine.ts`); measured 0 %.
- Frame rate equal in alternating runs (RK close / city / card with buses: new 40-49 / 59-66 / 47-57, old 43-53 / 58-66 / 48-50).
- Checked in emulated 1600x900, 390x844 and 375x667 only; no real phone, no screen reader.
- Test scripts: `audit.mjs` (contrast, tap size), `behave.mjs` (keys, motion, blocked network), `navy.mjs`, `ab.sh` in `C:/Users/LENOVO/AppData/Local/Temp/claude/s/366897616217/scratchpad/`. Restart the test server after any file change (also `git stash`), or scripts wait on a second store instance.

## Session 2026-12-21 (pushed)

- **Phone tap targets** (`04dbdd8`) and **bus braking** (see Open work 5): speed ramps over about 10 s at each stop, stop positions and arrival times unchanged, frame rate equal (65/57.3 old vs 63.5/56.5 new; 63.3/57.3).

- **Industrial facades** (`9b95a6b`): see scripts/data/README "Industrial look". Tiles `tilesetVersion` 12.
- **Vaisakhi Sky Park** (`f9ea382`, `e26b88e`, `72f35a2`, `9766dd3`): the user sent two developer renders (aerial by day, top view at night). Roof gardens, the rooftop skywalk and the side terraces; details in "Session 2026-12-18" below under "Sky Park skywalk" (written there by mistake, kept). The first try (straight planks at floor 19) was rejected as "not like I pasted"; the skywalk replaced it.
- Test scripts this session: scratchpad `cdp.mjs`, `lib.mjs`, `steel.mjs`, `sky2.mjs` (views at roof height via a raised `lookAt` target), `skyfps.mjs` (frame rate only, for `git stash` A/B). Copy them from `C:/Users/LENOVO/AppData/Local/Temp/claude/s/602460270960/scratchpad/` if still there.

## Session 2026-12-18 (pushed)

The user asked to finish leftovers: walk-mode collision, Thotlakonda and places, phone layout and the cricket field gap, and "the buildings and some places correct formation" (they named RK Beach / Beach Road, the high-rise models, and the Port / Steel Plant area).

- **Street level** (`745e78d`): walls stop the walker. `CameraController.blocked` casts `Scene.pickFromRay` (private API) at waist height. Its hit position came back empty (pick depth unread), so the pick camera's far plane is limited to one probe interval plus 1 m instead. One probe per 5° direction every 120 ms; it slides along walls and ignores trees. Walking costs 29-30 vs 31-33 fps. Touch screens get `StreetPad.tsx` (stick, push to the rim to run, Leave button); the landmark strip hides at street level.
- **Phones** (`745e78d`): the cricket field gap is confirmed and fixed. Coarse terrain tiles (over 6 m spacing) skipped every pad; now a pad at least 8 samples wide applies at any spacing. From 1500 m at 390x844, terrain above the field went from 47 of 317 sampled points (up to 2.66 m) to 0. Also: a compact Control Room (details fold away, capped above the bus sheet), the tour caption at the top, and live bus labels fading by 3 km on phones and 5.5 km on desktop (was 9 km).
- **High-rises** (`06f4ab5`): separate window panes in 3.4 m bays instead of a glass band on every floor; Night lights single windows. About 5-8 % lower fps at close views of the towers.
- **Industrial belt + RK Beach** (`f924070`): the landmarks extract now covers the whole belt and adds chimneys and goods conveyors (see scripts/data/README step 15/16). 8 heightless Microsoft boxes on the Beach Road sand are hidden. Tiles are `tilesetVersion` 10. The models went from 78k to 156k triangles, within fps noise (shown vs hidden, same page).
- **Thotlakonda** (`cd4724d`): 14th landmark, with facts from Wikipedia (accessed 2026-12-18) and a CC BY-SA photo. OSM has only the outline, so the ruins layout is invented and the card says so. Still unverified: who manages the site (Wikipedia doesn't say).
- Not done: trees were not rebuilt around the new tanks (industrial land use, none seen). The Vizag Port pin sat in the harbour water (the port area's centroid); moved onto the quay east of the inner channel (83.28497, 17.70136) later that day, since OSM names no port office. The steel plant has no blast furnace or coke oven models: OSM maps none.
- **Later the same day**, from a phone screenshot of the live site (`?buses`, older deploy) with the note "in mobile screens whole page is covered with cards" and "make sky park bridge as well":
  - Terrain (`d374ba9`): the phone showed "a flat globe is shown instead". The local DEM is the only terrain input that can fail, and core.bin is 1.5 MB gzipped (11 s here). Its downloads now retry (4 tries with backoff, also when the body breaks off). A flat-globe fallback retries the real terrain in the background (8, 16 and 24 s) and swaps it in, clearing the warning. Tested by failing core.bin 4 times in the page: flat first, then Copernicus about 8 s later.
  - Phone cards (`361b854`): the Control Room opens folded to a one-line chip (buses, density; tap to open, fold button inside). The City buses sheet (new store flag `busSheet`) stays folded away while the Control Room is on, until the bus button is pressed; on desktop nothing changes.
  - Sky bridge (`be2114f`): no source shows a bridge at the Vaisakhi Sky Park apartments (OSM maps only the 8 towers), so this was read as the Kailasagiri glass skywalk (OSM `w1583758834`, 52 m; reported 55 m cantilever). It was a flat glass plank; it is now a cantilever with a concrete anchor block on the hill, a steel truss under the deck (3.2 m deep at the anchor, 0.7 m at the tip), cross ribs, glass floor and balustrades, and a light strip at night. The form is invented. `surface()` triangles now carry indices, so boxes can join the night-lights primitive (mixing them stopped rendering). If the user meant the apartments, ask which towers the bridge joins and at what floor.
- **Steel plant** (user chose "stylised furnaces, labelled"): OSM maps no furnaces, coke ovens or gas holders, and the furnaces' stove rows don't show at 4 m. In Google's 2.5D raster (`google_heights_2023_full.npz`) one compact 74 m tower has a conveyor gallery running through it beside the big halls (83.19176, 17.62047; no map building there): drawn as a stylised blast furnace (`blastFurnace` in `landmarkModels.ts`, conveyor along the gallery's measured bearing of 27 degrees). Four round flat-topped disks (37/57/35/58 m across, 77/68/61/58 m tall) are drawn as gas holders (`STEEL_GAS_HOLDERS`); their old boxes are hand-flagged as replaced (see scripts/data/README), tiles `tilesetVersion` 11. Identity and form are guesses; positions, diameters and heights are measured (half-maximum outline, 90th-percentile height). Frame rate equal (51.3/74 before, 50/71.3 after, same machine run). **2026-12-21:** the plant's other buildings (and all 10,946 industrial-class buildings) now get an industrial facade: ribbed cladding, plinth, ribbon glazing, metal roofs, work lights at Night (`tilesetVersion` 12, see scripts/data/README "Industrial look"). Frame rate equal within noise in alternating runs (33.5/57 new vs 36.5/63.8 old; 43.5/77.8 vs 44.3/78.8).
- **Sky Park skywalk (2026-12-21, `apartmentModel.ts` `skyWalk`)**: the user sent two developer renders (aerial by day, top view at night) and said the first try (8 straight planks at floor 19) was "not like I pasted". Now one curving 6 m garden walkway at roof level (deck top 1.4 m above the roofs): a smooth Catmull-Rom loop round the courtyard over the six inner towers (`SKY_LOOP`), through the middle of each gap and, on each roof, halfway between its two gaps; it arches over each gap (up to 1.6 m, haunched fascia). Spurs to the west tower (round garden pod, `SKY_POD`) and the east tower (4-tier half-ring amphitheatre with a stage, `SKY_AMPHI`); round garden plazas where the spurs leave the loop. Planters with shrubs on both edges, glass balustrade and handrail in 3 m panels; at Night the walking surface glows amber, with light lines along the fascias, round the plaza islands and on the amphitheatre tiers. Roof gardens on all 8 towers (lawn, path, inner lawn, pools on every third tower, trees); trees, pools, lift cores and tanks keep clear of the walk. Real: tower footprints, positions and 21 levels (OSM). From the renders: which towers it joins, roof level, the loop shape, pod and amphitheatre. Invented: exact route, widths, heights and all detail. Frame rate equal in alternating runs vs the planks (bridge close-up 46/47 new vs 47/47.3 old; aerial, top and amphitheatre views within noise). Same day, user asked: semicircular terraces on the tower sides (`skyPods`): 7 m half-drums cantilevered over the top 6 storeys, a curved balcony per floor, curved glazing (some lit at Night), a stepped corbel under, a planted terrace with glass rail and lit edge on top. Loop towers carry theirs on the courtyard side, end towers on the outer wall; a drum that would touch another tower or a bridge slides along the wall in 4 m steps, then tries the next wall. 7 of 8 towers got one (the north-west tower, `w1346852831`, has no spot clear of the bridges). Wall choice is a rule, radius and storeys invented. Frame rate equal in alternating runs (courtyard view 36.3/47.5 new vs 36.3/48.8 old).
- Browser checks used a CDP script on Node's WebSocket (scratchpad `cdp.mjs`, `lib.mjs`), Chrome from `~/.cache/puppeteer`. Restart the test server after code edits, or the store import is a different instance.

## Status after the 2026-12-15 night session (local commits a6364ad, 7349aa0; not pushed)

- Item 3 (phone cards) done: `PhoneSheet.tsx`, sheets open at 30svh and expand to 62svh; frame rate equal.
- Items 1 and 2 (search) done: bundled OSM place index (`build_places.py`, `localPlaces.ts`), bus rows hidden unless buses are on or the text looks like a route number, auto street lookup after a pause. Pelias itself has no NSRIT and puts "Anandapuram" in Vizianagaram district; OSM has them at 83.3705 E 17.9039 N and 83.2959 E 17.8704 N.
- **Study area extended north to 17.93 N (2026-12-15):** see `scripts/data/README.md` ("Extending the area north"). NSRIT's campus now shows; Anandapuram village has roads but few buildings (OSM unmapped, no Microsoft data north of 17.862). Frame rate about 6-12 % lower in city views (alternating runs, noisy). Heights bug fixed on the way (24,152 buildings were outside the first Google raster). Buses were extended to 17.93 N too (250 stops, 4,170 legs, 15 numbered routes; Anandapuram stops are on the map; stops further north still read "Outside the map"). Option not taken: Google Open Buildings v3 polygons for the strip (~1 GB download, needs an S2 cell lookup; `pip install s2sphere` failed here).

## Buildings, 2026-12-16 (item 4 of the user's report; local commit, not pushed)

- Measured first: footprints covered only 4-7 % of what Google's 2023 height raster sees as built north of 17.86 N, 25 % at 17.83-17.86, 43 % at 17.80-17.83, ~70 % in the city. The 3 m default buildings (24 %) are not a fault: Google reads under 2.5 m for all of them, median area 37 m2.
- Added Google Open Buildings v3 footprints (CC BY 4.0) where OSM and Microsoft have none, only where the 2.5D raster also gives >= 2.5 m: 73,966 added, 242,709 in all (`fetch_open_buildings.py`, step 7b in `scripts/data/README.md`). The other 70,747 v3 footprints with no 2.5D height were left out (sheds, slabs or false detections; adding them too is the open option if the user wants more density).
- Anandapuram village (83.3705 E 17.9039 N) now has its houses; Madhurawada's new street grids stay mostly empty, as in Google's data. Frame rate equal in alternating runs (Madhurawada 92.6/95.4 old vs 95.4/94.7 new; city and overview within 2 fps). Building tiles 15.6 -> 20.7 MB gzipped; pads 1.08 -> 1.37 MB. Trees rebuilt so none stand in the new buildings.
- Building card names the new source; attribution in the footer, Map data panel and map credits.
- No npm package installs here (a pip install was refused by the permission check); browser checks used a CDP script on Node's built-in WebSocket (scratchpad `cdp.mjs`), no puppeteer.

## User report, 2026-12-15 evening (earlier notes, now mostly addressed above)

Quoted: "the search bar not suggesting places based on search", "anandhpuram and few places, NSRIT collages are missign", "phone covers most of it place with cards with big size reduce it or fix it", "buildings need to work but we can do later". Not investigated yet beyond these first findings:

1. **No place suggestions while typing.** `src/components/ui/SearchBox.tsx`: typing lists only landmarks, timetabled stops and routes, and OSM-mapped buses; places (openrouteservice / Pelias, `OrsGeocoding` in `src/services/providers/openrouteservice.ts`) are looked up only when the "Search places for …" row is clicked or Enter is pressed (`searchPlaces`), behind a quota (`searchQuota`). Likely fix: debounced suggestions as you type (Pelias has `/pelias/v1/autocomplete`; check ORS quota and terms), keeping the abort-on-typing behaviour, and maybe a local index of OSM named places so common areas work without the network.
2. **Missing places.** The geocoding box is 83.0–83.6 °E, 17.5–18.0 °N, but the 3D study area (buildings, roads, land use) is only 83.15–83.45 °E, 17.60–17.86 °N. Anandapuram is around 17.9 °N, north of the study area (verify its coordinates from OSM); NSRIT (Nadimpalli Satyanarayana Raju Institute of Technology) is said to be near Sontyam, also north (verify). Check what Pelias returns for "anandapuram" and "nsrit", what OSM has, and whether the study area or a lighter outer ring should grow to cover them (data pipeline: `scripts/data/fetch_osm.py` and the build scripts; watch file sizes and fps). Ask the user which other places they mean.
3. **Phone cards too big.** At 390 px wide the landmark card, bus panels (BusPanel, route sheet, StopSheet, MappedSheet) and place card cover most of the map. Look at each at 390x844, then make them compact (bottom sheet with a peek height and drag/expand, smaller photo, fewer rows until expanded). Test with the emulated phone script approach in "How to test".
4. **Buildings** — later, when the user says. Known: 29 % use the 3 m default height.

## Direction (decided by the user)

**Hybrid:** a miniature 3D-model look on accurate data. Real positions, heights, roads, routes and search stay; only the look is stylised. Geographic accuracy matters more than decoration.

## Done

- **Base and data:** drawn model map by default (`src/geo/sources/drawnMap.ts`, OSM land use and coastline over Copernicus shading); buildings coloured by use; Copernicus terrain by default in every mode (Cesium World Terrain selectable); roads thinned by zoom.
- **Miniature detail (step 1), all done this session:**
  - 3D trees: `scripts/data/build_trees.py` → `public/data/trees/` (466,219 instanced low-poly trees, 5.4 MB; 918 OSM-mapped trees at their positions, the rest a scatter in mapped woods, parks, scrub and the Kambalakonda sanctuary). `src/geo/treesLayer.ts`; toggle in Map data.
  - Stylised water: sea and harbour flattened to sea level from the OSM coastline (`terrain.ts`), shallows bands, surf line, lake rims (`drawnMap.ts`).
  - Landmark models: `scripts/data/build_landmarks.py` → `public/data/landmarks/vizag-landmark-objects.json`; `src/geo/landmarkModels.ts` builds the submarine, TU-142, memorial, wreck, lighthouse, temple, statue, 128 tanks and 12 cranes from simple solids. 56 footprints under them are hidden (`replaced` property in 14 building tiles). Clicking a model opens its landmark.
  - Tilt-shift lens (`src/geo/tiltShift.ts`): two-pass screen blur, fades in below 3.5 km (full at 1.2 km), on by default except low-power devices; it replaced the old depth-of-field stage. 60 fps measured with it on. Marker collections are wrapped in `drawAfterPostProcess` (`src/geo/overlayPass.ts`): their render-frame commands move to Cesium's overlay pass, after post-processing, so labels stay sharp (pick frames untouched). That relies on private frame state, and it means markers can't clamp to ground: landmark and place pins use sampled heights instead.
  - Warm walls at Sunset: warm ambient (image-based lighting) on buildings and trees (`lighting.ts`, `ambient`).
- **Visual pass (step 2), done at 1920×1080, 1440×900 and 390×844:**
  - "About Vizag ↓" moved above the landmark strip (no longer covers "01 RK Beach").
  - Search: Enter goes straight to the first place result and keeps the list open (Enter on a landmark already worked).
  - Landmark framing clears the panel on first load and deep links too; on phones the target is framed above the bottom sheet.
  - Distant hills were black in daylight low views (night-fade distances of 1–2 m); now only at Night.
  - Map data panel ends above the landmark strip; About category cards align.
  - Earlier fixes this session: wheel zoom near the coast (black ground came from the ground-atmosphere shader below the ellipsoid), blinking "Streaming map tiles" pill, closer opening view.
- **Performance (user reported lag, slow start, touchpad pinch):**
  - Land-use and road lookups were clamped to the data's extent: a low-zoom tile's box spanned millions of empty grid cells, which froze start-up and zoom-out for seconds. Production start-up (cold cache, headless) 54 s → 17 s; dev 43 s → 16.5 s.
  - Roads are painted into the drawn-map tiles (`sources/roadsData.ts`, `paintRoads` in `drawnMap.ts`); the 26,000 draped ground polylines (`roadsLayer.ts`) are used only over aerial imagery (`engine.syncRoads`). Overview 16 → 54 fps; 20-notch wheel zoom 17 → 54 fps (vsync-capped at 60; 2400×1250 canvas, Radeon 780M).
  - `scene.useDepthPicking = false`: zoom no longer reads back the depth buffer each frame.
  - Landmark hover and click use a screen-space test over the 13 pins instead of `scene.pick`.
  - Touchpad pinch (Ctrl+wheel) zooms the map; wheel zoom factor 9.
  - Remaining: one-off shader compiles (up to ~0.5 s per new object type, cached by Chrome after the first visit).
- **Building tiles Draco-compressed** (2026-12-11): 107 → 19.7 MB (33 → 10.5 MB gzipped). The 64 tiles fetched at start: 15.2 → 4.8 MB gzipped, 8.4 MB with no gzip. Same 2,595,807 triangles, positions exact, normals within 0.5°. Production, 1920×1080, cold cache: load at 5 Mbps 31.5 → 20 s; on localhost unchanged (median 9.0 vs 9.4 s of 5 runs); frame rate unchanged. Pre-Draco tiles are in `.data-work/buildings-uncompressed/`.
- **Scheduled city buses** (2026-12-11; user chose the reclaim.city data, scheduled only): `scripts/data/build_buses.py` → `public/data/buses/` (ODbL), `src/services/buses.ts`, `src/geo/busLayer.ts`, `src/components/ui/BusPanel.tsx`; off by default, `?buses`. Frame rate with buses on matches off (1440×900, ~80–85 fps uncapped). Live positions (the feed’s GTFS-Realtime) were deliberately left out.
- **Shoreline sawtooth fixed** (2026-12-11): the sheer step from shore to sea level followed the mesh grid. `terrain.ts` now ramps the first 25 m of water down to sea level (`LanduseIndex.coastDistance`); land heights are unchanged, so nothing placed on the DEM floats. About +0.05 ms per terrain tile.
- **Facade detail on the buildings** (2026-12-12; the user said the buildings were still plain boxes): `build_tiles.py` adds a per-vertex `_FACADE` grid (whole window bays per wall, whole storeys per building) and parapets on buildings ≥ 15 m; `FACADE_SHADER` in `sources/buildings.ts` draws windows, floor lines, a darker wall foot and varied concrete roofs, fades the windows to their average tone at a distance, and lights about a third of them at Night. A warm fill (`fill` per preset in `lighting.ts`) replaced the near-black shaded walls. Tiles 20 → 25 MB (10.5 → 15.4 MB gzipped); pre-facade tiles are in `.data-work/buildings-tiles-draco/`.
- **Smoother wheel zoom** (same day; the user asked for smoother scrolling): the wheel and touchpad pinch now glide towards the point under the cursor (`camera.ts`, `WHEEL_*`) instead of Cesium's one jump per notch, and drawn-map tiles are painted from a queue between frames (`queuePaint` in `drawnMap.ts`, 8 ms slices, newest first) instead of all inside the frame that asks for them. Measured side by side with the previous commit, frame times are similar (the machine was noisy, 2–3× between identical runs); what changes is the motion itself. Page scrolling measured smooth before and after (median frame ~1 ms). The remaining one-off stall (0.3–0.5 s, first visit only) is the 12 tree shader variants compiling when trees first come into range.
- **Beaches (2026-12-12, seventh session; user chose "three.js builds geometry, Cesium draws it")**:
  - Sand and sea painted in the map tiles (`src/geo/sources/beachPaint.ts`, called from `drawnMap.ts`): sea colour is a gradient by distance from the OSM coastline (replaced the stepped shallows); sand goes wet, damp, dry, then a warmer patchy backshore by distance from the coast, with soft dunes (shading), patchy wind ripples, grain, a tide line and sparse specks. Anchored to ground metres, so it is continuous across tiles. Beach polygons that stop short of the coast are extended up to 45 m to the coastline (decoration beyond the mapped outline). The dashed beach outlines are no longer drawn (`overlays.ts`). Cost: painting a tile at Yarada at the closest zoom is about 30 ms (was 14 ms, one tile, only at the widest beach).
  - Animated surf (`surfLayer.ts`, `surfGeometry.ts`, `surfShader.ts`): three.js (lazy chunk, 50 kB gzipped) builds 27 strips along the OSM coastline beside beach polygons and exports glTF in the browser (about 200 ms, once, when a beach first comes within 2.5 km); Cesium draws them with a `CustomShader`, so buildings and hills hide them. The shader draws three waves in turn (21 s cycle): a swell, breaking lacy foam, a sheet of water up the sand, wet sand that dries, light patterns in the shallows and a few glints. Redraws at 30 fps (20 on low power) only while a beach is on screen, otherwise none; `prefers-reduced-motion` keeps it still. The first version looked like contour lines to the user ("not like a beach"); the rewrite is the one in the code. Motion is decoration, not tide or swell data.
  - 8 statues beside RK Beach from OSM (`artwork_type=statue` within 150 m of a beach; `scripts/data/build_beach_statues.py` -> `public/data/beach/vizag-beach-statues.json`; drawn by `landmarkModels.ts` as generic figures on plinths facing the nearest sea). Size, pose and facing are not mapped. OSM maps **no** boats, umbrellas, sunbeds, lifeguard posts or catamarans at any Vizag beach (checked 2026-12-12), so none were drawn. Other mapped artwork near RK Beach (installations "Dinosaur", "Mermaids", sculptures) was left out: the user said statues only.
  - Gotchas: Cesium's shader preprocessor crashes on a one-line `/** */` comment inside GLSL (use `//`); a vertex pulled a few metres towards the eye stops the strips z-fighting with the terrain; Vite hot reload mid-run detaches puppeteer's page (edit, wait, then run).
- **Sand, every place (2026-12-12, eighth session, commits `620a61a`, `8147eaf`; not pushed):**
  - 55 of the 62 OSM "beach/sand" polygons are golf bunkers (`natural=sand` + `golf=bunker`, near 83.30°E 17.767°N); only 7 are beaches (RK, Rushikonda, Yarada, Jodugulla Palem, 3 unnamed). `build_landuse.py` now gives bunkers their own `bunker` class (drawn after `beach`; land-use file rebuilt, 1,858 polygons as before), painted by `paintBunker` in `beachPaint.ts` (pale sand, darker lip, rake lines close up; outline mapped, look invented).
  - Drawn map `maximumLevel` 19 -> 20 (about 7 cm a pixel; the closest zoom is 35 m) and new close-up sand detail in `paintBeaches` (ripple marks on wet sand, tiny wind ripples, finer grain), fading in only below about 0.5 m a pixel. Steady-state frame rate identical in alternating runs (65 / 59 / 72 fps at 40 m, 45 m, 160 m); paint cost per close tile +2 to +7 ms (noisy).
  - The thin beaches (Jodugulla Palem, Sagar Nagar, the unnamed polygons) looked right at mid zoom; no change. The pale grey-cream strip between sand and road is unmapped ground (OSM does not map it as sand), left alone on purpose.
  - Tools: scratchpad `shot.mjs` (screenshots and frame rate for several camera spots in one browser) and `ab.sh` (alternates new and old code with `git stash`), `paintms.mjs` (paint time per tile). They are not in the repo.
- **Rushikonda, groyne (2026-12-12, commit after `0fad6be`; not pushed):** OSM way 630150420 (`man_made=breakwater`) was painted flat as a `pier` polygon. It is now its own `groyne` class (not painted; the sea shows around it) and a 3D rock mound: `scripts/data/build_breakwaters.py` -> `public/data/beach/vizag-groynes.json`, `src/geo/groyneGeometry.ts` (three.js grid mesh, vertex colours, exported to glTF), `src/geo/groyneLayer.ts` (builds it within 3 km, Cesium draws it; gated with the surf on drawn map + Copernicus terrain). Invented: 2.3 m crest, slopes, rock look, sand on top, foam. Foam is faint and does not move. The terrain under the groyne is 0.3-2 m above sea level (Copernicus, ramped near the coast), which is why the foam band sits around z=0.45. Other places seen at Rushikonda, not yet done: a big wedge-shaped dark grey building near 83.384 E 17.784 N (not checked whether its shape is data or a fault), shacks standing on the sand with hard bases, the flat hillside behind the beach. Frame rate equal to before in alternating runs at 45, 170 and 450 m.
- **Buildings on slopes (2026-12-12, after the groyne; not pushed):** the Rushikonda "wedge" (OSM way 1296352654, a 117 x 35 m block on a 21 m drop) turned out to be a ground-height fault affecting 13,360 buildings (8.6 %) whose roofs were more than 10 % under the terrain. Ground is now the median of the DEM inside the footprint (was the 25th percentile of a 15 m ring), and walls drop to the lowest terrain under the footprint (`ground_lo`, +1 m margin): `ground_levels` and `--reground` in `build_buildings.py`, `bottoms` in `build_tiles.py`, `tilesetVersion` `vizag-open-buildings-4`. Roofs buried more than 10 %: 13,360 -> 265. The 21 m block still has a partly buried uphill roof (a flat roof can't follow 21 m of slope). Tiles are still 25.0 MB; frame rate equal in alternating runs at four slope and city views. Pre-change tiles are in git (`public/data/buildings`) and `.data-work/buildings-before-reground.npz` holds the old ground values. The ground estimate now follows the DEM surface model, so in dense blocks (where the DEM reads rooftops) buildings sit on the drawn terrain, a few metres higher than before.
- **Terrain pads under buildings (2026-12-12, after the slope fix; not pushed; the user said "fix the buildings properly"):** the median ground still left wedge-shaped walls on slopes. `build_pads.py` writes `public/data/buildings-pads.json` (69,948 footprints where the DEM varies >= 1 m under them; 3.2 MB, 1.1 MB gzipped); `src/geo/sources/pads.ts` (`PadIndex`) levels the Copernicus terrain under each to the building's `ground` and blends back over 5 m, inside the heightmap callback in `terrain.ts`, only on tiles with sample spacing <= 6 m. Walls are now even and shacks sit flush. Frame rate equal in alternating runs at RK city, Kailasagiri, Dolphin's Nose, Simhachalam (e.g. 74.5/76.9 new vs 73.7/75.2 old); terrain tile cost 0.2-1.0 ms vs 0.1-0.5. Limits: trees (heights baked from the DEM) within the 5 m blend zone can float or sink slightly; a small pop when terrain LOD crosses 6 m spacing; roads and drawn-map shading are not pad-aware; pad heights come from the 30 m DEM, so they are guesses. Not done: dropping the shack footprints on Rushikonda sand (a beach-wide rule flagged 24, not 2; reverted).
- **Rushikonda shacks dropped (2026-12-12, user asked):** two Microsoft-ML footprints lying wholly on the Rushikonda beach polygon (building indices 86549 and 99368, about 108 and 111 m², 3 m high) are flagged `replaced` so the app hides them (tile `l2/28_22.b3dm` only). `replaced-buildings.npy` = the 56 landmark flags + these 2 (58), rebuilt with `build_tiles.py ... building-uses.npy replaced-buildings.npy`. OSM way 860995137 (44 % on the sand) was kept. Indices change if the building merge is rerun, so re-pick them then.
- `npm run build` passes (main chunk 314 kB; Cesium chunk 4.0 MB, 1.07 MB gzipped).

## City buses redone (2026-12-15; the user said the routes and the 3D model were "not at all proper")

- Paths are snapped to OSM roads at build time (`scripts/data/match_roads.py`, used by `build_buses.py`, which now also takes `roads.json`; about 6 minutes), one-ways respected, left-hand lane baked in. Path length over 8 m from a road: 14.4 % -> 1.3 %. The cause was sparse feed points joined by straight chords.
- New model (`src/geo/busGeometry.ts`, three.js -> glTF, drawn by Cesium), heading and tilt from the road 3.2 m ahead and behind, same light as the buildings; grows up to 2.2x with distance; dot shown beyond 320 m; queued when several stand at one spot (drawing choice, not data).
- Not done: buses don't pause at stops; one-way errors in OSM would send a path the long way round (not checked road by road); frame rate equal to before in alternating runs.
- The hillside land-cover question (ESA WorldCover / slope tint behind Rushikonda) was asked and not answered.

## Bus route panel (2026-12-15; the user asked for clear routes, exact data in a modal on search or click, proper animation)

- `RouteSheet.tsx` (side panel / phone bottom sheet, chosen over a centred modal so the route stays visible), data from `public/data/buses/vizag-timetable.json` (`services/timetable.ts`): published times exactly, including stops outside the map. The map animation still uses the smoothed times in `vizag-buses.json`, so the two can differ by a few minutes.
- Map: `busRouteLine.ts` (draws itself, then flowing chevrons; numbered stops), follow camera in `busLayer.ts`, search by route code/number/stop in `SearchBox.tsx` and the bus list.

## Interface refresh (2026-12-15; the user asked for a proper logo, a glass navbar and a lighter bottom strip)

- Logo: `LogoMark` in `icons.tsx` (navbar, loading screen) and the same artwork in `public/favicon.svg`; change both together.
- Glass: `glass-nav`, `glass-nav-night` (smoked, flips `--color-ink`) and `glass-nav-solid` (once the page is scrolled) in `index.css`. Frame rate equal to the old style (about 96-97 fps both, 1440x900).
- Bottom strip: one row of landmarks; a clear chip appears while a category is picked in the About section.
- Roads (`395673a`): asphalt, kerbs, lane/edge lines, zebras, flyover shadows from OSM lanes/oneway/bridge/crossing flags in `vizag-roads.json`; paint time per tile unchanged.
- Landmark card (`05e31e1`): Overview / Story / Directions / Sources tabs.
- Places: Simhachalam temple compound and Kailasagiri (statue, ropeway, toy train, glass bridge, letter sign) from OSM + Wikipedia, heights invented; `build_attractions.py`; tiles rebuilt (`tilesetVersion` 5, 66 hidden footprints). Frame rate equal to before in alternating runs (Simhachalam 80-82, Kailasagiri 53-54, ropeway 45-46, hill overview 73-75 fps).

## Next features (status 2026-12-15, local commits not pushed)

Done this session (each committed, tested in the browser, README updated):

1. **Stop details** (`ef8f54b`): click a stop for next buses and all routes (`StopSheet.tsx`, `busStopsLayer.ts`, `BusSchedule.places()` merges same-named stop points within 150 m).
2. **Journey planner** (`639ab9c`): `services/planner.ts` (direct plus one change, 3-40 min change window, 240 min look-ahead, walk 75 m/min straight line; about 30 ms); `PlanTab.tsx`.
3. **Time playback** (`c15c5e4`): pause / 1x / 10x / 60x. The 18 s dwell at each stop is invented (the feed has one time per stop). At 60x the frame rate is lower (about 57 vs 84 close at the bus station, 68 vs 81 city view).
4. **Share and locate** (`60ed1a8`): `?buses&route=CODE&stop=NAME` links (`busLinks.ts`, `BusLinks.tsx`), stops near me, my location in the planner.
5. **Bus polish** (`e091b0d`): trips a day and links between routes sharing a code; "On the map at hh:mm" where map and published times differ by 2 min or more (90 % within 2.5 min, 2.5 % more than 10 min off, largest 75 min, from build-time smoothing).
7. **Hillside cover** (`2d7cd18`): ESA WorldCover 2021 (CC BY 4.0) under the drawn map where OSM maps no land use (`scripts/data/build_cover.py`, `src/geo/sources/cover.ts`). 3D trees still follow OSM land use only.

Parked:

8. **Contact shadow at building bases:** tried a soft ground halo painted into the drawn-map tiles from all 155,557 footprints (2 MB gzipped, 0.7 MB for buildings of 6 m and up). The halo is hidden under the 3D building and only a thin rim shows outside the walls, and most Vizag buildings are 3-5 m, so the gain was not worth the data. Reverted, not committed. The facade shader already darkens the wall foot.

9. **About the builder** (`BuilderSection.tsx`, `public/builder/raju.jpg`): details from raju-codes.me and the résumé the user attached; the résumé wins where they differ (site says B.Tech AI&ML 2023-present, résumé says B.Tech CSE 2026). Photo cropped from the site's cover image. No phone or email, on purpose.

8b. **Sunset sea (fixed 2026-12-15 by repainting, see last sentence; the shader attempt below was reverted):** at Sunset the painted sea looks olive, because the globe is lit by multiplying its colour by the light's and the sun is #ffc08a (orange × cyan = olive). Fog, haze and imagery adjustments don't cause it; a paler sun only turns it sage and cools the land. Tried a globe material that tints everything within 0.45 m of sea level (geoid fitted as a plane, 0.17 m residual) before the light: the sea turned slate blue, but it cost up to ~25 % frame rate (beach 106 → 80, Yarada 88 → 70 fps), drew faint tile-grid lines on the open sea and greyed the wet sand. Done instead: the drawn map has a `MapTone`; at Sunset its water colours are divided by the sun colour (scaled 0.7) and the layer is rebuilt at the end of the light transition (`engine.ts` `retoneTimer`). Frame rate unchanged; sea now about rgb(130,156,148) instead of (176,168,123).

Still waiting on the user:

6. **Place-by-place detailing:** Simhachalam and Kailasagiri done; the user said "some famous places" too: ask which.

Smaller open items: restrict the Cesium ion token to the Vercel URL (user, in the ion dashboard); a second Vercel project `vizag` also builds on every push (ask if wanted); phones (low-power: under 761 px wide or 4 cores or fewer) now render at 1.5x CSS pixels and drop back to 1x if the median frame while moving is over 40 ms (`sharpenIfFast` in engine.ts; checked on an emulated 390x844 3x screen with the CPU slowed 6x, never on a real phone); 29 % of buildings use the 3 m default height.

Live bus positions (the feed's GTFS-Realtime) were left out on purpose: APSRTC's terms for that data are unclear. Don't add without asking.

## Fix notes (2026-12-15, after the user's report: 111V not found, places and their buses missing, search "not working", profile)

What was found, then what was done:

- **Search did work** for landmarks, timetabled stops and APSRTC codes (checked on the live site). What failed: public bus numbers (28A, 222V) and many well-known stop names, because APSRTC's open timetable uses internal codes (IT02, B011) and has only 210 stops; RK Beach, Dwaraka Nagar, Seethammadhara, Andhra University, Lawsons Bay, Sheela Nagar and others had no stop.
- **111V is in neither source.** Not in the city timetable (the raw feed has V111, an intercity Parvathipuram–Rajamahendravaram route) and not in OpenStreetMap's 48 Vizag route relations (it has 211V and 222V). Search now says so instead of showing nothing. If the user knows its ends and stops, it could be mapped in OSM (by them) and then rebuilt with step 22.
- **Added:** OSM's numbered routes the timetable doesn't carry (38 directions, 28 numbers) and 181 named OSM bus stops, in the top search, the bus panel search and the map, marked "mapped, no timetable" (`build_osm_bus.py`, `services/osmBuses.ts`, `MappedSheet.tsx`, `geo/mappedRouteLayer.ts`). A mapped stop lists timetabled stops within 900 m. Still no stop named Lawsons Bay, PM Palem or Steel Plant in either source.
- **Fixed:** a place lookup finishing late left its "No places found" under the next query (typing now aborts it). Picking a mapped stop from search while a mapped route was open kept the route.
- **Profile:** square head-and-shoulders crop (all portfolio photos are black and white; ask for a colour photo if wanted), profile header with GitHub (@23335a0504raju) and LinkedIn buttons, then Portfolio, Résumé, LeetCode; less space before the footer.
- **Far hills at Night (fixed):** the hills beyond the painted map are seen only through the haze, which the real sun (below the horizon at 21:00) turned black, so ridge and sky were one black band. At Night the atmosphere now takes the moonlight and is darkened (`lighting.ts`): slate sky, ridge as a skyline. Frame rate equal in alternating runs (about 45-94 fps across four views, old and new within 3 fps).
- **Places the user still has to name:** "few places are missing" may mean more than bus stops; ask which.

## Not yet verified (bus work)

- A real phone (only an emulated 390x844 screen), touch-drag releasing the follow camera, and follow on a phone.
- (Checked 2026-12-15: the route line at Sunset and Night looks right, and with reduced motion it now switches between its near and far versions as the camera climbs or descends; before, it stayed on whichever was showing when the line finished drawing.)
- One-way tags road by road: a wrong tag in OSM would send a bus path the long way round.
- The live site beyond the deployment status and the timetable file loading.

## GitHub

Origin (https://github.com/23335a0504raju/VizagCity.git) was last pushed on 2026-12-16 (night lighting and phone cards). The active `gh` account (`rajuspotmies`) has no write access (403); when the user says to push, switch to the owner account `23335a0504raju` (`gh auth switch -u 23335a0504raju`), push, then switch back. Every push deploys to Vercel.

**Rule (the user, 2026-12-26):** every push goes from the personal account `23335a0504raju` only: switch to it first, then push. Never push while `rajuspotmies` is active; if the switch fails, do not push.

## Waiting on the user

- **Famous places:** which ones besides Simhachalam and Kailasagiri, and what is wrong with each.

## How to test (what worked this session)

- **Scripts are kept in `.data-work/test-scripts/`** (git-ignored, with its own `puppeteer-core`; screenshots go to `./shots`). The question sets are the `q*.json` files there.

- Test server: `VITE_CESIUM_ION_TOKEN=" " npx vite --port 5195 --strictPort --bypass-lock` (started in the background; stop it by its port's process id, not the user's 5173).
- Puppeteer: `puppeteer-core` with the cached Chrome (`~/.cache/puppeteer/chrome/win64-*/chrome-win64/chrome.exe`), launched with `--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist --disable-frame-rate-limit --disable-gpu-vsync`, 1600x900. Open `http://localhost:5195/?explore`, wait for `window.__vizagEngine.initialised`, then `window.__vizag` is the CesiumWidget. Place the camera with `camera.lookAt(Cartesian3.fromDegrees(lon, lat, __vizagEngine.heightAt(lon, lat)), new HeadingPitchRange(h, p, range))` then `lookAtTransform(IDENTITY)` (import Cesium from the page's `/deps/cesium.js` URL). Wait until `globe.tilesLoaded` and the buildings and trees tilesets have loaded before the screenshot.
- App state: `await import('/src/store/useCityStore.ts')` in the page; wait for `isSceneReady` before clicking (the loading screen covers the UI). Restart the test server after editing code: hot reload gives the script a different module instance. On Windows, stopping the background task can leave `node` holding the port; kill it by the port's process id.
- Bus views: freeze `Date.now` to a busy time (e.g. `Date.UTC(2026, 11, 15, 3, 40)` = 09:10 IST). The camera can't go closer than 35 m; for bus close-ups narrow `camera.frustum.fov`.
- Frame rate: count `scene.postRender` over 3-4 s while calling `requestRender()`. The machine is noisy: alternate old and new code (`git stash`) two or three times. Painting a drawn-map tile can be timed with `imageryProvider.paint(w, s, e, n)`.
- Good view spots (lon, lat, heading, pitch, range m): RK close 83.3211 17.7122 320 -28 450; RK shore 83.3228 17.71345 320 -55 160; Rushikonda 83.3853 17.7808 290 -30 600; Yarada 83.2648 17.6534 300 -30 900.

## Rules to keep (from the user)

- **Never read, print or commit `.env.local`** (Cesium token, ORS key). Only append to it when the user asks.
- Don't stop the user's dev server on port 5173. Test servers: `npx vite --port 51xx --strictPort --bypass-lock`; `VITE_CESIUM_ION_TOKEN=" "` forces open-data mode.
- Check pricing, free limits, terms and Vizag coverage before adding any third-party service. No Google Maps Platform. No scraping. Public Overpass only for one-off extracts. Licensed data only, with attribution visible.
- Test any replacement before removing working code.
- Pipeline data is in `.data-work/` (git-ignored). Use the `.venv-data` venv and run scripts with `python -I`.
- Browser checks: a small puppeteer script in the scratchpad (Chrome is cached under `~/.cache/puppeteer/chrome/`; in dev, `window.__vizag` is the widget and `window.__vizagEngine` the engine). Show the user screenshots of visual changes.
- Commit after each finished piece. Never commit secrets.

## Later: UI pass asked for by the user (added 2026-12-25; do after the Sarvam/AI work)

The user will test everything by hand after the AI updates and then give a final report of changes. These are
noted now, to be done later, not this session:

1. **Floating AI assistant for the whole UI.** Today "Ask Vizag" is a button above the landmark bar that opens a
   panel (GuidePanel.tsx), and it only knows buses, routes, places and landmarks. The user wants a proper floating
   assistant that works across the complete UI (it can drive the app's panels and features, not only the map).
2. **Filter and group the right-side rail** (ControlRail.tsx). It shows 12 buttons in one column: Zoom in, Zoom
   out, Reset view, Auto-rotate, Discover, Cinematic tour, Street level, Control Room, City buses, Map data,
   Height data, Miniature lens. Group them (e.g. view / explore / layers) and trim what doesn't belong.
3. **Fix the options that don't work properly.** The user said some rail options are not working properly; which
   ones is not yet known: check each one on desktop and a 390x844 phone, and ask the user for their list.
4. **General UI fixes**, from the user's final report after their manual test.
