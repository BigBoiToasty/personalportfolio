import Tags, { RESUME_URL, SECTION_LABEL } from "./Tags";

const SKILLS: [string, string[]][] = [
  ["Languages", ["C/C++", "Python", "TypeScript", "JavaScript", "Java", "Swift", "SQL", "Assembly"]],
  ["Frameworks", ["React", "Svelte", "Node.js", "Express", "Flask", "Socket.io"]],
  ["Infrastructure", ["Linux", "Docker", "Proxmox", "ZFS", "AWS", "PostgreSQL", "Supabase", "Tailscale", "Prometheus", "Grafana"]],
];

export default function About() {
  return (
    <article className="mx-auto max-w-2xl px-5 py-8 sm:px-8 text-[15px] leading-relaxed text-mizu-foam/90">
      <h1 className="font-display text-3xl font-semibold tracking-tight text-mizu-foam">About</h1>

      <p className="mt-4 text-mizu-foam/85">
        I'm a Computer Science student at Santa Clara University with a minor in Math, graduating
        December 2027. I like working where software meets hardware, whether that's testing AI
        hardware at Innodisk or running my own server rack at home.
      </p>
      <p className="mt-3 text-mizu-foam/85">
        Outside of code, I led a 20+ person trumpet section in marching band and tutor students in
        calculus.
      </p>

      <h2 className={`mt-8 ${SECTION_LABEL}`}>Currently</h2>
      <p className="text-mizu-foam/85">Looking for software engineering internships</p>

      <h2 className={`mt-6 ${SECTION_LABEL}`}>Skills</h2>
      <dl className="space-y-2.5">
        {SKILLS.map(([group, items]) => (
          <div key={group} className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-3">
            <dt className="shrink-0 text-sm text-mizu-deep sm:w-28">{group}</dt>
            <dd>
              <Tags items={items} className="" />
            </dd>
          </div>
        ))}
      </dl>

      <a
        href={RESUME_URL}
        target="_blank"
        rel="noreferrer"
        className="mt-8 inline-block rounded-md bg-mizu-cap px-4 py-2 text-sm font-medium text-mizu-legend transition-colors hover:bg-mizu-cap/90"
      >
        View Resume ↗
      </a>
    </article>
  );
}
