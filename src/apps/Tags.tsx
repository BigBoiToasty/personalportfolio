/** Small tech chips under a project / section. */
export default function Tags({ items, className = "mt-3" }: { items: string[]; className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-1.5 ${className}`}>
      {items.map((t) => (
        <li key={t} className="rounded-full border border-mizu-dim px-2 py-0.5 text-xs text-mizu-deep">
          {t}
        </li>
      ))}
    </ul>
  );
}

export const LINK = "text-mizu-bright underline decoration-mizu-bright/40 underline-offset-2 transition-colors hover:decoration-mizu-bright";

export const RESUME_URL = "/Christopher-Le-Resume.pdf";
export const EMAIL = "christopherle777@gmail.com";

/** Closing line for the long windows, so a reader who got to the end has somewhere to go. */
export function NextStep({ lead = { label: "Resume", href: RESUME_URL } }: { lead?: { label: string; href: string } }) {
  return (
    <p className="mt-10 border-t border-mizu-dim pt-4 text-sm text-mizu-deep">
      <a href={lead.href} target="_blank" rel="noreferrer" className={LINK}>
        {lead.label} ↗
      </a>
      <span className="mx-2">·</span>
      <a href={`mailto:${EMAIL}`} className={LINK}>
        Email me
      </a>
    </p>
  );
}
export const SECTION_LABEL = "font-display mb-2 text-xs font-semibold uppercase tracking-widest text-mizu-bright";
