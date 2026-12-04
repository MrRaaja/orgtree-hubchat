// Mounted desktop/Android check of the Claude usage meter (tools/usage-entry.tsx), dark and light: the real App on
// synthetic state, bundled by Vite as one classic script so it runs from file://, driven by a headless Chromium (Edge
// on Windows from WSL, or any Chromium): --dump-dom reads the checks, --screenshot captures each view.
//   node tools/proof-usage.mjs <out-dir> [repo]      (repo: default the current folder)
// Env: USAGE_BROWSER (default: Windows Edge through /mnt/c). The out dir must be reachable by the browser (under
// /mnt/c for Windows Edge) and new.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const out = path.resolve(process.argv[2] || "");
const repo = path.resolve(process.argv[3] || process.cwd());
if (!process.argv[2]) throw Error("usage: node tools/proof-rich.mjs <out-dir> [repo]");
if (fs.existsSync(out)) throw Error("The output folder must be new: " + out);
const browser = process.env.USAGE_BROWSER || "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const winPath = (p) => (p.startsWith("/mnt/") ? p[5].toUpperCase() + ":" + p.slice(6) : p);
const fileUrl = (p) => "file:///" + winPath(p).replace(/^\//, "");

const req = createRequire(path.join(repo, "package.json"));
const { build } = await import(req.resolve("vite"));
const react = (await import(req.resolve("@vitejs/plugin-react"))).default;
fs.mkdirSync(out, { recursive: true });
await build({
  configFile: false, root: repo, logLevel: "warn", plugins: [react()],
  define: { "process.env.NODE_ENV": '"production"' },
  build: { outDir: out, emptyOutDir: false, assetsInlineLimit: 0, cssCodeSplit: false, minify: false,
    lib: { entry: path.join(repo, "tools/usage-entry.tsx"), formats: ["iife"], name: "usageFixture", fileName: () => "entry.js", cssFileName: "entry" } },
});
const sheet = fs.readdirSync(out).find((f) => f.endsWith(".css"));
const results = [];
for (const platform of ["desktop", "android"]) {
  const names = ["tokens.css", "base.css", "app.css", ...(platform === "desktop" ? ["desktop.css", "app-desktop.css"] : ["mobile.css", "app-mobile.css"])];
  fs.writeFileSync(path.join(out, platform + ".css"), names.map((n) => fs.readFileSync(path.join(repo, "src/styles", n), "utf8")).join("\n"));
  fs.writeFileSync(path.join(out, platform + ".html"), `<!doctype html><html class="theme-dark" data-platform="${platform}"><head><meta charset="utf-8"><link rel="stylesheet" href="${platform}.css">${sheet ? `<link rel="stylesheet" href="${sheet}">` : ""}</head><body><div id="root" style="height:100vh"></div><script src="entry.js"></script></body></html>`);
  for (const [theme, view] of [["dark", "main"], ["dark", "settings"], ["light", "settings"]]) {
    const url = fileUrl(path.join(out, platform + ".html")) + `?platform=${platform}&theme=${theme}&view=${view}`;
    const size = platform === "desktop" ? "1100,700" : "500,1000";
    const common = ["--headless", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", `--user-data-dir=${winPath(path.join(out, "profile"))}`, `--window-size=${size}`, "--virtual-time-budget=8000"];
    const dom = spawnSync(browser, [...common, "--dump-dom", url], { encoding: "utf8", timeout: 120000, maxBuffer: 64e6 });
    const m = /<pre id="usage-result"[^>]*>([\s\S]*?)<\/pre>/.exec(dom.stdout || "");
    const unesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
    const r = m ? JSON.parse(unesc(m[1])) : { passed: false, error: "no result", stderr: (dom.stderr || "").slice(-2000) };
    const shot = path.join(out, `${platform}-${view}-${theme}.png`);
    spawnSync(browser, [...common, `--screenshot=${winPath(shot)}`, url], { encoding: "utf8", timeout: 120000 });
    results.push({ platform, theme, view, shot: fs.existsSync(shot) ? shot : null, ...r });
  }
}
fs.rmSync(path.join(out, "profile"), { recursive: true, force: true });
for (const r of results) {
  console.log(`${r.platform}/${r.view}/${r.theme}: ${r.passed ? "PASS" : "FAIL"}${r.error ? " " + r.error : ""}`);
  for (const c of r.checks || []) console.log(`  ${c.ok ? "ok " : "NOT"} ${c.name}${c.ok ? "" : " " + String(JSON.stringify(c.detail)).slice(0, 300)}`);
}
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(results, null, 1));
const ok = results.every((r) => r.passed);
console.log(ok ? "all views pass" : "FAILURES");
process.exitCode = ok ? 0 : 1;
