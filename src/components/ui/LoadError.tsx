import { useCityStore } from '../../store/useCityStore';

/** "It didn't load", with a button to try again: panels and map layers all reload on the store's `retry`. */
export function LoadError({ children, className = '' }: { children: string; className?: string }) {
  const retryData = useCityStore((s) => s.retryData);
  return (
    <div role="alert" className={`text-[13px] leading-snug text-danger ${className}`}>
      <p>{children} Check the connection.</p>
      <button type="button" onClick={retryData} className="mt-2 rounded-full bg-ink px-3.5 py-1.5 text-[12.5px] font-semibold text-paper max-md:min-h-10">
        Try again
      </button>
    </div>
  );
}
