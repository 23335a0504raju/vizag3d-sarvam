import { useEffect, useRef, useState, type ReactNode, useId } from 'react';
import { getLandmark } from '../../data/landmarks';
import { loadBuses, type BusSchedule } from '../../services/buses';
import { askGuide, replyLanguage, type ChatMessage, type GuideCard } from '../../services/guide';
import type { LiveSeen } from '../../services/guideLive';
import { ageText } from '../../services/liveBuses';
import { chunkText, SarvamError, SAY_STALL_S, sayUrl, speak } from '../../services/sarvam';
import { routing } from '../../services/registry';
import { playClip, type Clip } from '../../services/voicePlayer';
import { selectSheetOpen, useCityStore, withGuideKept } from '../../store/useCityStore';
import { ArrowIcon, BusIcon, CloseIcon, PinIcon, WalkIcon } from './icons';
import { JourneyGuide } from './GuideJourney';
import { AbList } from './AbList';
import { GuideStory } from './GuideStory';
import { LONG, useVoiceCapture } from './VoiceSearch';
import { ORB_CORAL, ORB_SEA, VoiceOrb } from './VoiceOrb';
import { SheetGrip3, useIsPhone, type Sheet3 } from './PhoneSheet';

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
  'Which bus goes from RK Beach to Simhachalam?',
  routing ? 'How long is the walk from Kailasagiri to Tenneti Park?' : 'Show me bus route 10K',
];

/** Plays a reply aloud with Bulbul, piece by piece; returns a stop function. */
function useVoice() {
  const clip = useRef<Clip | null>(null);
  const run = useRef(0);
  const [speaking, setSpeaking] = useState(false);
  const stop = () => {
    run.current++;
    clip.current?.stop();
    clip.current = null;
    setSpeaking(false);
  };
  const say = async (text: string) => {
    stop();
    const mine = run.current;
    setSpeaking(true);
    try {
      const lang = replyLanguage(text);
      // Pieces under the stream route's 900 characters (a Telugu piece of 600 is ~5 kB of URL).
      for (const part of chunkText(text, 600)) {
        // Streamed: the voice starts while Bulbul is still speaking the rest.
        clip.current = playClip(sayUrl(part, lang), SAY_STALL_S);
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
    } finally {
      if (mine === run.current) setSpeaking(false);
    }
  };
  useEffect(() => stop, []);
  return { say, stop, speaking };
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
  // Phone: the trip plan's sheet runs under the launcher's corner; it moves up as it does for a card.
  const tripUp = useCityStore((s) => s.isExploring && s.tripOpen);
  // On a phone the bus sheet fills the bottom left; the launcher shrinks to its orb in the column beside it.
  const busSheet = useCityStore((s) => s.isExploring && ((s.busesOn && s.busSheet) || s.discoverOpen));
  // Discover and Map data reach down to the launcher: its reply bubble would cover their last rows.
  const sidePanel = useCityStore((s) => s.isExploring && (s.discoverOpen || s.dataPanelOpen));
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
  // On a phone the guide is a bottom sheet: it opens as a peek (the latest line and the input) so the map stays in
  // view, grows to half when an answer brings cards, and to nearly full on a drag.
  const phone = useIsPhone();
  const [size, setSize] = useState<Sheet3>('peek');
  const peek = phone && size === 'peek';

  useEffect(() => {
    if (!open) {
      voice.stop();
      return;
    }
    setSize('peek');
    loadBuses().then(setSchedule, () => undefined);
    // Not on a phone: its keyboard would cover the map before anything is asked.
    if (!window.matchMedia('(max-width: 767px)').matches) window.setTimeout(() => inputRef.current?.focus(), 250);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    // A new reply: show its first line (its cards follow below); your own question or the typing dots: the bottom.
    const last = list.querySelector<HTMLElement>('[data-msg]:last-of-type');
    if (!busy && last?.dataset.msg === 'guide') list.scrollTo({ top: last.offsetTop - 8, behavior: 'smooth' });
    else list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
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
      // Cards (buses, places, a route) need room: a phone sheet grows from its peek to half.
      if (turn.cards.length) setSize((v) => (v === 'peek' ? 'half' : v));
      // A story read aloud takes the speaker: the reply is only shown.
      if (voiceOn && turn.answer && !turn.cards.some((c) => c.kind === 'story')) voice.say(turn.answer).catch(() => undefined);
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
  const [preview, setPreview] = useState<Bubble | undefined>();
  const mic = useVoiceCapture({
    spokenOnly: true,
    ...LONG,
    onHeard: (h) => void ask(h.transcript || h.english),
    onError: (m) => setBubbles((b) => [...b, { who: 'guide', text: m, error: true }]),
  });

  // What the agent is doing, for the orb and the status line.
  const phase: Phase =
    mic.state === 'recording' ? 'listening' : mic.state === 'asking' ? 'asking' : mic.state === 'working' ? 'hearing' : busy ? 'thinking' : voice.speaking ? 'speaking' : 'idle';
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  // Listening follows the real mic level. While a reply is spoken the motion is a pattern of syllables and pauses:
  // routing the shared player through Web Audio to measure it can silence playback on iPhone.
  const activity = () => {
    const t = performance.now() / 1000;
    switch (phaseRef.current) {
      case 'listening':
        return Math.min(1, mic.level.current * 7);
      case 'speaking': {
        const phrase = Math.max(0, Math.sin(t * 0.9));
        const syllable = Math.max(0, Math.sin(t * 9.1 + Math.sin(t * 2.3)));
        return 0.18 + phrase * (0.1 + syllable ** 2 * 0.55);
      }
      case 'hearing':
      case 'thinking':
        return 0.22 + 0.12 * Math.sin(t * 3);
      default:
        return 0;
    }
  };
  const orbColors = phase === 'listening' || phase === 'asking' ? ORB_CORAL : ORB_SEA;
  const talk = () => {
    voice.stop();
    mic.toggle();
  };
  const empty = bubbles.length === 0;

  return (
    <>
      {/* A round floating launcher in the corner, as chat widgets are on most sites. With a conversation the latest
          reply (or "thinking") shows in a small bubble beside it, so the guide can fold away beside a card and still be
          read at a glance; its × hides the bubble until the next reply. On desktop the launcher stays while the panel is
          open and closes it; on phones the panel is a sheet over it. */}
      <div
        className={`pointer-events-none absolute right-3 bottom-[72px] z-[24] flex items-end gap-2.5 transition-all *:pointer-events-auto md:flex-col md:gap-3 duration-500 ease-[var(--ease-out-soft)] md:bottom-6 ${
          // The box is as wide as the reply bubble and as tall as bubble and button: only they take clicks, not the gaps
          // (on a wide screen its empty corner sat over the landmark strip's last names).
          // One right-hand class at a time: with both, md:right-6 won and the launcher sat on the card's corner.
          sheetOpen ? 'max-md:top-[78px] max-md:right-2.5 max-md:bottom-auto max-md:items-start md:right-(--slot-clear)' : tripUp ? 'max-md:top-[78px] max-md:right-2.5 max-md:bottom-auto max-md:items-start md:right-6' : 'md:right-6'
        } ${busSheet && !sheetOpen && !tripUp ? 'max-md:right-2.5 max-md:bottom-[76px]' : ''} ${open ? 'max-md:translate-y-2 max-md:opacity-0 max-md:*:pointer-events-none' : ''}`}
      >
        {!open && !empty && !sidePanel && preview !== lastReply && (
          <div
            className={`glass relative mb-1.5 flex max-w-[min(280px,calc(100vw-110px))] md:mb-0 md:max-w-[300px] items-start gap-1 rounded-2xl rounded-br-md py-2 pr-1.5 pl-3 shadow-[0_14px_32px_-12px_rgba(16,42,72,0.45)] ${
              sheetOpen || busSheet ? 'max-md:hidden' : ''
            }`}
          >
            <button type="button" onClick={() => setOpen(true)} className="min-w-0 flex-1 text-left">
              <span className="block text-[11px] font-semibold text-primary">{busy ? 'Ask Vizag is thinking…' : 'Ask Vizag'}</span>
              <span className="line-clamp-2 text-[12.5px] leading-snug text-ink/80">
                {busy ? 'Sarvam 105B is looking it up' : (lastReply?.text ?? '')}
              </span>
            </button>
            {!busy && (
              <button
                type="button"
                onClick={() => setPreview(lastReply)}
                aria-label="Hide this reply"
                className="tap grid h-6 w-6 flex-none place-items-center rounded-full text-ink/45 hover:bg-ink/[0.06]"
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls="guide-panel"
          aria-label={open ? 'Close Ask Vizag' : empty ? 'Open Ask Vizag, the voice guide' : `Open Ask Vizag: ${lastReply?.text.slice(0, 80) ?? ''}`}
          title={open ? 'Close Ask Vizag' : 'Ask Vizag · voice guide, powered by Sarvam AI'}
          className="glass relative grid h-[60px] w-[60px] flex-none place-items-center rounded-full shadow-[0_16px_36px_-12px_rgba(16,42,72,0.55)] transition-transform duration-300 hover:-translate-y-0.5 hover:shadow-[0_0_0_1px_rgba(14,107,168,0.35),0_16px_36px_-10px_rgba(16,42,72,0.5)] active:scale-95"
        >
          {open ? (
            <CloseIcon className="h-5 w-5 text-ink/70" />
          ) : (
            <VoiceOrb getActivity={busy ? activity : undefined} calm={0.35} className="w-[52px]" />
          )}
          {!open && busy && <span className="absolute top-0.5 right-0.5 h-3 w-3 animate-pulse rounded-full border-2 border-white bg-primary" />}
        </button>
      </div>

      <section
        id="guide-panel"
        data-panel
        aria-label="Ask Vizag, the voice guide"
        aria-hidden={!open}
        inert={!open}
        data-size={size}
        className={`glass-dark absolute inset-x-2 bottom-2 z-[26] flex ${phone ? (size === 'full' ? 'h-[80svh]' : size === 'half' ? 'h-[52svh]' : '') : ''} flex-col overflow-hidden rounded-[28px] transition-all duration-500 ease-[var(--ease-out-soft)] md:inset-x-auto md:right-6 md:bottom-[96px] md:max-h-[min(640px,calc(100svh-196px))] md:origin-bottom-right md:w-[min(380px,var(--sheet-w))] md:rounded-[28px] ${
          open ? 'translate-x-0 translate-y-0 opacity-100' : 'pointer-events-none translate-y-6 opacity-0 md:translate-y-3 md:scale-95'
        }`}
      >
        {phone && <SheetGrip3 size={size} onSize={setSize} />}
        <header className="flex flex-none items-center gap-2.5 py-3 pr-3 pl-4 max-md:gap-2 max-md:pt-3.5 max-md:pb-0.5 max-md:pl-3.5 max-md:pr-1.5">
          <MiniOrb className="h-9 w-9 max-md:h-7 max-md:w-7" />
          <div className="min-w-0 flex-1">
            <h2 className="text-[16px] leading-tight font-bold max-md:inline max-md:text-[15px]">Ask Vizag</h2>
            <p className="mt-0.5 inline-flex items-center gap-1 text-[11.5px] font-medium text-ink/60 max-md:mt-0 max-md:ml-2 max-md:text-[11px]">
              Powered by <SarvamMark /> <b className="font-bold text-ink/80">Sarvam AI</b>
            </p>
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
          {!empty && (
            <button type="button" onClick={reset} aria-label="New conversation" title="New conversation" className="tap relative grid h-9 w-9 place-items-center rounded-full text-ink/60 hover:bg-ink/[0.06] hover:text-ink">
              <NewChatIcon className="h-[18px] w-[18px]" />
            </button>
          )}
          <button type="button" onClick={() => setOpen(false)} aria-label="Close the guide" title="Close" className="tap relative grid h-9 w-9 place-items-center rounded-full text-ink/60 hover:bg-ink/[0.06] hover:text-ink">
            <CloseIcon className="h-[18px] w-[18px]" />
          </button>
        </header>

        {peek && (
          <PeekLine
            empty={empty}
            phase={phase}
            busy={busy}
            reply={lastReply}
            onAsk={(q) => void ask(q)}
            onMore={() => setSize('half')}
            onStop={voice.stop}
          />
        )}
        <div ref={listRef} aria-live="polite" className={`thin-scrollbar relative min-h-[140px] flex-1 overflow-y-auto px-4 pb-4 ${peek ? 'hidden' : ''}`}>
          {empty ? (
            <div className="flex min-h-full flex-col items-center pt-2 text-center">
              {open && mic.supported && (
                <button type="button" onClick={talk} aria-label={PHASE[phase].action} className="group relative rounded-full outline-offset-4">
                  <VoiceOrb getActivity={activity} colors={orbColors} className="w-[min(120px,30vw)] transition-transform duration-300 group-hover:scale-[1.03] group-active:scale-[0.98]" />
                  <span className="absolute inset-0 grid place-items-center">
                    <span className={`grid h-11 w-11 place-items-center rounded-full bg-white/25 text-white backdrop-blur-sm transition-opacity ${phase === 'idle' ? 'opacity-100' : 'opacity-0'}`}>
                      <MicIcon className="h-5 w-5" />
                    </span>
                  </span>
                </button>
              )}
              <p className="mt-1 text-[17px] font-bold tracking-tight">{phase === 'idle' ? 'Namaskaram! Ask me about Vizag' : PHASE[phase].title}</p>
              <p className="mt-1 max-w-[300px] text-[13px] leading-snug text-ink/60">
                {phase === 'idle' ? 'Tap the orb and speak in తెలుగు, हिन्दी or English: buses, the way somewhere, or a landmark\u2019s story.' : PHASE[phase].detail}
              </p>
              <p className="mt-4 mb-2 self-start text-[11px] font-semibold tracking-wider text-ink/50 uppercase">Or try</p>
              <div className="flex w-full flex-col gap-1.5">
                {EXAMPLES.map((e, i) => {
                  const Icon = EXAMPLE_ICONS[i] ?? MicIcon;
                  return (
                    <button
                      key={e}
                      type="button"
                      onClick={() => void ask(e)}
                      className="group flex min-h-11 w-full items-center gap-3 rounded-[14px] bg-paper px-3 py-2 text-left text-[13.5px] font-medium transition-colors hover:bg-primary/[0.07]"
                    >
                      <Icon className="h-4 w-4 flex-none text-primary" />
                      <span className="min-w-0 flex-1">{e}</span>
                      <ArrowIcon className="h-4 w-4 flex-none text-ink/25 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-5 pt-1">
              {bubbles.map((b, i) =>
                b.who === 'you' ? (
                  <div key={i} data-msg="you" className="flex justify-end">
                    <p className="max-w-[85%] rounded-[20px] rounded-br-[6px] bg-ink px-4 py-2.5 text-[14px] leading-relaxed text-white">{b.text}</p>
                  </div>
                ) : (
                  <div key={i} data-msg="guide">
                    <p className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-ink/55">
                      <MiniOrb className="h-[18px] w-[18px]" />
                      Ask Vizag
                    </p>
                    <p lang={replyLanguage(b.text).slice(0, 2)} className={`text-[14.5px] leading-relaxed ${b.error ? 'rounded-[14px] bg-danger/[0.07] px-3 py-2 text-danger' : 'text-ink'}`}>
                      {b.text}
                    </p>
                    {!b.error && (
                      <button type="button" onClick={() => void voice.say(b.text).catch(() => undefined)} className="mt-1 -ml-2 inline-flex h-8 items-center gap-1.5 rounded-full px-2 text-[12px] font-semibold text-primary hover:bg-primary/[0.08]">
                        <SpeakerIcon className="h-3.5 w-3.5" />
                        Listen
                      </button>
                    )}
                    {b.cards?.map((c, k) => <Card key={k} card={c} schedule={schedule} onMap={() => setSize('peek')} />)}
                  </div>
                ),
              )}
              {busy && (
                <div role="status">
                  <p className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-ink/55">
                    <MiniOrb className="h-[18px] w-[18px]" />
                    Ask Vizag
                  </p>
                  <span className="inline-flex items-center gap-1 py-1" aria-label="Thinking">
                    {[0, 150, 300].map((d) => (
                      <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary/60" style={{ animationDelay: `${d}ms` }} />
                    ))}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(text);
          }}
          className="flex-none border-t border-ink/[0.07] px-3 pt-2.5 pb-2 max-md:pt-2"
        >
          {!empty && phase !== 'idle' && !peek && (
            <p className="mb-2 flex items-center justify-between gap-2 px-1 text-[12px] font-semibold text-ink/65" role="status">
              <span className="flex items-center gap-1.5">
                <span className={`h-1.5 w-1.5 animate-pulse rounded-full ${phase === 'listening' ? 'bg-accent' : 'bg-primary'}`} />
                {PHASE[phase].title}
              </span>
              {phase === 'speaking' && (
                <button type="button" onClick={voice.stop} className="rounded-full px-2 py-0.5 text-primary hover:bg-primary/[0.08]">
                  Stop
                </button>
              )}
            </p>
          )}
          <div className="flex items-center gap-1.5 rounded-[22px] bg-paper p-1 shadow-[inset_0_0_0_1px_rgba(11,31,51,0.1)] transition-shadow focus-within:shadow-[inset_0_0_0_1.5px_rgba(14,107,168,0.55)]">
            {(!empty || peek) && mic.supported && (
              <button type="button" onClick={talk} aria-label={PHASE[phase].action} title={PHASE[phase].action} className="relative flex-none rounded-full">
                {open && <VoiceOrb getActivity={activity} colors={orbColors} calm={0.45} className="w-11" />}
              </button>
            )}
            <input
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={empty ? 'Or type your question…' : 'Ask a follow-up…'}
              aria-label="Your question"
              className="h-10 min-w-0 flex-1 bg-transparent px-2 text-[16px] outline-none placeholder:text-ink/45 sm:text-[14px]"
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
          <p className={`mt-2 px-1 text-center text-[10.5px] leading-snug text-ink/50 ${phone && size !== 'full' ? 'hidden' : ''}`}>
            Hears with Saaras, thinks with Sarvam 105B, speaks with Bulbul. Bus times are the published timetable, not live.
          </p>
        </form>
      </section>
    </>
  );
}

/**
 * The phone sheet's peek: one line between the header and the input. Empty: the example questions in a row that
 * scrolls sideways. Working: what the guide is doing. Answered: the reply in two lines, and how many cards came with it;
 * a tap opens the sheet to half.
 */
function PeekLine({ empty, phase, busy, reply, onAsk, onMore, onStop }: { empty: boolean; phase: Phase; busy: boolean; reply?: Bubble; onAsk: (q: string) => void; onMore: () => void; onStop: () => void }) {
  if (phase !== 'idle' && phase !== 'speaking')
    return (
      <p role="status" className="flex flex-none items-center gap-2 px-4 pt-1 pb-2 text-[13px] font-semibold text-ink/75">
        <span className={`h-2 w-2 animate-pulse rounded-full ${phase === 'listening' ? 'bg-accent' : 'bg-primary'}`} />
        {PHASE[phase].title}
        <span className="truncate font-normal text-ink/55">{busy ? 'Sarvam 105B is looking it up' : ''}</span>
      </p>
    );
  if (empty || !reply)
    return (
      <div className="flex flex-none gap-1.5 overflow-x-auto px-3.5 pt-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {EXAMPLES.map((e, i) => {
          const Icon = EXAMPLE_ICONS[i] ?? MicIcon;
          return (
            <button key={e} type="button" onClick={() => onAsk(e)} className="inline-flex h-9 flex-none items-center gap-1.5 rounded-full bg-paper px-3 text-[12.5px] font-medium whitespace-nowrap shadow-[inset_0_0_0_1px_rgba(11,31,51,0.08)]">
              <Icon className="h-3.5 w-3.5 flex-none text-primary" />
              {e}
            </button>
          );
        })}
      </div>
    );
  const cards = reply.cards?.length ?? 0;
  return (
    <div className="flex flex-none items-start gap-2 px-4 pt-1 pb-2">
      <button type="button" onClick={onMore} className="min-w-0 flex-1 text-left">
        <span lang={replyLanguage(reply.text).slice(0, 2)} className={`line-clamp-2 text-[13.5px] leading-snug ${reply.error ? 'text-danger' : 'text-ink'}`}>
          {reply.text}
        </span>
        <span className="mt-0.5 block text-[12px] font-semibold text-primary">{cards ? `${cards} ${cards === 1 ? 'result' : 'results'} · show ↑` : 'Show the conversation ↑'}</span>
      </button>
      {phase === 'speaking' && (
        <button type="button" onClick={onStop} className="flex-none rounded-full bg-primary/10 px-2.5 py-1 text-[12px] font-semibold text-primary">
          Stop
        </button>
      )}
    </div>
  );
}

type Phase = 'idle' | 'asking' | 'listening' | 'hearing' | 'thinking' | 'speaking';
const PHASE: Record<Phase, { title: string; detail: string; action: string }> = {
  idle: { title: 'Tap the orb and speak', detail: '', action: 'Tap and speak your question' },
  asking: { title: 'Allow the microphone', detail: 'The browser asks once; the recording goes only to Sarvam to be transcribed.', action: 'Waiting for the microphone' },
  listening: { title: 'Listening…', detail: 'Speak now. It stops by itself when you pause, or tap the orb.', action: 'Stop listening' },
  hearing: { title: 'Understanding you…', detail: 'Sarvam Saaras is writing down what you said.', action: 'Understanding' },
  thinking: { title: 'Thinking…', detail: 'Sarvam 105B is looking it up in the timetable, the map and the landmark pages.', action: 'Thinking' },
  speaking: { title: 'Speaking…', detail: 'Bulbul is reading the answer aloud.', action: 'Stop speaking and ask again' },
};

/** A small still orb (CSS), for avatars and the header: one live WebGL orb on screen is enough. */
/** Ask Vizag's mark: a speech bubble with a voice in it, on the sea-blue tile. Drawn here, sharp at 16-32 px. */
function MiniOrb({ className = '' }: { className?: string }) {
  const id = useId();
  return (
    <svg aria-hidden viewBox="0 0 32 32" className={`inline-block flex-none drop-shadow-[0_3px_6px_rgba(14,107,168,0.35)] ${className}`}>
      <defs>
        <linearGradient id={id} x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop stopColor="#1d8fd6" />
          <stop offset="1" stopColor="#0a3a66" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="10" fill={`url(#${id})`} />
      <path d="M9 9.5h14a2.5 2.5 0 0 1 2.5 2.5v7a2.5 2.5 0 0 1-2.5 2.5h-7.5L11 25v-3.5H9A2.5 2.5 0 0 1 6.5 19v-7A2.5 2.5 0 0 1 9 9.5Z" fill="#fff" />
      <g stroke="#0e6ba8" strokeWidth="1.9" strokeLinecap="round">
        <path d="M11.5 14.2v2.6M14.5 12.6v5.8M17.5 13.6v3.8M20.5 14.6v1.8" />
      </g>
      <circle cx="25.5" cy="6.5" r="3" fill="#f26b3a" stroke="#fff" strokeWidth="1.4" />
    </svg>
  );
}

/** Sarvam's name only, as text with a dot mark of ours: no logo artwork is copied. */
function SarvamMark() {
  return <span aria-hidden className="inline-block h-2 w-2 rounded-full bg-gradient-to-br from-accent to-[#f5a524]" />;
}

const cardBox = 'mt-2 rounded-[16px] bg-card p-3 shadow-[0_0_0_1px_rgba(11,31,51,0.09),0_4px_12px_-6px_rgba(16,42,72,0.18)]';

function Card({ card, schedule, onMap }: { card: GuideCard; schedule?: BusSchedule; onMap?: () => void }) {
  /** The trip plan whose panel is open: its card then shows it on the map again. */
  const planShown = useCityStore((s) => (s.tripOpen ? s.tripPlan?.id : undefined));
  if (card.kind === 'story') {
    return <GuideStory id={card.id} lang={card.lang} once={card} />;
  }
  if (card.kind === 'ab') {
    if (!schedule) return null;
    return (
      <div className={cardBox}>
        <AbList schedule={schedule} from={card.from} to={card.to} minute={card.minute} onPicked={onMap} bare />
      </div>
    );
  }
  if (card.kind === 'journeys') {
    if (!schedule) return null;
    if (!card.direct.length && !card.change.length) return <p className={`${cardBox} text-[12.5px] text-ink/65`}>No bus from {card.from} to {card.to} in the next four hours.</p>;
    return (
      <div className="mt-2">
        <p className="px-1 text-[12.5px] font-bold">
          {card.from} → {card.to}
          {!card.direct.length && <span className="font-medium text-ink/65"> · with one change</span>}
        </p>
        <JourneyGuide from={card.from} to={card.to} journeys={[...card.direct, ...card.change]} live={card.live} schedule={schedule} minute={card.minute} />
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
  if (card.kind === 'busRoute') {
    return (
      <>
      <button
        type="button"
        onClick={() => {
          // Closing the guide shows the route panel; select the route again if another one was opened since.
          const s = useCityStore.getState();
          if (s.busRoute !== card.route) withGuideKept(() => s.selectBusRoute(card.route));
          s.setGuideOpen(false);
        }}
        className={`${cardBox} group flex w-full items-center gap-3 text-left transition-shadow hover:shadow-[0_0_0_1px_rgba(14,107,168,0.4)]`}
      >
        <span className="grid h-9 w-9 flex-none place-items-center rounded-[11px] bg-primary/[0.08] text-primary">
          <BusIcon className="h-[18px] w-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-semibold">
            Bus {card.bus} <span className="font-medium text-ink/65">· {card.name}</span>
          </span>
          <span className="block text-[12px] text-ink/60">Open its stops and times</span>
        </span>
        <ArrowIcon className="h-4 w-4 text-ink/30 group-hover:text-primary" />
      </button>
      {card.live.length > 0 && <LiveRows title={`Live now on this route (${card.live.length})`} buses={card.live} />}
      </>
    );
  }
  if (card.kind === 'mappedRoute') {
    return (
      <div className={cardBox}>
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 flex-none place-items-center rounded-[11px] bg-primary/[0.08] text-primary">
            <BusIcon className="h-[18px] w-[18px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-semibold">
              Bus {card.bus} <span className="font-medium text-ink/65">· {card.name}</span>
            </span>
            <span className="block text-[12px] text-ink/60">{card.stops} stops mapped in OpenStreetMap · no published times</span>
          </span>
        </div>
        {card.live.length > 0 ? (
          <LiveRows title={`Live now (${card.live.length})`} buses={card.live} bare />
        ) : (
          <p className="mt-2 text-[11.5px] text-ink/60">No bus with this number is reporting live GPS right now.</p>
        )}
      </div>
    );
  }
  if (card.kind === 'trip') {
    const p = card.plan;
    return (
      <button
        type="button"
        onClick={() => {
          const st = useCityStore.getState();
          st.setTrip(p, true);
          st.askTripOnMap();
          // On a phone the plan is a sheet of its own; the guide steps aside (its conversation is kept).
          if (!window.matchMedia('(min-width: 768px)').matches) st.setGuideOpen(false);
        }}
        className={`${cardBox} group block w-full text-left transition-shadow hover:shadow-[0_0_0_1px_rgba(14,107,168,0.4)]`}
      >
        <span className="flex items-center gap-2 text-[11px] font-semibold tracking-wider text-primary uppercase">
          Trip plan · {p.days.length} {p.days.length === 1 ? 'day' : 'days'}
        </span>
        <span lang={p.lang.slice(0, 2)} className="mt-0.5 block text-[14px] leading-tight font-bold">
          {p.title}
        </span>
        <span className="mt-1.5 block space-y-0.5">
          {p.days.slice(0, 7).map((d, i) => (
            <span key={i} className="flex gap-2 text-[11.5px] leading-snug text-ink/70">
              <b className="w-[42px] flex-none font-semibold text-ink/85">Day {i + 1}</b>
              <span className="min-w-0 truncate">{d.stops.map((x) => getLandmark(x.landmark)?.shortName).join(' · ')}</span>
            </span>
          ))}
        </span>
        <span className="mt-2.5 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-[12px] bg-primary/[0.08] text-[13px] font-semibold text-primary group-hover:bg-primary/[0.14]">
          {planShown === p.id ? 'Show it on the map' : 'Open the full plan, with buses'}
          <ArrowIcon className="h-4 w-4" />
        </span>
      </button>
    );
  }
  if (card.kind === 'nearby') {
    const km = (m: number) => (m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`);
    return (
      <div className={cardBox}>
        <p className="text-[11px] font-semibold tracking-wider text-primary uppercase">{card.title}</p>
        <ul className="mt-1.5 space-y-0.5">
          {card.places.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => {
                  const st = useCityStore.getState();
                  st.showPlace(p);
                  // On a phone the guide covers most of the map: fold it away (the conversation stays).
                  if (window.innerWidth < 768) st.setGuideOpen(false);
                }}
                className="group flex w-full items-center gap-2 rounded-[10px] px-1.5 py-1 text-left hover:bg-primary/[0.06]"
              >
                <PinIcon className="h-4 w-4 flex-none text-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-semibold">{p.name}</span>
                  <span className="block truncate text-[11px] text-ink/60">{p.label}</span>
                </span>
                <span className="flex-none text-[11.5px] font-medium text-ink/70 tabular-nums">{km(p.distance ?? 0)}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-1.5 px-1.5 text-[10.5px] leading-snug text-ink/50">Straight-line distance · OpenStreetMap, only as complete as it is.</p>
      </div>
    );
  }
  if (card.kind === 'live') {
    const live = card.buses.length ? <LiveRows title={card.title} buses={card.buses} /> : <p className={`${cardBox} text-[12.5px] text-ink/65`}>{card.title}: {card.note ?? 'none right now.'}</p>;
    if (!card.routes?.length) return live;
    const open = (route: number) => {
      // As the route card: closing the guide shows the route panel with its stops, times and live buses.
      const s = useCityStore.getState();
      if (s.busRoute !== route) withGuideKept(() => s.selectBusRoute(route));
      s.setGuideOpen(false);
    };
    return (
      <>
        {live}
        <div className={cardBox}>
          <p className="text-[11px] font-semibold tracking-wider text-primary uppercase">Routes through both ({card.routes.length})</p>
          <ul className="mt-1.5 space-y-1">
            {card.routes.slice(0, 8).map((r) => (
              <li key={`${r.number}|${r.name}`}>
                {r.route !== undefined ? (
                  <button type="button" onClick={() => open(r.route!)} className="group flex w-full items-center gap-2 rounded-[10px] px-1.5 py-1 text-left hover:bg-primary/[0.06]">
                    <BusIcon className="h-4 w-4 flex-none text-primary" />
                    <span className="min-w-0 flex-1 truncate text-[12.5px]">
                      <b className="font-semibold">{r.number}</b> <span className="text-ink/65">· {r.name}</span>
                    </span>
                    <ArrowIcon className="h-3.5 w-3.5 flex-none text-ink/30 group-hover:text-primary" />
                  </button>
                ) : (
                  <span className="flex items-center gap-2 px-1.5 py-1 text-[12.5px]">
                    <BusIcon className="h-4 w-4 flex-none text-ink/40" />
                    <span className="min-w-0 flex-1 truncate">
                      <b className="font-semibold">{r.number}</b> <span className="text-ink/65">· {r.name}</span>
                    </span>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {card.routes.length > 8 && <p className="mt-1 px-1.5 text-[11px] text-ink/55">and {card.routes.length - 8} more</p>}
        </div>
      </>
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

/** Live GPS buses, each with where it is in words; a tap shows it on the map. */
function LiveRows({ title, buses, bare = false }: { title: string; buses: LiveSeen[]; bare?: boolean }) {
  return (
    <div className={bare ? 'mt-2.5' : `${cardBox} px-2.5 pt-2 pb-1.5`}>
      <p className="flex items-center gap-1.5 px-0.5 text-[12px] font-bold">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#22c55e]/60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-[#16a34a]" />
        </span>
        {title}
      </p>
      <ul className="mt-1">
        {buses.map((b) => (
          <li key={b.id}>
            <button
              type="button"
              onClick={() => useCityStore.getState().focusLive(b.id)}
              className="flex w-full items-center gap-2.5 rounded-[10px] px-1 py-1.5 text-left hover:bg-ink/[0.05] max-md:min-h-11"
            >
              <span className="w-[50px] flex-none truncate rounded-md bg-[#16a34a]/[0.12] py-0.5 text-center font-mono text-[11.5px] font-bold text-[#166534]">{b.number}</span>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-[12.5px] font-semibold">{b.area ?? b.name}</span>
                <span className="block truncate text-[11px] text-ink/65">
                  {b.toPlace ? (b.toPlace.stops === 0 ? `Next stop ${b.toPlace.stop}` : `${b.toPlace.stops} ${b.toPlace.stops === 1 ? 'stop' : 'stops'} before ${b.toPlace.stop}`) : b.nextStop ? `Next stop ${b.nextStop}` : b.name}
                </span>
              </span>
              <span className="flex-none text-[10.5px] text-ink/55 tabular-nums">{ageText(b.ageS)}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="px-0.5 pb-0.5 text-[10.5px] text-ink/50">Unofficial live GPS. Tap a bus to see it on the map.</p>
    </div>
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
const MicIcon = svg(
  <>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" />
  </>,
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
