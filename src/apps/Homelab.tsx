import Tags, { LINK, NextStep } from "./Tags";

const POINTS = [
  ["GPU sharing", "one RTX 2060 Super is shared between Jellyfin transcoding, Immich photo recognition and local LLMs (Ollama)"],
  ["Automation", "an n8n + local LLM pipeline reads my job-alert emails and sends push notifications"],
  ["Monitoring", "Prometheus and Grafana dashboards for thermals, VRAM and storage health"],
  ["Networking", "remote access over Tailscale, VPN-isolated services, and Wake-on-LAN scripts that start machines on demand"],
  ["Hardware", "custom 3D-printed cooling mounts for the GPU and storage controllers"],
];

export default function Homelab() {
  return (
    <article className="mx-auto max-w-2xl px-5 py-8 sm:px-8 text-[15px] leading-relaxed text-mizu-foam/90">
      {/* links sit beside the title, same as each project in Projects */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-mizu-foam">Homelab</h1>
        <a href="https://github.com/BigBoiToasty/homelab-docs" target="_blank" rel="noreferrer" className={`text-sm ${LINK}`}>
          Docs on GitHub ↗
        </a>
      </div>
      <p className="mt-1 text-mizu-deep">Self-Hosted Infrastructure</p>

      <p className="mt-6 text-mizu-foam/85">
        A Proxmox server running 10+ containerized services on 13TB of redundant ZFS storage.
      </p>

      <img
        src="/homelab-server.jpg"
        alt="The homelab server with its side panel off: a white tower with an RTX 2060 Super, a storage controller card and a stack of drives."
        width={1440}
        height={1080}
        loading="lazy"
        className="mt-5 h-auto w-full rounded-lg"
      />

      <ul className="mt-4 list-disc space-y-1.5 pl-5 text-mizu-foam/85">
        {POINTS.map(([lead, text]) => (
          <li key={lead}>
            <span className="font-medium text-mizu-foam">{lead}:</span> {text}
          </li>
        ))}
      </ul>

      <Tags items={["Proxmox", "Docker", "ZFS", "CUDA", "Tailscale", "Grafana"]} />

      <NextStep lead={{ label: "Docs on GitHub", href: "https://github.com/BigBoiToasty/homelab-docs" }} />
    </article>
  );
}
