import { useEffect, useRef, useState, type ReactNode } from 'react';
import { getLandmark } from '../../data/landmarks';
import { loadBuses, type BusSchedule } from '../../services/buses';
import { askGuide, replyLanguage, type ChatMessage, type GuideCard } from '../../services/guide';
import { chunkText, SarvamError, sayUrl, speak } from '../../services/sarvam';
import { routing } from '../../services/registry';
import { playClip, type Clip } from '../../services/voicePlayer';
import { selectSheetOpen, useCityStore } from '../../store/useCityStore';
import { ArrowIcon, BusIcon, CloseIcon, PinIcon, WalkIcon } from './icons';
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
  const sheetOpen = useCityStore(selectSheetOpen);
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

  const lastReply = [...bubbles].reverse().find((b) => b.who === 'guide');
  const replies = bubbles.filter((b) => b.who === 'guide' && !b.error).length;

  return (
    <>
      {/* Closed: a launcher. With a conversation, the latest reply (or "Thinking…") shows in it, so the guide can fold
          away beside a card and still be read at a glance. */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-controls="guide-panel"
        aria-label={bubbles.length ? `Open Ask Vizag: ${replies} ${replies === 1 ? 'reply' : 'replies'}` : 'Open Ask Vizag, the city guide'}
        className={`absolute right-3 bottom-[72px] z-[24] flex max-w-[min(360px,calc(100%-24px))] items-center gap-2.5 rounded-full bg-ink py-1.5 pr-4 pl-1.5 text-left text-white shadow-[0_10px_28px_-8px_rgba(11,31,51,0.6)] ring-1 ring-white/10 transition-all duration-500 ease-[var(--ease-out-soft)] hover:-translate-y-0.5 md:bottom-[88px] ${
          sheetOpen ? 'max-md:top-[78px] max-md:right-2.5 max-md:bottom-auto md:right-(--slot-clear)' : 'md:right-6'
        } ${open ? 'pointer-events-none translate-y-2 opacity-0' : 'opacity-100'}`}
      >
        <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-accent">
          <ChatIcon className="h-4 w-4" />
        </span>
        {bubbles.length === 0 ? (
          <span className="text-[13.5px] font-semibold whitespace-nowrap">
            Ask Vizag <span className="font-normal text-white/70">· తెలుగు · हिन्दी</span>
          </span>
        ) : (
          <span className="min-w-0">
            <span className="block text-[11px] font-semibold tracking-wide text-white/60 uppercase">Ask Vizag</span>
            <span className="block truncate text-[13px] font-medium">{busy ? 'Thinking…' : (lastReply?.text ?? 'Continue the conversation')}</span>
          </span>
        )}
      </button>

      <section
        id="guide-panel"
        data-panel
        aria-label="Ask Vizag, the city guide"
        aria-hidden={!open}
        inert={!open}
        className={`glass-dark absolute inset-x-2 bottom-2 z-[26] flex max-h-[min(660px,82svh)] flex-col overflow-hidden rounded-[28px] transition-all duration-500 ease-[var(--ease-out-soft)] md:inset-x-auto md:top-[90px] md:right-5 md:bottom-5 md:max-h-none md:w-(--sheet-w) md:rounded-[32px] ${
          open ? 'translate-x-0 translate-y-0 opacity-100' : 'pointer-events-none translate-y-6 opacity-0 md:translate-x-16 md:translate-y-0'
        }`}
      >
        <header className="flex flex-none items-center gap-3 border-b border-ink/[0.07] py-3 pr-3 pl-4">
          <span className="grid h-10 w-10 flex-none place-items-center rounded-[14px] bg-gradient-to-br from-primary to-[#1597c4] text-white shadow-[0_6px_14px_-6px_rgba(14,107,168,0.7)]">
            <ChatIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[16px] leading-tight font-bold">Ask Vizag</h2>
            <p className="truncate text-[12px] text-ink/60">Your city guide · తెలుగు · हिन्दी · English</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setVoiceOn((v) => !v);
              voice.stop();
            }}
            aria-pressed={voiceOn}
            aria-label={voiceOn ? 'Spoken replies on. Turn off' : 'Spoken replies off. Turn on'}
            title={voiceOn ? 'Spoken replies: on' : 'Spoken replies: off'}
            className={`tap relative grid h-9 w-9 place-items-center rounded-full transition-colors ${voiceOn ? 'bg-primary/10 text-primary' : 'text-ink/50 hover:bg-ink/[0.06]'}`}
          >
            <SpeakerIcon off={!voiceOn} className="h-[18px] w-[18px]" />
          </button>
          {bubbles.length > 0 && (
            <button type="button" onClick={reset} aria-label="New conversation" title="New conversation" className="tap relative grid h-9 w-9 place-items-center rounded-full text-ink/60 hover:bg-ink/[0.06] hover:text-ink">
              <NewChatIcon className="h-[18px] w-[18px]" />
            </button>
          )}
          <button type="button" onClick={() => setOpen(false)} aria-label="Close the guide" title="Close" className="tap relative grid h-9 w-9 place-items-center rounded-full text-ink/60 hover:bg-ink/[0.06] hover:text-ink">
            <CloseIcon className="h-[18px] w-[18px]" />
          </button>
        </header>

        <div ref={listRef} aria-live="polite" className="thin-scrollbar min-h-[140px] flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {bubbles.length === 0 && (
            <div>
              <p className="text-[15px] font-bold">Namaskaram! What would you like to know?</p>
              <p className="mt-1 text-[13px] leading-snug text-ink/65">
                Buses, the way somewhere, or a landmark&apos;s story. Type or tap the mic and speak in Telugu, Hindi or English: the answer is spoken and shown on the map.
              </p>
              <p className="mt-4 mb-2 text-[11px] font-semibold tracking-wider text-ink/50 uppercase">Try asking</p>
              <div className="flex flex-col gap-2">
                {EXAMPLES.map((e, i) => {
                  const Icon = EXAMPLE_ICONS[i] ?? ChatIcon;
                  return (
                    <button
                      key={e}
                      type="button"
                      onClick={() => void ask(e)}
                      className="group flex min-h-12 w-full items-center gap-3 rounded-[14px] bg-card px-3 py-2 text-left text-[13.5px] font-medium shadow-[0_0_0_1px_rgba(11,31,51,0.09)] transition-[box-shadow,background-color] hover:bg-primary/[0.04] hover:shadow-[0_0_0_1px_rgba(14,107,168,0.35)]"
                    >
                      <span className="grid h-8 w-8 flex-none place-items-center rounded-[10px] bg-primary/[0.08] text-primary">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">{e}</span>
                      <ArrowIcon className="h-4 w-4 flex-none text-ink/30 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {bubbles.map((b, i) =>
            b.who === 'you' ? (
              <div key={i} className="flex justify-end">
                <p className="max-w-[85%] rounded-[18px] rounded-br-[6px] bg-primary px-3.5 py-2 text-[14px] leading-relaxed text-white">{b.text}</p>
              </div>
            ) : (
              <div key={i} className="flex gap-2.5">
                <span className={`mt-0.5 grid h-7 w-7 flex-none place-items-center rounded-full ${b.error ? 'bg-danger/10 text-danger' : 'bg-accent/[0.12] text-accent-deep'}`}>
                  <ChatIcon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p
                    lang={replyLanguage(b.text).slice(0, 2)}
                    className={`rounded-[18px] rounded-tl-[6px] px-3.5 py-2.5 text-[14px] leading-relaxed ${b.error ? 'bg-danger/[0.07] text-danger' : 'bg-paper text-ink'}`}
                  >
                    {b.text}
                  </p>
                  {!b.error && (
                    <button type="button" onClick={() => void voice.say(b.text).catch(() => undefined)} className="mt-1 inline-flex h-8 items-center gap-1.5 rounded-full px-2 text-[12px] font-semibold text-primary hover:bg-primary/[0.08]">
                      <SpeakerIcon className="h-3.5 w-3.5" />
                      Listen
                    </button>
                  )}
                  {b.cards?.map((c, k) => <Card key={k} card={c} schedule={schedule} />)}
                </div>
              </div>
            ),
          )}
          {busy && (
            <div className="flex items-center gap-2.5" role="status">
              <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-accent/[0.12] text-accent-deep">
                <ChatIcon className="h-3.5 w-3.5" />
              </span>
              <span className="inline-flex items-center gap-1 rounded-[18px] rounded-tl-[6px] bg-paper px-3.5 py-3" aria-label="Thinking">
                {[0, 150, 300].map((d) => (
                  <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink/40" style={{ animationDelay: `${d}ms` }} />
                ))}
              </span>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(text);
          }}
          className="flex-none border-t border-ink/[0.07] px-3 pt-3 pb-2"
        >
          <div className="flex items-center gap-1 rounded-[20px] bg-paper p-1 shadow-[inset_0_0_0_1px_rgba(11,31,51,0.1)] transition-shadow focus-within:shadow-[inset_0_0_0_1.5px_rgba(14,107,168,0.55)]">
            <MicButton
              idleLabel="Speak your question in Telugu, Hindi or English"
              className="relative h-10 w-10 flex-none"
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
              className="h-10 min-w-0 flex-1 bg-transparent px-1 text-[16px] outline-none placeholder:text-ink/45 sm:text-[14px]"
            />
            <button
              type="submit"
              disabled={busy || !text.trim()}
              aria-label="Ask"
              title="Ask"
              className="grid h-10 w-10 flex-none place-items-center rounded-full bg-primary text-white transition-colors hover:bg-primary-deep disabled:bg-ink/[0.08] disabled:text-ink/35"
            >
              <SendIcon className="h-[18px] w-[18px]" />
            </button>
          </div>
          <p className="mt-2 px-1 text-center text-[10.5px] leading-snug text-ink/50">
            Powered by Sarvam AI: Saaras, Sarvam 105B, Bulbul. Bus times are the published timetable, not live.
          </p>
        </form>
      </section>
    </>
  );
}

const cardBox = 'mt-2 rounded-[16px] bg-card p-3 shadow-[0_0_0_1px_rgba(11,31,51,0.09),0_4px_12px_-6px_rgba(16,42,72,0.18)]';

function Card({ card, schedule }: { card: GuideCard; schedule?: BusSchedule }) {
  if (card.kind === 'journeys') {
    if (!schedule) return null;
    if (!card.direct.length && !card.change.length) return <p className={`${cardBox} text-[12.5px] text-ink/65`}>No bus from {card.from} to {card.to} in the next four hours.</p>;
    return (
      <div className={`${cardBox} px-2.5 pt-1 pb-2`}>
        {card.direct.length > 0 && <JourneyList title={`${card.from} → ${card.to}`} journeys={card.direct} schedule={schedule} minute={card.minute} />}
        {card.change.length > 0 && <JourneyList title={card.direct.length ? 'Or with a change' : `${card.from} → ${card.to}, one change`} journeys={card.change} schedule={schedule} minute={card.minute} />}
      </div>
    );
  }
  if (card.kind === 'landmark') {
    const l = getLandmark(card.id);
    if (!l) return null;
    return (
      <button
        type="button"
        onClick={() => useCityStore.getState().selectLandmark(l.id)}
        className={`${cardBox} group flex w-full items-center gap-3 text-left transition-shadow hover:shadow-[0_0_0_1px_rgba(14,107,168,0.4)]`}
      >
        <span className="grid h-9 w-9 flex-none place-items-center rounded-[11px] bg-primary/[0.08] text-primary">
          <PinIcon className="h-[18px] w-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-semibold">{l.name}</span>
          <span className="block text-[12px] text-ink/60">Open its card on the map</span>
        </span>
        <ArrowIcon className="h-4 w-4 text-ink/30 group-hover:text-primary" />
      </button>
    );
  }
  if (card.kind === 'route') {
    const km = card.distanceM >= 1000 ? `${(card.distanceM / 1000).toFixed(1)} km` : `${Math.round(card.distanceM / 10) * 10} m`;
    const min = Math.max(1, Math.round(card.durationS / 60));
    const time = min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
    const { label, Icon } = ROUTE_MODE[card.mode];
    return (
      <div className={cardBox}>
        <div className="flex items-center gap-2">
          <span className="inline-flex h-6 items-center gap-1 rounded-full bg-primary/[0.08] px-2 text-[11.5px] font-semibold text-primary">
            <Icon className="h-3.5 w-3.5" />
            {label}
          </span>
          <span className="min-w-0 truncate text-[12.5px] font-medium text-ink/70">
            {card.from} → {card.to}
          </span>
        </div>
        <p className="mt-2 flex items-baseline gap-3">
          <span className="text-[18px] font-bold tracking-tight">{km}</span>
          <span className="text-[15px] font-semibold text-ink/80">about {time}</span>
          {card.ascentM !== undefined && card.ascentM >= 5 && <span className="text-[12.5px] text-ink/60">climb {Math.round(card.ascentM)} m</span>}
        </p>
        <button
          type="button"
          onClick={() => {
            const st = useCityStore.getState();
            // On a phone the guide covers most of the map: fold it away (the conversation stays) to see the route.
            if (window.innerWidth < 768) st.setGuideOpen(false);
            st.focusRoute();
          }}
          className="mt-2.5 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-[12px] bg-primary/[0.08] text-[13px] font-semibold text-primary transition-colors hover:bg-primary/[0.14]"
        >
          Show the route on the map
          <ArrowIcon className="h-4 w-4" />
        </button>
        <p className="mt-2 text-[10.5px] leading-snug text-ink/50">Typical speeds, no live traffic. {card.attribution}</p>
      </div>
    );
  }
  return (
    <p className={`${cardBox} flex items-center gap-2.5 text-[12.5px] text-ink/75`}>
      <PinIcon className="h-4 w-4 flex-none text-primary" />
      <span>
        <b className="font-semibold text-ink">{card.name}</b> ({card.note}) is shown on the map
      </span>
    </p>
  );
}

type IconProps = { className?: string };
const svg = (children: ReactNode, width = 1.9) => {
  const Icon = ({ className }: IconProps) => (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
  return Icon;
};
const ChatIcon = svg(
  <>
    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
    <path d="M8.5 11h.01M12 11h.01M15.5 11h.01" />
  </>,
  2,
);
const SendIcon = svg(<path d="M12 19V5M6 11l6-6 6 6" />, 2.2);
const NewChatIcon = svg(<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" />);
function SpeakerIcon({ off = false, className }: IconProps & { off?: boolean }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      {off ? <path d="m16 9 5 6M21 9l-5 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />}
    </svg>
  );
}
const CycleIcon = svg(
  <>
    <circle cx="6" cy="16" r="3.5" />
    <circle cx="18" cy="16" r="3.5" />
    <path d="M6 16l4-7h5l3 7M10 9 8.5 6H7M15 9l-1.5-3H16" />
  </>,
);
const CarIcon = svg(
  <>
    <path d="M5 16V11l2-5h10l2 5v5M3 16h18v2H3zM5 11h14" />
    <circle cx="7.5" cy="13.5" r=".6" />
    <circle cx="16.5" cy="13.5" r=".6" />
  </>,
);

const ROUTE_MODE = { walk: { label: 'Walk', Icon: WalkIcon }, cycle: { label: 'Cycle', Icon: CycleIcon }, drive: { label: 'Drive', Icon: CarIcon } } as const;
/** One icon per example question: a bus question, a landmark, a bus trip, a walk (or a bus route without routing). */
const EXAMPLE_ICONS = [BusIcon, PinIcon, BusIcon, routing ? WalkIcon : BusIcon];
