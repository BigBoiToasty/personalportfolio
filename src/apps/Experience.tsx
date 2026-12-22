import { NextStep } from "./Tags";

const ROLES = [
  {
    role: "Software Engineering Intern",
    org: "Innodisk",
    place: "Fremont, CA",
    dates: "Jun - Sep 2026",
    points: [
      "Validated Innodisk's APEX and AXMB AI solutions within a 50-person engineering department.",
      "Ran hundreds of diagnostic test cases across hardware configurations, catching memory leaks under sustained AI workloads and thermal limits before client deployment.",
      "Led a project that took apart 20+ legacy servers and reused their parts to build high-performance AI test environments.",
    ],
  },
  {
    role: "Software Engineering Intern",
    org: "Innodisk",
    place: "Fremont, CA",
    dates: "Jul - Sep 2023",
    points: [
      "Wrote 50+ automated test scripts and internal tools for SSD/HDD firmware, cutting manual testing time by 40%.",
      "Debugged storage drivers and firmware on Linux and Windows and logged 100+ critical pre-release defects.",
    ],
  },
  {
    role: "Underclassmen Representative",
    org: "Competitive Programming Club",
    place: "Santa Clara University",
    dates: "2024 - 2025",
    points: ["Ran 3 coding competitions and doubled turnout from 50 to 100+ attendees."],
  },
];

/** Consecutive roles at the same place share one heading (a return offer reads as one story). */
function groupByOrg(roles: typeof ROLES) {
  const groups: { org: string; place: string; roles: typeof ROLES }[] = [];
  for (const r of roles) {
    const last = groups.at(-1);
    if (last?.org === r.org) last.roles.push(r);
    else groups.push({ org: r.org, place: r.place, roles: [r] });
  }
  return groups;
}

export default function Experience() {
  return (
    <article className="mx-auto max-w-2xl px-5 py-8 sm:px-8 text-[15px] leading-relaxed text-mizu-foam/90">
      <h1 className="font-display text-3xl font-semibold tracking-tight text-mizu-foam">Experience</h1>

      {groupByOrg(ROLES).map(({ org, place, roles }) => (
        <section key={org} className="mt-8">
          <h2 className="font-display text-lg font-semibold text-mizu-foam">{org}</h2>
          <p className="text-sm text-mizu-deep">{place}</p>
          {roles.map((r) => (
            <div key={r.dates} className="mt-3">
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="font-medium text-mizu-foam">{r.role}</h3>
                <span className="shrink-0 text-sm text-mizu-deep">{r.dates}</span>
              </div>
              <ul className="mt-1.5 list-disc space-y-1.5 pl-5 text-mizu-foam/85">
                {r.points.map((pt) => (
                  <li key={pt}>{pt}</li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}

      <NextStep />
    </article>
  );
}
