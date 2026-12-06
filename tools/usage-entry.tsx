// Mounted App, synthetic API only: Claude usage limits (docs/usage-limits.md). The directory holds a
// "claude-usage" contact whose about line carries the limits, as tools/claude-usage/claude_usage.py
// writes it. No hub, no network. Results go to <pre id="usage-result"> (JSON) for tools/proof-usage.mjs.
// ?platform=desktop|android&theme=dark|light&view=main|settings
import { createRoot } from "react-dom/client";
import App from "../src/App";
import { api, type Contact } from "../src/api";
import { mockApi } from "../src/lib/mock";

type Check = { name: string; ok: boolean; detail?: unknown };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const until = async (f: () => boolean, ms: number) => { const t = performance.now(); while (performance.now() - t < ms) { if (f()) return true; await sleep(25); } return f(); };
const ME = "scratch.abcdef", HUB = "wss://hub-a.invalid";

async function run() {
  const q = new URLSearchParams(location.search);
  const platform = q.get("platform") === "android" ? "android" : "desktop";
  const theme = q.get("theme") === "light" ? "light" : "dark";
  const view = q.get("view") === "settings" ? "settings" : "main";
  document.documentElement.classList.remove("theme-dark", "theme-light");
  document.documentElement.classList.add("theme-" + theme);
  document.documentElement.dataset.theme = theme;
  const checks: Check[] = [];
  const check = (name: string, ok: unknown, detail?: unknown) => { checks.push({ name, ok: !!ok, ...(ok ? {} : { detail }) }); };
  const s = Math.floor(Date.now() / 1000);
  const about = `Claude usage · 5h 23% · week 82% · Fable 72% [hcu1 t:${s - 60} s:23:${s + 3 * 3600 + 1200} w:82.4:${s + 26 * 3600} m.Fable:72.2:${s + 26 * 3600}]`;
  const c = (address: string, org_name: string, blurb: string) => ({ address, kind: "chat", org_name, username: "itamar", blurb, online: true, busy: false, last_seen: null, hubs: [HUB], picture: null } as unknown as Contact);
  const directory: Contact[] = [c("claude-usage.itamar.c20378", "claude-usage", about), c("neovision.itamar.9e1851", "neovision", "independent agent session")];
  Object.assign(api, mockApi, {
    state: async () => ({ ...await mockApi.state(), me: { id: "scratch", address: ME, name: "Itamar", about: "" }, hubs: [{ url: HUB, name: "Hub A", state: "connected", error: null, retry_at_ms: null, max_attachment_bytes: 1 << 30, features: ["v2"] }], platform, recovery_saved: true, file_background_hint: null }),
    directory: async () => directory,
    chats: async () => [], chat: async () => [], message: async () => null, picture: async () => null,
    transfers: async () => ({ rows: [], next: null }), onEvent: async () => () => {},
    setupStatus: async () => null,
  });
  try { localStorage.clear(); sessionStorage.clear(); } catch { /* file:// */ }
  createRoot(document.getElementById("root")!).render(<App />);
  await sleep(300);

  if (platform === "desktop") {
    const pill = () => document.querySelector<HTMLElement>(".tb-usage");
    await until(() => !!pill(), 3000);
    check("title bar pill shows every limit", pill()?.textContent === "5h 23% · Wk 82% · Fable 72%", pill()?.textContent);
    check("pill takes the fullest limit's colour (82% = warn)", pill()?.classList.contains("lvl-warn"), pill()?.className);
    check("pill tooltip names each limit and its reset", /5-hour: 23% used, resets/.test(pill()?.title ?? "") && /Fable weekly: 72% used/.test(pill()?.title ?? ""), pill()?.title);
    check("pill is a no-drag island", getComputedStyle(pill()!).getPropertyValue("app-region") === "no-drag" || getComputedStyle(pill()!).getPropertyValue("-webkit-app-region") === "no-drag", null);
    if (view === "settings") pill()?.click();
  } else {
    await until(() => !!document.querySelector('[aria-label="Settings"]'), 3000);
    check("Android has no title bar pill", !document.querySelector(".tb-usage"), null);
  }
  if (platform === "android" && view === "settings") {
    const gear = () => document.querySelector<HTMLElement>('[aria-label="Settings"]');
    await until(() => !!gear(), 3000);
    gear()?.click();
    const row = () => [...document.querySelectorAll<HTMLElement>(".li")].find((e) => /Claude usage/.test(e.textContent ?? ""));
    await until(() => !!row(), 3000);
    check("Settings list row sums the limits", /5h 23% · Wk 82% · Fable 72%/.test(row()?.textContent ?? ""), row()?.textContent);
    row()?.click();
  }
  if (view === "settings") {
    const bars = () => [...document.querySelectorAll<HTMLElement>(".usage-row")];
    await until(() => bars().length === 3, 3000);
    check("three bars: 5-hour, weekly, Fable weekly", bars().map((b) => b.querySelector(".usage-n")?.textContent).join("|") === "5-hour|Weekly|Fable weekly", bars().map((b) => b.textContent));
    check("bars are progressbars with their value", bars().map((b) => b.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).join() === "23,82,72", null);
    check("each bar says when it resets", bars().length === 3 && bars().every((b) => /resets .* · in \d/.test(b.querySelector(".usage-r")?.textContent ?? "")), bars().map((b) => b.querySelector(".usage-r")?.textContent));
  }
  const pre = document.createElement("pre");
  pre.id = "usage-result";
  pre.style.display = "none";
  pre.textContent = JSON.stringify({ passed: checks.length > 0 && checks.every((x) => x.ok), checks });
  document.body.append(pre);
}
void run().catch((e) => { const pre = document.createElement("pre"); pre.id = "usage-result"; pre.textContent = JSON.stringify({ passed: false, error: String(e) }); document.body.append(pre); });
