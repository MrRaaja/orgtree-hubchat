// Mounted App, synthetic API only: the Markdown file viewer (docs/md-viewer.md). An agent sends a .md file; its card
// offers View, which opens the file rendered (headings, a table, a task list, a code block, a callout, a highlight),
// links external only, raw HTML and pictures inert, and closes on Escape (desktop) or Back (Android). It is left open
// for the screenshot. No hub, no network. Results go to <pre id="mdv-result"> (JSON) for tools/proof-md-viewer.mjs.
// ?platform=desktop|android&theme=dark|light
import { createRoot } from "react-dom/client";
import App from "../src/App";
import { api, type Contact, type Message } from "../src/api";
import { mockApi } from "../src/lib/mock";

type Check = { name: string; ok: boolean; detail?: unknown };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const until = async (f: () => boolean, ms: number) => { const t = performance.now(); while (performance.now() - t < ms) { if (f()) return true; await sleep(25); } return f(); };
const BOT = "release-bot.itamar.5c11e0", ME = "scratch.abcdef";

const FILE = `# RC3 test summary

All **412** tests passed; two ==need a look==
before the release.

> [!WARNING] Deploys are frozen
> Until the fix lands.

| Suite | Passed | Time |
| :--- | ---: | ---: |
| core | 268 | 41 s |
| ui | 131 | 18 s |

- [x] Move the logs
- [ ] Retry \`sync_resume\`
- [ ] See [the CI run](https://example.com/ci/418) and [local notes](notes/rc3.md)

\`\`\`diff
- let dir = legacy_log_dir();
+ let dir = app_log_dir();
\`\`\`

![shot](https://example.com/shot.png)

<script>window.__pwned = 1</script><img src=x onerror="window.__pwned = 1">
`;

async function run() {
  const q = new URLSearchParams(location.search);
  const platform = q.get("platform") === "android" ? "android" : "desktop";
  const theme = q.get("theme") === "light" ? "light" : "dark";
  document.documentElement.classList.remove("theme-dark", "theme-light");
  document.documentElement.classList.add("theme-" + theme);
  document.documentElement.dataset.theme = theme;
  const checks: Check[] = [];
  const check = (name: string, ok: unknown, detail?: unknown) => { checks.push({ name, ok: !!ok, ...(ok ? {} : { detail }) }); };
  const directory: Contact[] = [{ address: BOT, kind: "chat", org_name: "release-bot", username: "itamar", blurb: "release agent", online: true, busy: false, last_seen: null, hubs: ["wss://hub-a.invalid"], picture: null } as unknown as Contact];
  const msg = (id: string, name: string, state: string) => ({ id, peer: BOT, outgoing: false, hub: "wss://hub-a.invalid", body: "Summary attached.", kind: null, reply_to: null,
    created_at: new Date(1796371200000 + id.length * 60000).toISOString(), sent_at: null, received_at: null, state: "received", fetched_at: null, delivered_at: null, read_at: null,
    error: null, seen: true, attachments: [{ local_id: "a-" + id, hub_id: "h-" + id, name, bytes: new TextEncoder().encode(FILE).length, source: null, local_path: null, state, error: null }] } as unknown as Message);
  const chat: Message[] = [msg("m-gone", "old-notes.md", "expired"), msg("m-pdf", "report.pdf", "remote"), msg("m-md", "rc3-summary.md", "remote")];
  const opened: string[] = [];
  Object.assign(api, mockApi, {
    state: async () => ({ ...await mockApi.state(), me: { id: "scratch", address: ME, name: "Itamar", about: "" }, hubs: [{ url: "wss://hub-a.invalid", name: "Hub A", state: "connected", error: null, retry_at_ms: null, max_attachment_bytes: 1 << 30, features: ["v2"] }], platform, recovery_saved: true, file_background_hint: null }),
    directory: async () => directory,
    chats: async () => [{ peer: BOT, last: chat.at(-1), unread: 0 }],
    chat: async () => chat,
    message: async (id: string) => chat.find((m) => m.id === id) ?? null,
    picture: async () => null,
    attachmentPreview: async (id: string) => { if (id !== "m-md") throw "no preview for this file"; return new TextEncoder().encode(FILE).buffer; },
    transfers: async () => ({ rows: [], next: null }), onEvent: async () => () => {},
    openDm: async () => {}, markRead: async () => {}, draft: async () => "", setDraft: async () => {}, draftAnswers: async () => ({ replies: [], picks: {} }),
    setupStatus: async () => null,
    sendRoute: async () => ({ pinned: null, automatic: "wss://hub-a.invalid", next: "wss://hub-a.invalid", hubs: [] }),
    loadOlder: async () => ({ added: 0, more: [], unreachable: [] }),
  });
  // links go out through window.open outside Tauri (lib/native openLink)
  window.open = ((u: string) => { opened.push(String(u)); return null; }) as typeof window.open;
  try { localStorage.clear(); sessionStorage.clear(); } catch { /* file:// */ }
  createRoot(document.getElementById("root")!).render(<App />);
  await sleep(300);
  const row = () => [...document.querySelectorAll<HTMLElement>(".crow")].find((e) => e.querySelector(".crow-prev"));
  await until(() => !!row(), 3000);
  row()?.click();
  const bubble = (id: string) => document.querySelector<HTMLElement>(`.msg[data-id="${id}"] .bubble`);
  await until(() => !!bubble("m-md"), 4000);
  await sleep(200);
  const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

  check("a .md card offers View; an expired .md and a .pdf don't", !!bubble("m-md")?.querySelector(".att-md-view") && !bubble("m-gone")?.querySelector(".att-md-view")
    && !bubble("m-pdf")?.querySelector(".att-md-view") && !!bubble("m-md")?.querySelector(".att-file"), bubble("m-md")?.innerHTML.slice(0, 400));
  const view = () => bubble("m-md")!.querySelector<HTMLElement>(".att-md-view")!.click();
  const doc = () => document.querySelector<HTMLElement>(".mdv-doc");
  const dialog = () => document.querySelector<HTMLElement>(platform === "android" ? ".mdv-screen" : ".mdv-modal");

  // open, close with Escape / Back, open again and leave it for the screenshot
  view();
  await until(() => !!doc(), 3000);
  check("View opens the viewer, titled with the file's name", !!dialog() && text(dialog()).includes("rc3-summary.md"), dialog()?.outerHTML.slice(0, 300));
  if (platform === "android") history.back(); else window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => !dialog(), 2000);
  check(platform === "android" ? "Back closes it" : "Escape closes it", !dialog());
  await sleep(300);
  view();
  await until(() => !!doc(), 3000);
  await sleep(200);
  const d = doc();
  check("headings, the table, the task list and the code block render", !!d?.querySelector("h1.md-h1") && d?.querySelectorAll("table tr").length === 3
    && d?.querySelectorAll(".md-task").length === 3 && d?.querySelectorAll(".md-task.on").length === 1 && !!d?.querySelector(".code .d-add") && !!d?.querySelector("td.al-right"), d?.innerHTML.slice(0, 800));
  check("rich messages work in a file: a callout and a highlight", text(d?.querySelector(".callout.co-warning .callout-h")) === "Deploys are frozen" && d?.querySelector("mark.rx-hl")?.textContent === "need a look", d?.innerHTML.slice(0, 500));
  check("a file's own line break is a space, not a hard break", !d?.querySelector("p br") && text(d?.querySelector("p")).includes("need a look before the release"), d?.querySelector("p")?.innerHTML);
  check("nothing is loaded: no img, no script, raw HTML is text", !d?.querySelector("img, script, iframe, [src], [href], [style]") && text(d).includes("<script>") && !(window as unknown as { __pwned?: number }).__pwned, d?.innerHTML.slice(-400));
  const links = [...(d?.querySelectorAll<HTMLElement>("a.md-a") ?? [])];
  check("an http(s) link is a link; a relative link and a picture's address are not", links.length === 2 && links[0]!.dataset.href === "https://example.com/ci/418"
    && text(d).includes("local notes") && !d?.querySelector('[data-href*="notes/rc3"]'), links.map((a) => a.outerHTML));
  links[0]?.click();
  await sleep(50);
  check("a link opens outside the app", opened.includes("https://example.com/ci/418"), opened);
  const copy = dialog()?.querySelector<HTMLButtonElement>(platform === "android" ? '[aria-label="Copy the Markdown"]' : ".mdv-copy");
  check("Copy is there and enabled", !!copy && !copy.disabled);
  const body = dialog()?.querySelector<HTMLElement>(platform === "android" ? ".scr-body" : ".modal-b");
  check("the body scrolls", !!body && /auto|scroll/.test(getComputedStyle(body).overflowY), body && getComputedStyle(body).overflowY);

  const out = document.createElement("pre");
  out.id = "mdv-result"; out.style.display = "none";
  out.textContent = JSON.stringify({ platform, theme, passed: checks.every((c) => c.ok), failed: checks.filter((c) => !c.ok).length, checks });
  document.body.appendChild(out);
}
run().catch((e) => {
  const out = document.createElement("pre");
  out.id = "mdv-result"; out.style.display = "none";
  out.textContent = JSON.stringify({ passed: false, error: String(e?.stack || e) });
  document.body.appendChild(out);
});
