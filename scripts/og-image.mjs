// Link-preview card: a photo of the real home pond, with bigger type and no
// buttons, so it always matches the site. Needs Chrome and a running server:
//   npm run dev -- --port 8768      then
//   node scripts/og-image.mjs [http://127.0.0.1:8768/] [seed] [out.png]
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [url = "http://127.0.0.1:8768/", seed = "11", out = "public/og-image.png"] = process.argv.slice(2);
const chrome = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const CSS = `
  [data-dock], [data-fish-wall] > div { display: none !important; }
  [data-fish-wall] { translate: 0 1.5rem; }
  [data-fish-wall] h1 { font-size: 132px !important; }
  [data-fish-wall] p { font-size: 30px !important; }
  .home-water .koi canvas { scale: 2 !important; }
`;
// same seed, much the same picture (frame timing moves the koi a little); the CSS goes in before anything is measured
const SETUP = `
  let s = ${Number(seed)};
  Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  new MutationObserver((_, o) => {
    if (!document.head) return;
    o.disconnect();
    document.head.append(Object.assign(document.createElement("style"), { textContent: ${JSON.stringify(CSS)} }));
  }).observe(document, { childList: true, subtree: true });
`;

const browser = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${mkdtempSync(join(tmpdir(), "og-"))}`, "--no-first-run", "about:blank"]);
try {
  const endpoint = await new Promise((resolve, reject) => {
    let log = "";
    browser.stderr.on("data", (d) => {
      log += d;
      const m = log.match(/ws:\/\/\S+/);
      if (m) resolve(m[0]);
    });
    browser.on("error", reject);
    setTimeout(() => reject(new Error("Chrome didn't start")), 15000).unref();
  });
  const ws = new WebSocket(endpoint);
  await new Promise((r) => (ws.onopen = r));
  const pending = new Map();
  let id = 0;
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (!m.id) return;
    const [resolve, reject] = pending.get(m.id);
    if (m.error) reject(new Error(m.error.message));
    else resolve(m.result);
  };
  let sessionId;
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, [resolve, reject]);
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  ({ sessionId } = await send("Target.attachToTarget", { targetId, flatten: true }));
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 630, deviceScaleFactor: 2, mobile: false });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: SETUP });
  await send("Page.navigate", { url });
  await wait(6500); // the ink and lily pads have settled, the koi are in
  await send("Runtime.evaluate", { expression: `document.querySelector(".home-water").dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 880, clientY: 545 }))` });
  await wait(520); // a double ring, mid-spread
  const { data } = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 1200, height: 630, scale: 0.5 } });
  writeFileSync(out, Buffer.from(data, "base64"));
  await send("Browser.close").catch(() => {});
  ws.close();
} finally {
  browser.kill();
}
