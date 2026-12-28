# Demo video script: Vizag 3D + Sarvam AI (2 minutes)

For the final submission of the Sarvam AI Year-End Hackathon. The steps in "Live demo" were run in this order on the
live site and on the local build on 2026-12-28; the waits and speaking times below are measured. Bus numbers and times
on screen will differ from the ones here (they come from the timetable at the moment you record).

---

## Before you record

- **Record between 06:00 and 21:00 IST.** The bus answers come from the published timetable; late at night there
  are none.
- **Warm the site first.** Right after a deploy, Vercel's CDN can stall the first big downloads. Open the live site
  once, wait for the city, then reload; record from the second load. The ground shows first and the **buildings about
  10 seconds later**: start recording when the buildings are there.
- **Desktop browser at 1440x900** (or 1920x1080), zoom 100 %, no other tabs in the bar. Headset mic so the app's
  voice doesn't feed back into the mic.
- **Voice on** in the Ask Vizag panel. Landmark narration language: Telugu (the Listen picker remembers it).
- **Do one full dry run.** If a voice question mishears, type it instead and keep going: the typed path is the
  same guide.
- Check Vercel has `SARVAM_API_KEY`, and `ORS_API_KEY` + `VITE_ORS_BASE_URL=/api/ors` for the walking question.
- Screen recorder: OBS or the Windows Game Bar (Win+Alt+R), with system audio on so the app's voice is recorded.

---

## 0:00-0:12 · The problem

**Screen:** the landing page, the 3D city slowly turning behind the title.

**Say:**
> Vizag is my city. Most people here think and talk in Telugu, but maps and bus apps expect you to type in English.

## 0:12-0:25 · The one-liner

**Screen:** click **Explore the city**; the camera flies over the coast and the buildings.

**Say:**
> This is Vizag 3D: the real city in 3D, 242,709 buildings and its city buses. For this hackathon I gave it a voice
> with Sarvam AI. So let me just ask it.

## 0:25-1:35 · Live demo

The guide's spoken answers are longer than a video needs: a bus answer about 20 s, the walk about 15 s, night mode
about 6 s. Let the first sentence be heard, then tap **Stop** (next to "Speaking…") and talk.

**1. A bus question in Telugu, by voice (0:25-0:55)**

- **Do:** click **Ask Vizag**, tap the orb and say:
  **గాజువాక నుండి ఆర్కే బీచ్‌కు బస్సు ఉందా?**
  (*Gājuvāka nunḍi R-K Beach-ku bassu undā?* "Is there a bus from Gajuwaka to RK Beach?")
- **Show:** the mic stops by itself; about 4 s later the answer is there in Telugu and spoken; A and B pins, the best
  bus (99 when tested) drawn between them, and every bus with its times in the card.
- **Say (while it thinks, then after Stop):**
> It heard Telugu, looked up the real timetable, and answered in Telugu. The bus numbers and times come from the
> app's data. Any number the data doesn't have is not allowed into the answer.

**2. A follow-up (0:55-1:10)**

- **Do:** say or type **తిరిగి రావడానికి బస్సు ఉందా?** (*Tirigi rāvaḍāniki bassu undā?* "Is there a bus back?")
- **Show:** no place was named, yet A and B swap and the bus back is drawn. The answer takes 1-3 s.
- **Say:**
> I didn't say from where. It remembers, and plans the way back.

**3. A walk, in Hindi (1:10-1:25)**

- **Do:** type **कैलासगिरी से टेनेटी पार्क पैदल कितनी दूर है?** ("How far is it on foot from Kailasagiri to Tenneti Park?")
- **Show:** the route winding down the hill in 3D; the card: 3.7 km, about 45 min.
- **Say:**
> Hindi works too, and it draws the real path down the hill.

**4. The guide runs the app (1:25-1:35)**

- **Do:** say or type **రాత్రి మోడ్ చూపించు** (*Rātri mōḍ chūpinchu*, "Show night mode").
- **Show:** the city switches to night.
- **Say:**
> And it runs the app itself: night mode, the tour, the layers.

**Optional, if you have time:**

- **Listen to a landmark:** close the guide, click **Kailasagiri** in the landmark bar, then **Listen** (తెలుగు). The
  sentence being read is highlighted.
- **Directions you can hear:** type **Kancharapalem to RTC Complex** in the top search box, pick **తెలుగు** and tap
  **Listen**: it reads the way from the timetable, not from a model.

## 1:35-1:52 · How Sarvam powers it

**Screen:** keep the night city with the guide open. Optional overlay text:
*Saaras v4 · Sarvam 105B · Bulbul v3 + v4 Flash · Sarvam Translate · Transliterate*

**Say:**
> Five Sarvam APIs. Saaras hears the question. Sarvam 105B picks from fourteen tools: buses, directions, places,
> landmarks, trips and the app itself. Bulbul speaks the answer. Translate and Transliterate handle the rest.

(Facts behind it: 14 tools in `src/services/guide.ts`; the voice starts about 1 s after the answer shows, measured;
42 pre-made landmark clips, 8.4 MB, about ₹108 once; the key stays on the server, in `api/sarvam.js`.)

## 1:52-2:00 · Close

**Say:**
> Vizag 3D: ask your city anything, in your own language. Thank you.

---

## If you run short of time

Cut, in this order: the optional steps, the Hindi walk (3), then the app control (4). Keep the Telugu bus question and
its follow-up: together they show Saaras, 105B's tool calling and memory, and Bulbul.

## Honest wording, if the judges ask

- Bus times are the **published APSRTC timetable**. Live GPS is separate: green-ringed buses on the map and the green
  "Live bus at … about" lines, from an unofficial feed that covers only some buses. Do not say every bus is live.
- Walking and driving times are openrouteservice's typical speeds, **no live traffic**.
- The 3D city predates the hackathon (disclosed in the README); everything Sarvam was built from 2026-12-25.
