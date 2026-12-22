import { useEffect, useRef, useState } from "react";
import { KOI_PATHS } from "../pond/koi";

interface Caught {
  common: number;
  rare: number;
}

/**
 * The GMK Mizu deskmat koi, top-down, facing right in a 44×24 box: a long
 * slender body that tapers into a flowing fan tail, a round light-blue spot
 * on the head, large swept-back pectoral fins, a light highlight line along
 * the back and two long barbels that sweep back past the head. This is the
 * still one, for the dock; the swimming fish (and the rare navy-bodied koi)
 * draw the same paths on canvas in pond/koi.ts.
 */
function FishIcon({ className }: { className?: string }) {
  const body = "fill-white stroke-koi-light";
  const line = "stroke-koi-light";

  return (
    <svg viewBox="0 0 44 24" className={`overflow-visible ${className ?? ""}`} strokeWidth={0.8} strokeLinejoin="round" strokeLinecap="round">
      <path className={body} d={KOI_PATHS.tail} />
      <path className={line} fill="none" strokeWidth={0.5} d={KOI_PATHS.rays} />
      <path className="fill-white" d={KOI_PATHS.rear} />
      <path className={line} fill="none" d={KOI_PATHS.rearLine} />
      <path className="fill-white" d={KOI_PATHS.front} />
      <path className={line} fill="none" d={KOI_PATHS.frontLine} />
      <path className={line} fill="none" strokeWidth={0.5} d={KOI_PATHS.highlight} />
      <ellipse cx="36.3" cy="12" rx="2.8" ry="2.3" className="fill-koi-light" />
      <path className={body} d={KOI_PATHS.finTop} />
      <path className={body} d={KOI_PATHS.finBottom} />
      <path className={line} fill="none" strokeWidth={0.5} d={KOI_PATHS.barbels} />
      <circle cx="40.2" cy="9.9" r="0.7" className="fill-koi-light" />
      <circle cx="40.2" cy="14.1" r="0.7" className="fill-koi-light" />
    </svg>
  );
}

/** Lives at the end of the dock. The popover opens upward (the dock sits at
 * the bottom) and closes on any click elsewhere, Escape, or the dock tucking
 * away — it must never linger over a panel. */
export function CatchBadge({ caught, revealed }: { caught: Caught; revealed: boolean }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const total = caught.common + caught.rare;

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("keydown", key);
    };
  }, [open]);

  if (open && !revealed) setOpen(false); // derive-on-change during render: tucked dock ⇒ closed popover

  return (
    <div ref={rootRef} className="relative text-left text-xs">
      <button
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        title="Fish caught"
        aria-label={`${total} fish caught`}
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-mizu-foam transition-colors hover:bg-mizu-cap/10"
      >
        <FishIcon className="h-4 w-7" />
        <span key={total} aria-hidden className="animate-count-pop inline-block font-medium">
          {total}
        </span>
      </button>
      {/* a catch is announced politely, without moving focus */}
      <span role="status" className="sr-only">
        {total === 1 ? "Caught a fish" : `${total} fish caught`}
      </span>

      {open && (
        <div className="absolute right-0 bottom-full mb-2 min-w-36 rounded-lg border border-mizu-cap/30 bg-mizu-surface/95 p-2.5 shadow-[0_8px_24px_-8px_rgba(36,43,59,0.5)] backdrop-blur">
          <div className="flex items-center justify-between gap-4 text-mizu-deep">
            <span>common</span>
            <span className="text-mizu-foam">{caught.common}</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-4">
            <span className="text-mizu-bright">rare</span>
            <span className="text-mizu-foam">{caught.rare}</span>
          </div>
        </div>
      )}
    </div>
  );
}
