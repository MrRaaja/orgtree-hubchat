// Claude usage limits (docs/usage-limits.md): the title-bar pill (desktop) and the bars in
// Settings › Claude usage. The numbers come from the "claude-usage" hub contact (lib/usage.ts).
import { useEffect, useState } from "react";
import { useSnap } from "../lib/store";
import { level, liveLimits, pillText, resetText, stale, untilText, usageFrom, type Usage, type UsageLimit } from "../lib/usage";

/** The usage the directory carries, and a clock that moves each minute (reset times, staleness). */
export function useUsage(): { usage: Usage | null; now: number } {
  const snap = useSnap();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  return { usage: usageFrom(snap.directory), now };
}

/** Asks the desktop layout to open Settings at a section (Desktop.tsx listens). */
export function openSettingsAt(tab: string) {
  window.dispatchEvent(new CustomEvent("hc-open-settings", { detail: tab }));
}

/** Title bar: "5h 23% · Wk 79% · Fable 72%", coloured by the fullest limit; opens Settings › Claude usage. */
export function UsagePill() {
  const { usage, now } = useUsage();
  const ls = liveLimits(usage, now);
  if (!ls.length) return null;
  const worst = level(Math.max(...ls.map((l) => l.percent)));
  const tip = ls.map((l) => `${l.label}: ${Math.round(l.percent)}% used${l.resetsAt ? ", " + resetText(l.resetsAt, now) : ""}`).join("\n")
    + (stale(usage, now) ? "\nNot updated for a while: no Claude Code session is running." : "");
  return (
    <button type="button" className={"tb-usage lvl-" + worst + (stale(usage, now) ? " stale" : "")} title={tip}
      aria-label={"Claude usage. " + tip.replace(/\n/g, ". ")} onClick={() => openSettingsAt("usage")}>
      <span className="tb-usage-bars" aria-hidden="true">{ls.map((l) => <i key={l.key} className={"lvl-" + level(l.percent)} style={{ height: Math.max(2, Math.min(100, l.percent)) * 0.14 + "px" }} />)}</span>
      {pillText(ls)}
    </button>
  );
}

function Bar({ l, now }: { l: UsageLimit; now: number }) {
  const p = Math.round(l.percent);
  return (
    <div className="usage-row">
      <div className="usage-h"><span className="usage-n">{l.label}</span><span className={"usage-p lvl-" + level(l.percent)}>{p}% used</span></div>
      <div className="usage-bar" role="progressbar" aria-label={l.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, p)}>
        <i className={"lvl-" + level(l.percent)} style={{ width: Math.min(100, l.percent) + "%" }} />
      </div>
      {l.resetsAt ? <div className="usage-r">{resetText(l.resetsAt, now)} · {untilText(l.resetsAt, now)}</div> : null}
    </div>
  );
}

/** The bars, for Settings (and the New session picker). `compact` leaves out the notes. */
export function UsageBars({ compact }: { compact?: boolean }) {
  const { usage, now } = useUsage();
  const ls = liveLimits(usage, now);
  if (!ls.length) {
    return compact ? null : (
      <div className="usage-empty">
        No usage numbers yet. They come from the <b>claude-usage</b> contact on your hub, which the
        claude_usage.py script on the PC that runs Claude Code keeps up to date (Help: docs/usage-limits.md).
      </div>
    );
  }
  return (
    <div className={"usage" + (compact ? " compact" : "")}>
      {ls.map((l) => <Bar key={l.key} l={l} now={now} />)}
      {compact ? null : <div className="usage-note">
        {usage?.at ? "Updated " + new Date(usage.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : ""}
        {stale(usage, now) ? " · not updated for a while: no Claude Code session is running" : ""}
      </div>}
    </div>
  );
}
