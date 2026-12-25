import { useEffect, useRef, useState } from 'react';
import { getLandmark } from '../../data/landmarks';
import { loadBuses, type BusSchedule } from '../../services/buses';
import { askGuide, replyLanguage, type ChatMessage, type GuideCard } from '../../services/guide';
import { chunkText, SarvamError, sayUrl, speak } from '../../services/sarvam';
import { routing } from '../../services/registry';
import { playClip, type Clip } from '../../services/voicePlayer';
import { useCityStore } from '../../store/useCityStore';
import { CloseIcon } from './icons';
import { JourneyList } from './PlanTab';
import { MicButton } from './VoiceSearch';

interface Bubble {
  who: 'you' | 'guide';
  text: string;
  cards?: GuideCard[];
  error?: boolean;
}

// Pairs with buses all day in the timetable: Gajuwaka -> Rushikonda has trips only around 6 am, so it answered "no bus".
const EXAMPLES = [
  'గాజువాక నుండి ఆర్కే బీచ్‌కు బస్సు ఉందా?',
  'कैलासगिरी के बारे में बताइए',
  'How do I get from RK Beach to Simhachalam?',
  routing ? 'How long is the walk from Kailasagiri to Tenneti Park?' : 'Show me bus route 28',
];

/** Plays a reply aloud with Bulbul, piece by piece; returns a stop function. */
function useVoice() {
  const clip = useRef<Clip | null>(null);
  const run = useRef(0);
  const stop = () => {
    run.current++;
    clip.current?.stop();
    clip.current = null;
  };
  const say = async (text: string) => {
    stop();
    const mine = run.current;
    const lang = replyLanguage(text);
    // Pieces under the stream route's 900 characters (a Telugu piece of 600 is ~5 kB of URL).
    for (const part of chunkText(text, 600)) {
      // Streamed: the voice starts while Bulbul is still speaking the rest.
      clip.current = playClip(sayUrl(part, lang));
      let end = await clip.current.done;
      if (mine !== run.current || end === 'stopped') return;
      if (end === 'error') {
        // The stream failed (an old proxy, a refused request): download the clip whole instead.
        const blob = await speak(part, lang, undefined, true);
        if (mine !== run.current) return;
        const url = URL.createObjectURL(blob);
        clip.current = playClip(url);
        end = await clip.current.done;
        URL.revokeObjectURL(url);
        if (mine !== run.current || end === 'stopped') return;
      }
    }
  };
  useEffect(() => stop, []);
  return { say, stop };
}

/**
 * "Ask Vizag": talk or type to the city guide in Telugu, Hindi or English. Saaras hears you, Sarvam 105B decides which
 * of the app's tools to use (bus planner, place search, landmark texts, the map camera), Bulbul speaks the answer, and
 * the real timetable results show under it.
 */
export function GuidePanel() {
  const open = useCityStore((s) => s.guideOpen);
  const setOpen = useCityStore((s) => s.setGuideOpen);
  const drawerOpen = useCityStore((s) => s.isDrawerOpen);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [schedule, setSchedule] = useState<BusSchedule>();
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const voice = useVoice();

  useEffect(() => {
    if (!open) {
      voice.stop();
      return;
    }
    loadBuses().then(setSchedule, () => undefined);
    window.setTimeout(() => inputRef.current?.focus(), 250);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [bubbles, busy]);

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    voice.stop();
    setText('');
    setBubbles((b) => [...b, { who: 'you', text: q }]);
    setBusy(true);
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    try {
      const turn = await askGuide(history, q, ctl.signal);
      setHistory(turn.history);
      setBubbles((b) => [...b, { who: 'guide', text: turn.answer, cards: turn.cards }]);
      if (voiceOn && turn.answer) voice.say(turn.answer).catch(() => undefined);
    } catch (e) {
      if (ctl.signal.aborted) return;
      setBubbles((b) => [...b, { who: 'guide', text: e instanceof SarvamError ? e.message : 'Something went wrong. Please try again.', error: true }]);
    } finally {
      if (!ctl.signal.aborted) setBusy(false);
    }
  };

  const reset = () => {
    abortRef.current?.abort();
    voice.stop();
    setBubbles([]);
    setHistory([]);
    setBusy(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="guide-panel"
        className={`glass-edge absolute right-3 bottom-[72px] z-[24] inline-flex h-11 items-center gap-2 rounded-full bg-ink pr-4 pl-3 text-[13.5px] font-semibold text-white shadow-[0_8px_24px_-6px_rgba(11,31,51,0.55)] transition-all duration-500 ease-[var(--ease-out-soft)] hover:scale-[1.03] md:right-6 md:bottom-[88px] ${
          drawerOpen ? 'md:right-[464px]' : ''
        } ${open ? 'pointer-events-none translate-y-2 opacity-0' : 'opacity-100'}`}
      >
        <span className="grid h-7 w-7 place-items-center rounded-full bg-primary">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
            <path d="M8.5 11h.01M12 11h.01M15.5 11h.01" />
          </svg>
        </span>
        Ask Vizag
        <span className="font-normal text-white/70">· తెలుగు</span>
      </button>

      <section
        id="guide-panel"
        data-panel
        aria-label="Ask Vizag, the city guide"
        aria-hidden={!open}
        inert={!open}
        className={`glass-dark absolute inset-x-2 bottom-2 z-[26] flex max-h-[min(620px,78svh)] flex-col overflow-hidden rounded-[26px] transition-all duration-500 ease-[var(--ease-out-soft)] md:inset-x-auto md:right-6 md:bottom-6 md:w-[410px] ${
          drawerOpen ? 'md:right-[464px]' : ''
        } ${open ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-6 opacity-0'}`}
      >
        <header className="flex flex-none items-center gap-3 border-b border-ink/[0.07] px-4 pt-3.5 pb-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15.5px] font-bold">Ask Vizag</h2>
            <p className="text-[11.5px] text-ink/65">Buses, routes, places and landmarks · Telugu, हिन्दी, English</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setVoiceOn((v) => !v);
              voice.stop();
            }}
            aria-pressed={voiceOn}
            title={voiceOn ? 'Spoken replies on' : 'Spoken replies off'}
            className={`h-8 rounded-full px-2.5 text-[11.5px] font-semibold transition-colors ${voiceOn ? 'bg-primary/15 text-primary' : 'bg-ink/[0.06] text-ink/65'}`}
          >
            {voiceOn ? '🔊 Voice on' : '🔇 Voice off'}
          </button>
          {bubbles.length > 0 && (
            <button type="button" onClick={reset} className="h-8 rounded-full px-2.5 text-[11.5px] font-semibold text-ink/65 hover:bg-ink/[0.06]">
              New
            </button>
          )}
          <button type="button" onClick={() => setOpen(false)} aria-label="Close the guide" className="tap relative grid h-8 w-8 place-items-center rounded-full bg-ink/[0.06]">
            <CloseIcon className="h-4 w-4" />
          </button>
        </header>

        <div ref={listRef} aria-live="polite" className="thin-scrollbar min-h-[120px] flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
          {bubbles.length === 0 && (
            <div>
              <p className="text-[13px] leading-snug text-ink/75">
                Ask about city buses, how to get somewhere, or a landmark. Tap the mic and speak in Telugu, Hindi or English; the answer is spoken back and shown on the map.
              </p>
              <div className="mt-3 flex flex-col gap-1.5">
                {EXAMPLES.map((e) => (
                  <button key={e} type="button" onClick={() => void ask(e)} className="tile rounded-[12px] px-3 py-2 text-left text-[13px] font-medium hover:bg-ink/[0.07] max-md:min-h-11">
                    {e}
                  </button>
                ))}
              </div>
            </div>
          )}
          {bubbles.map((b, i) => (
            <div key={i} className={b.who === 'you' ? 'flex justify-end' : ''}>
              <div
                lang={b.who === 'guide' ? replyLanguage(b.text).slice(0, 2) : undefined}
                className={`max-w-[92%] rounded-[16px] px-3 py-2 text-[13.5px] leading-relaxed ${
                  b.who === 'you' ? 'bg-ink text-white' : b.error ? 'bg-danger/10 text-danger' : 'bg-card text-ink shadow-[0_1px_3px_rgba(11,31,51,0.1)]'
                }`}
              >
                {b.text}
                {b.who === 'guide' && !b.error && (
                  <button type="button" onClick={() => void voice.say(b.text).catch(() => undefined)} className="ml-1.5 text-[11px] font-semibold text-primary hover:underline">
                    ▶ Play
                  </button>
                )}
              </div>
              {b.cards?.map((c, k) => <Card key={k} card={c} schedule={schedule} />)}
            </div>
          ))}
          {busy && <p className="text-[12.5px] text-ink/65">Thinking with Sarvam 105B…</p>}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(text);
          }}
          className="flex flex-none items-center gap-2 border-t border-ink/[0.07] p-2.5"
        >
          <MicButton
            idleLabel="Speak your question in Telugu, Hindi or English"
            className="relative h-10 w-10 flex-none bg-ink/[0.06]"
            spokenOnly
            onHeard={(h) => void ask(h.transcript || h.english)}
            onError={(m) => setBubbles((b) => [...b, { who: 'guide', text: m, error: true }])}
          />
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Ask in any language…"
            aria-label="Your question"
            className="h-10 min-w-0 flex-1 rounded-xl bg-(--glass-well) px-3 text-[16px] shadow-[inset_0_0_0_1px_var(--glass-ring)] outline-none sm:text-sm"
          />
          <button type="submit" disabled={busy || !text.trim()} className="h-10 flex-none rounded-xl bg-primary px-3.5 text-[13px] font-semibold text-white disabled:opacity-45">
            Ask
          </button>
        </form>
        <p className="flex-none px-4 pb-2 text-[10.5px] text-ink/55">Sarvam Saaras (voice) · Sarvam 105B (tools) · Bulbul (speech). Bus times are the published timetable, not live.</p>
      </section>
    </>
  );
}

function Card({ card, schedule }: { card: GuideCard; schedule?: BusSchedule }) {
  if (card.kind === 'journeys') {
    if (!schedule) return null;
    if (!card.direct.length && !card.change.length) return <p className="mt-1.5 text-[12px] text-ink/65">No bus from {card.from} to {card.to} in the next four hours.</p>;
    return (
      <div className="mt-1.5 rounded-[14px] bg-card/70 px-2.5 pb-2">
        {card.direct.length > 0 && <JourneyList title={`${card.from} → ${card.to}`} journeys={card.direct} schedule={schedule} minute={card.minute} />}
        {card.change.length > 0 && <JourneyList title={card.direct.length ? 'Or with a change' : `${card.from} → ${card.to}, one change`} journeys={card.change} schedule={schedule} minute={card.minute} />}
      </div>
    );
  }
  if (card.kind === 'landmark') {
    const l = getLandmark(card.id);
    if (!l) return null;
    return (
      <button type="button" onClick={() => useCityStore.getState().selectLandmark(l.id)} className="mt-1.5 text-[12px] font-semibold text-primary hover:underline">
        Open {l.name} on the map →
      </button>
    );
  }
  if (card.kind === 'route') {
    const km = card.distanceM >= 1000 ? `${(card.distanceM / 1000).toFixed(1)} km` : `${Math.round(card.distanceM / 10) * 10} m`;
    const min = Math.max(1, Math.round(card.durationS / 60));
    const time = min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
    return (
      <div className="mt-1.5 rounded-[14px] bg-card/70 px-3 py-2">
        <p className="text-[12.5px] font-semibold">
          {ROUTE_MODE[card.mode]} {card.from} → {card.to}
        </p>
        <p className="mt-0.5 text-[12.5px] text-ink/75">
          {km} · about {time}
          {card.ascentM !== undefined && card.ascentM >= 5 ? ` · climb ${Math.round(card.ascentM)} m` : ''}
        </p>
        <button
          type="button"
          onClick={() => {
            const st = useCityStore.getState();
            // On a phone the guide covers most of the map: fold it away (the conversation stays) to see the route.
            if (window.innerWidth < 768) st.setGuideOpen(false);
            st.focusRoute();
          }}
          className="mt-1 text-[12px] font-semibold text-primary hover:underline max-md:min-h-9"
        >
          Show the route →
        </button>
        <p className="mt-0.5 text-[10.5px] leading-snug text-ink/55">Typical speeds, no live traffic. {card.attribution}</p>
      </div>
    );
  }
  return <p className="mt-1.5 text-[12px] text-ink/65">📍 {card.name} ({card.note}) shown on the map</p>;
}

const ROUTE_MODE = { walk: '🚶 Walk', cycle: '🚲 Cycle', drive: '🚗 Drive' } as const;
