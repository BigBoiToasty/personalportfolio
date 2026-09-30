import { useEffect, useRef, useState } from "react";

interface Caught {
  common: number;
  rare: number;
}

/**
 * The GMK Mizu deskmat koi, top-down, facing right in a 44×24 box: a long
 * slender body that tapers into a flowing fan tail, a round light-blue spot
 * on the head, large swept-back pectoral fins, a light highlight line along
 * the back and two long barbels that sweep back past the head. The rare one
 * is the deskmat's second koi — the same drawing as navy-bodied line art.
 * Three nested groups let it bend: `koi-arch` (leap), `koi-rear` (swim
 * sway), `koi-tail` (lags a quarter beat); pectorals carry `koi-fin`.
 * Colours are the koi-* tokens, never re-scoped, so a fish looks the same
 * on the desk and in a panel. Pivot points live in index.css.
 */
export function FishIcon({
  className,
  rare = false,
  onAnimationEnd,
}: {
  className?: string;
  rare?: boolean;
  onAnimationEnd?: React.AnimationEventHandler<SVGSVGElement>;
}) {
  const fill = rare ? "fill-koi-deep" : "fill-white";
  const body = `${fill} stroke-koi-light`;
  const fin = body;
  const line = "stroke-koi-light";
  const spot = "fill-koi-light";

  return (
    <svg
      viewBox="0 0 44 24"
      className={`overflow-visible ${className ?? ""}`}
      onAnimationEnd={onAnimationEnd}
      strokeWidth={0.8}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <g className="koi-arch">
        <g className="koi-rear">
          <g className="koi-tail">
            {/* flowing fan tail: two soft lobes with rippled edges */}
            <path
              className={fin}
              d="M14 12C11 10.8 9 9 7.5 6.5C6.5 4.8 5 3.2 3 3C1.6 3 1.4 4.4 2.4 5.2C1 5.6 0.6 7 2 7.6C3.4 9 4 10.6 3.6 12C4 13.4 3.4 15 2 16.4C0.6 17 1 18.4 2.4 18.8C1.4 19.6 1.6 21 3 21C5 20.8 6.5 19.2 7.5 17.5C9 15 11 13.2 14 12Z"
            />
            {/* fin rays */}
            <path className={line} fill="none" strokeWidth={0.5} d="M12 12C9.5 11.6 7 10.4 4.8 8.2M12 12C9.5 12.4 7 13.6 4.8 15.8" />
          </g>
          {/* rear body — tapers to a narrow tail root; filled and outlined
              separately so the joint with the front never draws a seam */}
          <path className={fill} d="M25.5 8.1C20.5 8.5 16.5 9.7 13 10.7L13 13.3C16.5 14.3 20.5 15.5 25.5 15.9Z" />
          <path className={line} fill="none" d="M25.5 8.1C20.5 8.5 16.5 9.7 13 10.7M25.5 15.9C20.5 15.5 16.5 14.3 13 13.3" />
        </g>
      </g>
      {/* front body + head: long and slim, open at the back (no seam) */}
      <path className={fill} d="M43 12C43 9.8 40 8 36 7.6C31 7.2 26 7.6 21.5 8.3L21.5 15.7C26 16.4 31 16.8 36 16.4C40 16 43 14.2 43 12Z" />
      <path className={line} fill="none" d="M21.5 8.3C26 7.6 31 7.2 36 7.6C40 8 43 9.8 43 12C43 14.2 40 16 36 16.4C31 16.8 26 16.4 21.5 15.7" />
      {/* highlight along the back */}
      <path className={line} fill="none" strokeWidth={0.5} d="M23.5 10C28 9.2 32.5 9 36.5 9.4" />
      {/* the deskmat's round head spot */}
      <ellipse cx="36.3" cy="12" rx="2.8" ry="2.3" className={spot} />
      {/* large swept-back pectoral fins with soft rounded tips */}
      <path className={`koi-fin koi-fin-top ${fin}`} d="M31.5 7.7C31 5.2 29 2.8 25.8 2.3C24.3 2.1 23.9 3.2 25 4.3C26.1 5.4 26.8 6.6 26.9 7.9Z" />
      <path className={`koi-fin koi-fin-bottom ${fin}`} d="M31.5 16.3C31 18.8 29 21.2 25.8 21.7C24.3 21.9 23.9 20.8 25 19.7C26.1 18.6 26.8 17.4 26.9 16.1Z" />
      {/* long barbels sweeping back past the head */}
      <path className={line} fill="none" strokeWidth={0.5} d="M42.6 10.6C44 9.6 43.6 7.4 41 5.6C39.6 4.6 38 4.2 36.5 4M42.6 13.4C44 14.4 43.6 16.6 41 18.4C39.6 19.4 38 19.8 36.5 20" />
      {/* eyes */}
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
        className="flex items-center gap-1.5 rounded-md px-2.5 py-2 text-mizu-foam transition-colors hover:bg-mizu-cap/10"
      >
        <FishIcon className="h-4 w-7" />
        <span key={total} className="animate-count-pop inline-block font-medium">
          {total}
        </span>
      </button>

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
