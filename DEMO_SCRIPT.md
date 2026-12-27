# Demo video script: Vizag 3D + Sarvam AI (2 minutes)

For the final submission of the Sarvam AI Year-End Hackathon. About 290 spoken words in 120 s (2.4 words a
second, an easy pace). Every step below was tried in the app on 2026-12-25 and works; the numbers are measured,
not estimated. Times on screen will differ from the ones written here (they come from the timetable at the moment
you record).

---

## Before you record

- **Record between 06:00 and 21:00 IST.** The bus answers come from the published timetable; late at night there
  are none.
- **Warm the site first.** Right after a deploy, Vercel's CDN can stall the first big downloads. Open the live site
  once, wait for the city, then reload; record from the second load.
- **Desktop browser at 1440x900** (or 1920x1080), zoom 100 %, no other tabs in the bar. Headset mic so the app's
  voice doesn't feed back into the mic.
- **Voice on** in the Ask Vizag panel. Landmark narration language: Telugu (the Listen picker remembers it).
- **Do one full dry run.** If a voice question mishears, type it instead and keep going: the typed path is the
  same guide.
- Check Vercel has `SARVAM_API_KEY`, and `ORS_API_KEY` + `VITE_ORS_BASE_URL=/api/ors` for the walking question.
- Screen recorder: OBS or the Windows Game Bar (Win+Alt+R), with system audio on so the app's voice is recorded.

---

## 0:00-0:15 · The problem

**Screen:** the landing page, the 3D city slowly turning behind the title.

**Say:**
> Vizag is my city. Most people here think and talk in Telugu, but maps and bus apps expect you to type in
> English, and they can't tell you the story of the place you're standing in.

## 0:15-0:30 · The one-liner

**Screen:** click **Explore the city**; the camera flies over the coast and the buildings.

**Say:**
> This is Vizag 3D: a real 3D map of Visakhapatnam, with 242,709 buildings, the real terrain and the city's
> buses. For this hackathon I gave it a voice with Sarvam AI, so you can just ask it, in Telugu, Hindi or English.

## 0:30-1:20 · Live demo

**1. A bus question in Telugu, by voice (0:30-0:48)**

- **Do:** click **Ask Vizag**, tap the mic and say:
  **గాజువాక నుండి ఆర్కే బీచ్‌కు బస్సు ఉందా?**
  (*Gājuvāka nunḍi R-K Beach-ku bassu undā?* "Is there a bus from Gajuwaka to RK Beach?")
- **Show:** the mic stops by itself; the answer appears in Telugu and is spoken; the timetable cards (route OR92,
  stops, times) and the map moves to Gajuwaka.
- **Say (while it answers):**
> It heard me in Telugu, looked up the real timetable, and answered in Telugu. The bus numbers and times come
> from the app's own data, not from the model's memory.

**2. A walk, in English (0:48-0:58)**

- **Do:** type or say **How long is the walk from Kailasagiri to Tenneti Park?**
- **Show:** the route drawn down the hill on the 3D map; the card: 3.7 km, about 45 min.
- **Say:**
> Ask how to walk, cycle or drive, and it draws the real route on the map.

**3. Hindi (0:58-1:05)**

- **Do:** tap the example **कैलासगिरी के बारे में बताइए** ("Tell me about Kailasagiri").
- **Say:**
> In Hindi too. And it only tells verified facts from the landmark's own page.

**4. Listen to a landmark (1:05-1:13)**

- **Do:** close the guide, click **Kailasagiri** in the landmark bar, then **Listen** (Telugu).
- **Show:** the Telugu text with the sentence being read highlighted.
- **Say:**
> Every landmark's story can be heard in Telugu, Hindi or English.

**5. The guide runs the app (1:13-1:20)**

- **Do:** in Ask Vizag, say **రాత్రి మోడ్ చూపించు** (*Rātri mōḍ chūpinchu*, "Show night mode").
- **Show:** the city switches to night. (Tested 2026-12-27: it also starts the tour, hides map names, turns buses
  on and opens directions, in all three languages.)
- **Say:**
> It doesn't just answer: it runs the app. Night mode, the tour, the layers, directions.

**Optional, if you have time: directions you can hear.** Type **Kancharapalem to RTC Complex** in the top search
box. The Directions panel opens with A and B on the map and the best bus drawn. Pick **తెలుగు** and tap **Listen**:
it reads the way (at 09:10 it was "take bus 300C at about 9:13 am…") in Telugu, from the timetable, not from a model.

## 1:20-1:40 · How Sarvam powers it

**Screen:** a simple slide or the README's table, or keep the map with the guide open. Optional overlay text:
*Saaras v4 · Sarvam 105B · Bulbul v3 + v4 Flash · Sarvam Translate · Transliterate*

**Say:**
> Five Sarvam APIs. Saaras v4 hears the question, with Vizag's place names as keyterms. Sarvam 105B decides which
> of thirteen tools to call: the bus planner, live buses, directions, places, landmarks, trip plans and the app itself. Bulbul v4 Flash speaks the
> answer as a stream, so the voice starts in under a second. And the landmark stories were translated with Sarvam
> Translate and voiced with Bulbul once, so listening costs nothing per visitor.

(Facts behind it: 13 tools in `src/services/guide.ts`; the voice starts 0.8-1.0 s after the answer shows, measured;
42 pre-made clips, 8.4 MB, about ₹108 once; the key stays on the server, in `api/sarvam.js`.)

## 1:40-2:00 · What's next

**Screen:** the Ask Vizag panel, or a slow orbit of RK Beach at sunset (Sunset button).

**Say:**
> Next, I want it to speak more of India's languages, Sarvam already covers eleven, and to give live bus
> arrivals, not only the timetable. Vizag 3D: ask your city anything, in your own language. Thank you.

---

## If you run short of time

Cut, in this order: the optional directions step, Hindi (3), then the app control (5). Keep the Telugu bus question: it shows Saaras, 105B's tool
calling and Bulbul in one take.

## Honest wording, if the judges ask

- Bus times are the **published APSRTC timetable**, not live tracking (the app says so in the panel).
- Walking and driving times are openrouteservice's typical speeds, **no live traffic**.
- The 3D city predates the hackathon (disclosed in the README); everything Sarvam was built from 2026-12-25.
