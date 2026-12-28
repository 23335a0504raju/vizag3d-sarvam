import { useEffect, useState } from 'react';
import { ageSeconds, ageText, lateText, loadLiveRoutes, type LiveRoutes } from '../../services/liveBuses';
import { useCityStore } from '../../store/useCityStore';

/** The buses reporting GPS inside the map right now, by route number or name. Picking one flies to it. */
export function LiveList() {
  const buses = useCityStore((s) => s.liveBuses);
  const status = useCityStore((s) => s.liveStatus);
  const [routes, setRoutes] = useState<LiveRoutes>();
  const [query, setQuery] = useState('');
  useEffect(() => {
    void loadLiveRoutes().then(setRoutes, () => undefined);
  }, []);

  const q = query.trim().toLowerCase();
  const rows = buses
    .map((b) => ({ b, ...(routes?.info(b) ?? { number: b.code, code: b.code, name: '', type: '' }) }))
    .filter((r) => !q || `${r.number} ${r.code} ${r.name}`.toLowerCase().includes(q))
    .sort((a, b) => a.number.localeCompare(b.number, 'en', { numeric: true }));

  return (
    <>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Route number or place"
        aria-label="Find a live bus"
        className="mt-2 w-full rounded-xl border border-ink/15 bg-card px-3 py-1.5 text-[13px] max-md:min-h-10"
      />
      <ul className="thin-scrollbar mt-1.5 min-h-[72px] flex-1 overflow-y-auto">
        {rows.map((r) => (
          <li key={r.b.id}>
            <button type="button" onClick={() => useCityStore.getState().focusLive(r.b.id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] max-md:min-h-10 hover:bg-ink/[0.06]">
              <b className="w-[44px] flex-none font-mono text-[11px] font-semibold text-[#166534]">{r.number}</b>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate">{r.name}</span>
                {lateText(r.b) && <span className={`block text-[10.5px] ${r.b.late! >= 180 ? 'text-[#9a3412]' : 'text-ink/65'}`}>{lateText(r.b)}</span>}
              </span>
              <span className="flex-none font-mono text-[10.5px] text-ink/65">{ageText(ageSeconds(r.b)).replace(' ago', '')}</span>
            </button>
          </li>
        ))}
        {!rows.length && <li className="px-2 py-1.5 text-[12.5px] text-ink/65">{buses.length ? 'No live bus matches.' : status.state === 'waiting' ? 'Checking live GPS…' : 'No live buses to list.'}</li>}
      </ul>
    </>
  );
}
