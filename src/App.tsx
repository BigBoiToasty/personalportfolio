import { useEffect, useRef, useState } from "react";
import Dock from "./components/Dock";
import Home from "./components/Home";
import WindowManager, { NARROW_QUERY, type PaneSpec } from "./components/WindowManager";
import { APPS, APP_MAP, type AppId } from "./apps/registry";
import { PondProvider } from "./pond/PondContext";
import FishLayer from "./pond/FishLayer";
import PondFloor from "./components/PondFloor";
import { useMediaQuery } from "./hooks/useMediaQuery";

const EXIT_MS = 180; // keep in sync with --animate-pane-out in index.css

/** Open windows live in the URL hash (#projects,about) so a link can open them. */
const fromHash = (): AppId[] =>
  window.location.hash.slice(1).split(",").filter((x): x is AppId => x in APP_MAP);

export default function App() {
  const [open, setOpen] = useState<AppId[]>(fromHash);
  const [closing, setClosing] = useState<AppId[]>([]);
  // phones show one window at a time: this one
  const [active, setActive] = useState<AppId | null>(() => fromHash().at(-1) ?? null);
  const narrow = useMediaQuery(NARROW_QUERY);

  // opening a window adds a history entry, so Back (or a phone's swipe back)
  // closes it instead of leaving the site; closes just rewrite the entry
  const prevCountRef = useRef(open.length);
  useEffect(() => {
    const { pathname, search, hash } = window.location;
    const next = open.length ? `#${open.join(",")}` : "";
    if (next !== hash) {
      const url = next || pathname + search;
      if (open.length > prevCountRef.current) window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    }
    prevCountRef.current = open.length;
    document.title = open.length ? `${APP_MAP[open[open.length - 1]].label} · Christopher Le` : "Christopher Le";
  }, [open]);

  useEffect(() => {
    const onHash = () => {
      const ids = fromHash();
      setOpen(ids);
      setActive(ids.at(-1) ?? null);
    };
    window.addEventListener("popstate", onHash);
    return () => window.removeEventListener("popstate", onHash);
  }, []);

  function close(ids: AppId[]) {
    if (ids.length === 0) return;
    const rest = open.filter((x) => !ids.includes(x));
    setClosing((c) => [...c, ...ids]);
    window.setTimeout(() => {
      setOpen((o) => o.filter((x) => !ids.includes(x)));
      setClosing((c) => c.filter((x) => !ids.includes(x)));
      setActive((a) => (a && ids.includes(a) ? (rest.at(-1) ?? null) : a));
      // the focused element may have just been removed — land keyboard focus
      // on the next window still open, else on the closed app's dock button
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        const target = rest.length ? `pane-${rest.at(-1)}` : `dock-${ids.at(-1)}`;
        document.getElementById(target)?.focus({ preventScroll: true });
      });
    }, EXIT_MS);
  }

  function toggle(id: AppId) {
    if (!open.includes(id)) {
      // cap the grid at 4; a 5th click evicts the oldest
      setOpen((o) => [...o, id].slice(-4));
      setActive(id);
      return;
    }
    // phones: the dock only switches which window is shown; × closes
    if (narrow) {
      setActive(id);
      requestAnimationFrame(() => document.getElementById(`pane-${id}`)?.focus({ preventScroll: true }));
      return;
    }
    close([id]);
  }

  // keys 1-4 toggle the matching window, Escape closes everything
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // browser/OS shortcuts (Ctrl+1 = first tab) and held-down keys aren't ours
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.key === "Escape") return close(open);
      const n = Number(e.key);
      if (n >= 1 && n <= APPS.length) toggle(APPS[n - 1].id);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // toggle/close close over `open`, `active` and `narrow`; re-bind when they change
  }, [open, active, narrow]);

  const panes: PaneSpec[] = open.map((id) => {
    const app = APP_MAP[id];
    const Content = app.Component;
    return {
      id,
      title: app.label,
      icon: app.icon,
      content: <Content />,
      closing: closing.includes(id),
    };
  });

  return (
    <PondProvider>
      <main className="relative h-full w-full overflow-hidden bg-mizu-abyss">
        <PondFloor />
        {open.length === 0 ? (
          <Home />
        ) : (
          // touch screens keep the dock up, so leave room for it under the windows
          // relative: stack above the absolutely-positioned PondFloor, like Home does
          <div className="relative h-full w-full [@media(hover:none)]:pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
            <WindowManager panes={panes} activeId={active} onClose={(id) => close([id as AppId])} />
          </div>
        )}
        <FishLayer />
        <Dock open={open} current={narrow ? active : null} onToggle={toggle} docked={open.length > 0} />
      </main>
    </PondProvider>
  );
}
