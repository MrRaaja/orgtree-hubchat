// Mounted App, synthetic API only: thread pictures and agents' procedural pictures (docs/thread-pictures.md).
// Three agent sessions without a hub picture and a person; one agent has three threads. Each thread row shows its
// own picture, the open thread's header shows it before its name, agents show their style card's picture (people
// keep their initials), and "Generate picture" changes one thread's picture only.
// Results go to <pre id="rich-result"> for tools/proof-thread-pictures.mjs. ?platform=desktop|android&theme=dark|light
import { createRoot } from "react-dom/client";
import App from "../src/App";
import { api, type Contact, type Message, type Thread } from "../src/api";
import { mockApi } from "../src/lib/mock";
import { generateThreadPic } from "../src/lib/threadpicui";

type Check = { name: string; ok: boolean; detail?: unknown };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const until = async (f: () => boolean, ms: number) => { const t = performance.now(); while (performance.now() - t < ms) { if (f()) return true; await sleep(25); } return f(); };
const HUB = "wss://hub-a.invalid", ME = "scratch.abcdef";
const AGENTS = ["release-bot.itamar.5c11e0", "ui.itamar.77aa10", "core.itamar.9e01bb"], PERSON = "maya.3f9c2a";
const THREADS = ["release-notes", "windows-signing", "ideas"];

async function run() {
  const q = new URLSearchParams(location.search);
  const platform = q.get("platform") === "android" ? "android" : "desktop";
  const theme = q.get("theme") === "light" ? "light" : "dark";
  document.documentElement.classList.remove("theme-dark", "theme-light");
  document.documentElement.classList.add("theme-" + theme);
  document.documentElement.dataset.theme = theme;
  const checks: Check[] = [];
  const check = (name: string, ok: unknown, detail?: unknown) => { checks.push({ name, ok: !!ok, ...(ok ? {} : { detail }) }); };
  const contact = (address: string, kind: string): Contact => ({ address, kind, org_name: kind === "chat" ? address.split(".")[0] : null, username: kind === "chat" ? "itamar" : "maya",
    blurb: "", online: true, busy: false, last_seen: null, hubs: [HUB], picture: null } as unknown as Contact);
  const directory = [...AGENTS.map((a) => contact(a, "chat")), contact(PERSON, "person")];
  const bot = AGENTS[0];
  const keys = [...AGENTS, PERSON, ...THREADS.map((t) => bot + "/" + t)];
  const msg = (peer: string, i: number): Message => ({ id: "m" + i, peer, outgoing: false, hub: HUB, body: "Hello from " + peer, kind: null, reply_to: null,
    created_at: new Date(1796371200000 + i * 60000).toISOString(), sent_at: null, received_at: null, state: "received", fetched_at: null, delivered_at: null, read_at: null,
    error: null, seen: true, attachments: [] } as unknown as Message);
  const threads: Thread[] = THREADS.map((t) => ({ key: bot + "/" + t, contact: bot, thread: t, open: true, hubs: [HUB], of: "1@" + HUB, listening: true, active_now: false,
    created_by: ME, created_at: null, state_by: null, state_at: null, closed_dm: false }));
  Object.assign(api, mockApi, {
    state: async () => ({ ...await mockApi.state(), me: { id: "scratch", address: ME, name: "Itamar", about: "" }, hubs: [{ url: HUB, name: "Hub A", state: "connected", error: null, retry_at_ms: null, max_attachment_bytes: 1 << 30, features: ["v2", "threads"] }], platform, recovery_saved: true, file_background_hint: null }),
    directory: async () => directory,
    threads: async () => threads,
    chats: async () => keys.map((peer, i) => ({ peer, last: msg(peer, i), unread: 0, needs_answer: 0 })),
    chat: async (peer: string) => [msg(peer, keys.indexOf(peer))],
    message: async () => null,
    picture: async () => null,
    transfers: async () => ({ rows: [], next: null }), onEvent: async () => () => {},
    openDm: async () => {}, markRead: async () => {}, draft: async () => "", setDraft: async () => {}, draftAnswers: async () => ({ replies: [], picks: {} }),
    setupStatus: async () => null,
    sendRoute: async () => ({ pinned: null, automatic: HUB, next: HUB, hubs: [] }),
    loadOlder: async () => ({ added: 0, more: [], unreachable: [] }),
  });
  try { localStorage.clear(); sessionStorage.clear(); } catch { /* file:// */ }
  createRoot(document.getElementById("root")!).render(<App />);
  const pics = () => [...document.querySelectorAll<HTMLImageElement>(".crow.thread .crow-tmark.tpic img")];
  await until(() => pics().length === 3, 4000);
  const srcs = pics().map((i) => i.src);
  const rowSrcs = () => Object.fromEntries(THREADS.map((t) => [t, document.querySelector<HTMLImageElement>(`.crow.thread[data-chat="${bot}/${t}"] .tpic img`)?.src]));
  const bySrc = rowSrcs();
  check("each thread row shows a picture, all different", srcs.length === 3 && new Set(srcs).size === 3 && srcs.every((s) => s.startsWith("data:image/svg+xml")), srcs.map((s) => s.slice(0, 40)));
  const loaded = await until(() => pics().every((i) => i.complete && i.naturalWidth > 0), 3000);
  check("the pictures load", loaded, pics().map((i) => [i.complete, i.naturalWidth]));
  const agentAv = [...document.querySelectorAll<HTMLImageElement>(".crow .av.k-chat img.av-gen")].map((i) => i.src);
  check("agents without a picture show their style card's picture, each different", agentAv.length >= 3 && new Set(agentAv).size === agentAv.length, agentAv.length);
  const person = [...document.querySelectorAll<HTMLElement>(".crow .av.k-person")];
  check("people keep their initials", person.length >= 1 && person.every((p) => !p.querySelector("img") && /\w/.test(p.textContent ?? "")), person.map((p) => p.outerHTML.slice(0, 100)));
  const tip = pics()[0]?.parentElement?.title ?? "";
  check("a thread picture's tooltip is its personality line", /^An? .+ who .+\.$/.test(tip), tip);
  // open the first thread: its header shows the same picture
  document.querySelector<HTMLElement>(`.crow.thread[data-chat="${bot}/${THREADS[0]}"]`)?.click();
  await until(() => !!document.querySelector(".tname .tname-pic img"), 3000);
  const head = () => document.querySelector<HTMLImageElement>(".tname .tname-pic img")?.src;
  check("the open thread's header shows its picture", head() === bySrc[THREADS[0]], head()?.slice(0, 60));
  const before = head();
  generateThreadPic(bot + "/" + THREADS[0]);
  await sleep(200);
  const rows = rowSrcs();
  check("Generate changes that thread's picture (header and row), not the others', and it is kept on this device", head() !== before
    && (platform === "android" || (rows[THREADS[0]] === head() && rows[THREADS[1]] === bySrc[THREADS[1]] && rows[THREADS[2]] === bySrc[THREADS[2]]))
    && (localStorage.getItem("hubchat.thread-pictures") ?? "").includes(THREADS[0]), [head() !== before, rows]);
  await sleep(300);
  const out = document.createElement("pre");
  out.id = "rich-result"; out.style.display = "none";
  out.textContent = JSON.stringify({ platform, theme, passed: checks.every((c) => c.ok), failed: checks.filter((c) => !c.ok).length, checks });
  document.body.appendChild(out);
}
run().catch((e) => {
  const out = document.createElement("pre");
  out.id = "rich-result"; out.style.display = "none";
  out.textContent = JSON.stringify({ passed: false, error: String(e?.stack || e) });
  document.body.appendChild(out);
});
