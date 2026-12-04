// Claude usage limits (docs/usage-limits.md): tools/claude-usage/claude_usage.py on the PC that runs
// Claude Code puts the limits in the about line of a hub contact named "claude-usage"; the roster
// brings every change to every Hubchat. Pure rules here, no DOM; tools/usage.test.ts.
import type { Contact } from "../api";

export const USAGE_NAME = "claude-usage";
const TAG = /\[hcu1 ([^\]]*)\]\s*$/;

export interface UsageLimit {
  /** "s" 5-hour, "w" weekly (all models), "m.<Model>" that model's weekly */
  key: string;
  label: string;
  /** 0-100 (may pass 100) */
  percent: number;
  /** epoch ms, 0 = unknown */
  resetsAt: number;
}

export interface Usage {
  /** when the publisher read the numbers, epoch ms (0 = unknown) */
  at: number;
  limits: UsageLimit[];
}

export function limitLabel(key: string): string {
  if (key === "s") return "5-hour";
  if (key === "w") return "Weekly";
  if (key.startsWith("m.")) return key.slice(2).replace(/_/g, " ") + " weekly";
  return key;
}

/** An about line -> its limits; null when it carries no usage tag. Unknown or broken parts are skipped. */
export function parseUsage(about: string | null | undefined): Usage | null {
  const m = TAG.exec(about || "");
  if (!m) return null;
  let at = 0;
  const limits: UsageLimit[] = [];
  for (const part of m[1].trim().split(/\s+/)) {
    const bits = part.split(":");
    if (bits[0] === "t" && bits.length === 2) { at = toMs(bits[1]); continue; }
    if (bits.length !== 3 || !/^(s|w|m\.[A-Za-z0-9._-]+)$/.test(bits[0])) continue;
    const percent = Number(bits[1]);
    if (!Number.isFinite(percent) || percent < 0) continue;
    if (limits.some((l) => l.key === bits[0])) continue;
    limits.push({ key: bits[0], label: limitLabel(bits[0]), percent, resetsAt: toMs(bits[2]) });
  }
  return limits.length ? { at, limits } : null;
}

function toMs(s: string): number {
  return /^\d{1,12}$/.test(s) ? Number(s) * 1000 : 0;
}

/** The usage the directory carries: the contact named claude-usage whose numbers are newest. */
export function usageFrom(directory: readonly Contact[]): Usage | null {
  let best: Usage | null = null;
  for (const c of directory) {
    if (c.org_name !== USAGE_NAME) continue;
    const u = parseUsage(c.blurb);
    if (u && (!best || u.at > best.at)) best = u;
  }
  return best;
}

/** Shown now: a window that has reset is dropped (its numbers are from before the reset). */
export function liveLimits(u: Usage | null, now: number): UsageLimit[] {
  return (u?.limits ?? []).filter((l) => !l.resetsAt || l.resetsAt > now);
}

export type Level = "ok" | "warn" | "full";
export const level = (p: number): Level => (p >= 100 ? "full" : p >= 80 ? "warn" : "ok");

/** "resets 15:10" today, "resets Fri 11:00" within a week, else "resets Dec 12". */
export function resetText(at: number, now: number, locale?: string): string {
  if (!at) return "";
  const d = new Date(at), n = new Date(now);
  const hm = d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === n.toDateString()) return "resets " + hm;
  if (at - now < 6.5 * 86400_000) return "resets " + d.toLocaleDateString(locale, { weekday: "short" }) + " " + hm;
  return "resets " + d.toLocaleDateString(locale, { month: "short", day: "numeric" });
}

/** "in 3h 20m" / "in 2d 4h" / "in 12m". */
export function untilText(at: number, now: number): string {
  if (!at || at <= now) return "";
  const m = Math.ceil((at - now) / 60_000);
  if (m < 60) return `in ${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `in ${h}h ${m % 60}m`;
  return `in ${Math.floor(h / 24)}d ${h % 24}h`;
}

/** The numbers are old: the publisher sends at least every 30 minutes while Claude Code runs. */
export const stale = (u: Usage | null, now: number) => !!u && !!u.at && now - u.at > 45 * 60_000;

/** Compact text for the title-bar pill: "5h 23% · Wk 79% · Fable 72%". */
export function pillText(ls: readonly UsageLimit[]): string {
  return ls.map((l) => `${l.key === "s" ? "5h" : l.key === "w" ? "Wk" : l.label.replace(/ weekly$/, "")} ${Math.round(l.percent)}%`).join(" · ");
}
