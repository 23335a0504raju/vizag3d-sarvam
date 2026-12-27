import { useEffect, useMemo, useRef, useState } from 'react';
import { CATEGORIES } from '../../data/categories';
import { LANDMARKS } from '../../data/landmarks';
import { BUS_TYPE_COLORS, MAPPED_ROUTE_COLOR } from '../../geo/busColors';
import { formatLonLat } from '../../geo/distance';
import { loadBuses, type BusSchedule } from '../../services/buses';
import { loadLocalPlaces, type LocalPlaces } from '../../services/localPlaces';
import { loadMappedBuses, type MappedBuses } from '../../services/osmBuses';
import { geocoding } from '../../services/registry';
import { ServiceError, type Place } from '../../services/types';
import { useCityStore, type DirMode } from '../../store/useCityStore';
import { resolveEnd } from '../../services/dirEnds';
import { isOutside } from '../../services/guide';
import { scrollToSection } from '../../utils/scroll';
import { BusIcon, SearchIcon } from './icons';
import { MicButton, toQuery } from './VoiceSearch';
import { hasIndicScript, toLatin, type Heard } from '../../services/sarvam';

type Row =
  | { kind: 'landmark'; id: string }
  | { kind: 'bus'; route: number }
  | { kind: 'stop'; stop: number }
  | { kind: 'mroute'; route: number }
  | { kind: 'mstop'; stop: number }
  | { kind: 'lplace'; place: Place }
  | { kind: 'search' }
  /** "Urvasi to RTC Complex": every bus from one to the other (the bus panel's Plan a trip). */
  | { kind: 'ab'; from: string; to: string; mode: DirMode }
  | { kind: 'place'; place: Place };

/** Looks like a bus number (has a digit, short): worth saying so when no route has it. */
const looksLikeNumber = (q: string) => /\d/.test(q) && q.replace(/\s/g, '').length <= 6;

/**
 * Destination and bus route search with keyboard navigation. Press "/" anywhere to focus it.
 * Landmarks, named places (OSM settlements, colleges, hospitals, stations... from a bundled index), bus stops and bus
 * routes (by number or stop name) match locally as you type. Streets and anything else are looked up with the
 * configured geocoder when asked (Enter, or the "Search places" row), and also on their own after a pause in typing, but
 * only when the local index has fewer than 3 answers, so typing spends little API quota.
 */
const AUTO_DELAY_MS = 800;
const AUTO_MIN_CHARS = 4;

export function SearchBox() {
  const select = useCityStore((s) => s.selectLandmark);
  const showPlace = useCityStore((s) => s.showPlace);
  const selectBusRoute = useCityStore((s) => s.selectBusRoute);
  const selectBusStop = useCityStore((s) => s.selectBusStop);
  const selectMappedRoute = useCityStore((s) => s.selectMappedRoute);
  const selectMappedStop = useCityStore((s) => s.selectMappedStop);
  const [buses, setBuses] = useState<BusSchedule>();
  const [mapped, setMapped] = useState<MappedBuses>();
  const [local, setLocal] = useState<LocalPlaces>();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [places, setPlaces] = useState<{ query: string; items: Place[] } | null>(null);
  const [status, setStatus] = useState<{ loading: boolean; error?: string }>({ loading: false });
  const [heard, setHeard] = useState<Heard | null>(null);
  const [voiceError, setVoiceError] = useState<string>();
  const toggleBuses = useCityStore((s) => s.toggleBuses);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const busesOnNow = useCityStore((st) => st.busesOn);
  const typed = query.trim();
  // Typed in Telugu or Hindi script: search with its Roman spelling (Sarvam transliteration) once it arrives.
  const [latin, setLatin] = useState<{ from: string; to: string } | null>(null);
  useEffect(() => {
    if (!hasIndicScript(typed)) return;
    const ctl = new AbortController();
    const t = window.setTimeout(() => {
      toLatin(typed, ctl.signal).then((to) => !ctl.signal.aborted && to && setLatin({ from: typed, to }), () => undefined);
    }, 300);
    return () => {
      window.clearTimeout(t);
      ctl.abort();
    };
  }, [typed]);
  const q = latin && latin.from === typed ? latin.to : typed;
  const hits = useMemo(() => {
    const lq = q.toLowerCase();
    if (!lq) return LANDMARKS.slice(0, 6);
    return LANDMARKS.filter((l) =>
      [l.name, l.shortName, l.area, CATEGORIES[l.category].label].some((s) => s.toLowerCase().includes(lq)),
    );
  }, [q]);

  // The timetable is fetched once someone starts typing.
  const wantBuses = q.length >= 2;
  useEffect(() => {
    if (!wantBuses) return;
    loadBuses().then(setBuses, () => undefined);
    loadMappedBuses().then(setMapped, () => undefined);
    loadLocalPlaces().then(setLocal, () => undefined);
  }, [wantBuses]);

  // Named places from the bundled OSM index, minus those a landmark above already covers.
  const localHits = useMemo(() => {
    if (!local || q.length < 2) return [];
    const taken = new Set(hits.flatMap((l) => [l.name, l.shortName]).map((n) => n.toLowerCase()));
    return local.search(q, 8).filter((p) => !taken.has(p.name.toLowerCase())).slice(0, 5);
  }, [local, q, hits]);

  const rows: Row[] = useMemo(() => {
    const ab = q.match(/^(?:from\s+)?(.{2,}?)\s+(?:to|->|→)\s+(.{2,}?)(?:\s+(?:by\s+|on\s+)?(bus(?:es)?|walk(?:ing)?|foot|cycle|cycling|bicycle|car|drive|driving|bike|auto|taxi))?$/i);
    const how = ab?.[3]?.toLowerCase() ?? 'bus';
    const mode: DirMode = /^(walk|foot)/.test(how) ? 'walk' : /^(cycl|bicycle)/.test(how) ? 'cycle' : /^(car|driv|bike|auto|taxi)/.test(how) ? 'drive' : 'bus';
    const r: Row[] = ab ? [{ kind: 'ab', from: ab[1].trim(), to: ab[2].trim(), mode }] : [];
    r.push(...hits.map((l) => ({ kind: 'landmark' as const, id: l.id })));
    r.push(...localHits.map((place) => ({ kind: 'lplace' as const, place })));
    // With the bus layer off, bus rows appear only for something that looks like a route number ("28A"): a place
    // name such as "Anandapuram" is a place first, and its bus stops and routes would bury it.
    if (q.length >= 2 && (busesOnNow || looksLikeNumber(q))) {
      // Timetabled stops first; mapped stops fill in names the timetable doesn't have.
      const stops = buses ? buses.searchStops(q).slice(0, 3) : [];
      r.push(...stops.map((p) => ({ kind: 'stop' as const, stop: p.id })));
      const have = new Set(stops.map((p) => p.name.toLowerCase()));
      if (mapped) r.push(...mapped.searchStops(q).filter((id) => !have.has(mapped.stops[id].name.toLowerCase())).slice(0, Math.max(1, 4 - stops.length)).map((stop) => ({ kind: 'mstop' as const, stop })));
      const routes = buses ? buses.search(q).slice(0, 4) : [];
      r.push(...routes.map((route) => ({ kind: 'bus' as const, route })));
      if (mapped) r.push(...mapped.search(q).slice(0, routes.length ? 3 : 5).map((route) => ({ kind: 'mroute' as const, route })));
    }
    if (geocoding && q.length >= 3) {
      if (places && places.query === q) r.push(...places.items.map((place) => ({ kind: 'place' as const, place })));
      else r.push({ kind: 'search' });
    }
    return r;
  }, [hits, localHits, places, q, buses, mapped, busesOnNow]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.key === '/' && target?.tagName !== 'INPUT') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      abortRef.current?.abort();
    };
  }, []);

  // Keep the highlighted row in sight while the arrow keys move it.
  useEffect(() => {
    if (open) document.getElementById(`search-option-${highlight}`)?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  }, [open, highlight]);

  /** Voice search: what Saaras heard (in English) becomes the query; "bus" in it turns the bus layer on. */
  const onHeard = (h: Heard) => {
    abortRef.current?.abort();
    const { query: spoken, bus } = toQuery(h.english);
    setHeard(h);
    setVoiceError(undefined);
    setQuery(spoken);
    setHighlight(0);
    setStatus({ loading: false });
    if (bus && !useCityStore.getState().busesOn) toggleBuses();
    inputRef.current?.focus();
    setOpen(true);
  };
  const onVoiceError = (message: string) => {
    setHeard(null);
    setVoiceError(message);
    inputRef.current?.focus();
    setOpen(true);
  };

  const close = () => {
    setHeard(null);
    setVoiceError(undefined);
    setQuery('');
    setOpen(false);
    setPlaces(null);
    setStatus({ loading: false });
    inputRef.current?.blur();
  };

  /** Looks places up; with `goFirst` (Enter from the keyboard) it also shows the first result, keeping the list open. */
  const searchPlaces = async (goFirst = false, auto = false) => {
    if (!geocoding || q.length < 3) return;
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    if (!auto) setStatus({ loading: true });
    try {
      const items = await geocoding.search(q, ctl.signal);
      if (ctl.signal.aborted) return;
      setPlaces({ query: q, items });
      // A lookup nobody asked for stays quiet when it finds nothing; the "Search places" row is gone, so say so only for asked ones.
      setStatus({ loading: false, error: items.length || auto || localHits.length ? undefined : `No places found for “${q}” in Visakhapatnam.` });
      if (!auto) setHighlight(rows.findIndex((r) => r.kind === 'search'));
      if (goFirst && items[0]) {
        showPlace(items[0]);
        scrollToSection('world');
      }
    } catch (e) {
      if (ctl.signal.aborted) return;
      // An automatic lookup that fails (limit reached, offline) leaves the "Search places" row to try again.
      setStatus({ loading: false, error: auto ? undefined : e instanceof ServiceError ? e.message : 'Place search failed.' });
    }
  };

  // Suggestions as you type: after a pause, and only when the local index and landmarks have little to offer.
  const wantAuto = Boolean(geocoding) && open && q.length >= AUTO_MIN_CHARS && Boolean(local) && localHits.length + hits.length < 3;
  useEffect(() => {
    if (!wantAuto) return;
    const t = window.setTimeout(() => void searchPlaces(false, true), AUTO_DELAY_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantAuto, q]);

  const activate = (row: Row | undefined, fromKeyboard = false) => {
    if (!row) return;
    if (row.kind === 'landmark') {
      select(row.id);
      scrollToSection('world');
      close();
    } else if (row.kind === 'bus') {
      selectBusRoute(row.route);
      scrollToSection('world');
      close();
    } else if (row.kind === 'stop') {
      const p = buses!.places()[row.stop];
      selectBusRoute(null);
      selectBusStop(p.id, { lon: p.lon, lat: p.lat });
      scrollToSection('world');
      close();
    } else if (row.kind === 'mroute') {
      selectMappedRoute(row.route);
      scrollToSection('world');
      close();
    } else if (row.kind === 'mstop') {
      const p = mapped!.stops[row.stop];
      // From search the stop stands alone: close any mapped route first.
      selectMappedRoute(null);
      selectMappedStop(row.stop, { lon: p.lon, lat: p.lat });
      scrollToSection('world');
      close();
    } else if (row.kind === 'place' || row.kind === 'lplace') {
      showPlace(row.place);
      scrollToSection('world');
      close();
    } else if (row.kind === 'ab') {
      // The directions panel, both ends found as the guide finds them (aliases, Telugu letters, misspellings).
      scrollToSection('world');
      close();
      void Promise.all([resolveEnd(row.from), resolveEnd(row.to)]).then(([from, to]) => {
        useCityStore.getState().openDirections({ from: from ?? null, to: to ?? null, mode: row.mode });
        const missing = !from ? row.from : row.to;
        if (!from || !to)
          useCityStore.getState().addNotice({
            id: 'directions',
            level: 'info',
            text: isOutside(missing) ? `${missing} is outside Visakhapatnam: this map has the city's own buses and places only. For a long-distance bus or train, start from RTC Complex or the Railway Station.` : `Could not find ${missing} in Visakhapatnam: type it in the directions panel.`,
          });
      });
    } else {
      void searchPlaces(fromKeyboard);
    }
  };

  return (
    <div className="relative min-w-0 flex-1 sm:w-[240px] sm:flex-none">
      <SearchIcon className="pointer-events-none absolute top-[11px] left-3 h-4 w-4 opacity-55" />
      <input
        ref={inputRef}
        type="search"
        value={query}
        placeholder={typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches ? 'Search Vizag…' : 'Search places or buses…'}
        aria-label="Search destinations and bus routes"
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls="search-results"
        aria-autocomplete="list"
        aria-activedescendant={open && rows[highlight] ? `search-option-${highlight}` : undefined}
        onChange={(e) => {
          // A place lookup still running belongs to the old text: drop it, so its answer can't land under the new one.
          abortRef.current?.abort();
          setQuery(e.target.value);
          setHeard(null);
          setVoiceError(undefined);
          setHighlight(0);
          setOpen(true);
          setStatus({ loading: false });
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlight((h) => Math.min(h + 1, rows.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlight((h) => Math.max(h - 1, 0));
          } else if (e.key === 'Enter') {
            activate(rows[highlight] ?? rows.find((r) => r.kind === 'search'), true);
          } else if (e.key === 'Escape') {
            setOpen(false);
            inputRef.current?.blur();
          }
        }}
        className="h-[38px] max-sm:h-11 w-full rounded-xl bg-(--glass-well) pr-10 pl-9 text-[16px] text-ink shadow-[inset_0_0_0_1px_var(--glass-ring),0_1px_2px_rgba(11,31,51,0.06)] transition-[background,box-shadow] duration-200 outline-none placeholder:text-ink/65 focus:bg-(--glass-hover) focus:shadow-[inset_0_0_0_1px_rgba(14,107,168,0.6),0_0_0_4px_rgba(14,107,168,0.12)] sm:text-sm [&::-webkit-search-cancel-button]:hidden"
      />
      <MicButton onHeard={onHeard} onError={onVoiceError} />
      {open && (
        <div
          id="search-results"
          role="listbox"
          aria-label="Search results"
          tabIndex={-1}
          className="glass-dark thin-scrollbar absolute top-12 right-0 left-0 md:left-auto md:w-[360px] max-h-[420px] max-md:fixed max-md:inset-x-2 max-md:top-[76px] max-md:max-h-[62svh] animate-[pop_0.25s_var(--ease-out-soft)] overflow-auto rounded-[18px] p-1.5 sm:min-w-[320px]"
        >
          {voiceError && (
            <p role="alert" className="px-3 py-2 text-[12.5px] leading-snug text-danger">
              {voiceError}
            </p>
          )}
          {latin && latin.from === typed && !heard && (
            <p className="px-3 pt-1.5 pb-1 text-[12px] text-ink/65">
              Searching for “{latin.to}” · Sarvam transliteration
            </p>
          )}
          {heard && (
            <p aria-live="polite" className="px-3 pt-1.5 pb-2 text-[12.5px] leading-snug text-ink/65">
              <span className="font-semibold text-ink">Heard:</span> <span lang={heard.language?.slice(0, 2) ?? undefined}>“{heard.transcript}”</span>
              {heard.transcript.trim() !== heard.english.trim() && <span className="block text-[11.5px]">In English: “{heard.english}” · Sarvam Saaras</span>}
            </p>
          )}
          {rows.length === 0 && <p className="px-3 py-2.5 text-sm text-ink/65">No destinations match “{query}”.</p>}
          {buses && mapped && looksLikeNumber(q) && !rows.some((r) => r.kind === 'bus' || r.kind === 'mroute') && (
            <p className="px-3 py-2 text-[12.5px] leading-snug text-ink/65">
              No bus numbered “{q.toUpperCase()}” in APSRTC’s open timetable or in OpenStreetMap. Try a stop or area name instead.
            </p>
          )}
          {rows.map((row, i) => {
            const cls = `flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm font-semibold ${i === highlight ? 'bg-ink/[0.06]' : ''}`;
            const common = {
              type: 'button' as const,
              role: 'option',
              id: `search-option-${i}`,
              // The arrow keys move through the list; Tab leaves the search box.
              tabIndex: -1,
              'aria-selected': i === highlight,
              onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
              // Not on enter: rows scrolling under a resting mouse would steal the highlight.
              onMouseMove: () => highlight !== i && setHighlight(i),
              onClick: () => activate(row),
              className: cls,
            };
            if (row.kind === 'ab') {
              return (
                <button key="ab" {...common}>
                  <span className="grid h-6 w-6 flex-none place-items-center rounded-md bg-primary/[0.1] text-primary">
                    <BusIcon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate">
                      Directions from {row.from} to {row.to}
                    </span>
                    <small className="block truncate text-xs font-medium text-ink/65">
                      {row.mode === 'bus' ? 'Every bus from one to the other, door to door; or walk, cycle, drive' : `${row.mode === 'walk' ? 'On foot' : row.mode === 'cycle' ? 'By cycle' : 'By road'}, on the map; or by bus`}
                    </small>
                  </span>
                </button>
              );
            }
            if (row.kind === 'landmark') {
              const l = LANDMARKS.find((x) => x.id === row.id)!;
              return (
                <button key={l.id} {...common}>
                  <span className="h-2.5 w-2.5 flex-none rounded-full shadow-[0_0_0_3px_rgba(11,31,51,0.09)]" style={{ background: CATEGORIES[l.category].color }} />
                  <span className="min-w-0">
                    <span className="block truncate">{l.name}</span>
                    <small className="block truncate text-xs font-medium text-ink/65">
                      {CATEGORIES[l.category].one} · {l.area}
                    </small>
                    <small className="block truncate font-mono text-[10.5px] font-medium text-ink/65 tabular-nums">{formatLonLat(l.location)}</small>
                  </span>
                </button>
              );
            }
            if (row.kind === 'bus') {
              const r = buses!.routes[row.route];
              return (
                <button key={`bus${row.route}`} {...common}>
                  <span className="flex-none rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold text-white" style={{ background: BUS_TYPE_COLORS[r.type] }}>
                    {r.osmRef || r.code}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate">{r.name}</span>
                    <small className="block truncate text-xs font-medium text-ink/65">
                      Bus route · {buses!.types[r.type]} · {buses!.tripsPerDay(row.route)} trips a day
                    </small>
                  </span>
                </button>
              );
            }
            if (row.kind === 'stop') {
              const p = buses!.places()[row.stop];
              return (
                <button key={`stop${p.id}`} {...common}>
                  <span className="h-2.5 w-2.5 flex-none rounded-full border-[2.5px] border-ink bg-card" />
                  <span className="min-w-0">
                    <span className="block truncate">{p.name}</span>
                    <small className="block truncate text-xs font-medium text-ink/65">Bus stop · next buses</small>
                  </span>
                </button>
              );
            }
            if (row.kind === 'mroute') {
              const r = mapped!.routes[row.route];
              return (
                <button key={`mroute${row.route}`} {...common}>
                  <span className="flex-none rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold text-white" style={{ background: MAPPED_ROUTE_COLOR }}>
                    {r.ref || '—'}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate">{mapped!.label(row.route)}</span>
                    <small className="block truncate text-xs font-medium text-ink/65">Bus route · mapped, no timetable</small>
                  </span>
                </button>
              );
            }
            if (row.kind === 'mstop') {
              const p = mapped!.stops[row.stop];
              const n = mapped!.routesAt(row.stop).length;
              return (
                <button key={`mstop${row.stop}`} {...common}>
                  <span className="h-2.5 w-2.5 flex-none rounded-full border-[2.5px] bg-card" style={{ borderColor: MAPPED_ROUTE_COLOR }} />
                  <span className="min-w-0">
                    <span className="block truncate">{p.name}</span>
                    <small className="block truncate text-xs font-medium text-ink/65">Bus stop · mapped{n ? `, ${n} ${n === 1 ? 'route' : 'routes'}` : ''} · nearby timetabled stops</small>
                  </span>
                </button>
              );
            }
            if (row.kind === 'lplace') {
              return (
                <button key={row.place.id} {...common}>
                  <span className="h-2.5 w-2.5 flex-none rounded-full border-[2.5px] border-ink/70 bg-card" />
                  <span className="min-w-0">
                    <span className="block truncate">{row.place.name}</span>
                    <small className="block truncate text-xs font-medium text-ink/65">{row.place.label}</small>
                    <small className="block truncate font-mono text-[10.5px] font-medium text-ink/65 tabular-nums">{formatLonLat(row.place.location)}</small>
                  </span>
                </button>
              );
            }
            if (row.kind === 'search') {
              return (
                <button key="search" {...common}>
                  <SearchIcon className="h-3.5 w-3.5 flex-none opacity-60" />
                  <span className="min-w-0">
                    <span className="block truncate">{status.loading ? 'Searching…' : `Search places for “${q}”`}</span>
                    <small className="block truncate text-xs font-medium text-ink/65">Streets, areas and buildings in Visakhapatnam</small>
                  </span>
                </button>
              );
            }
            return (
              <button key={row.place.id} {...common}>
                <span className="h-2.5 w-2.5 flex-none rounded-full bg-ink shadow-[0_0_0_3px_rgba(11,31,51,0.09)]" />
                <span className="min-w-0">
                  <span className="block truncate">{row.place.name}</span>
                  <small className="block truncate text-xs font-medium text-ink/65">{row.place.label}</small>
                  <small className="block truncate font-mono text-[10.5px] font-medium text-ink/65 tabular-nums">{formatLonLat(row.place.location)}</small>
                </span>
              </button>
            );
          })}
          {status.error && <p role="alert" className="px-3 py-2 text-[12.5px] text-danger">{status.error}</p>}
          {localHits.length > 0 && <p className="px-3 pt-1 pb-0.5 text-[10.5px] text-ink/65">Named places: © OpenStreetMap contributors</p>}
          {places && places.query === q && geocoding && (
            <p className="px-3 pt-1 pb-1.5 text-[10.5px] text-ink/65">Places: {geocoding.info.attribution}</p>
          )}
        </div>
      )}
    </div>
  );
}
