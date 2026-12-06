// Fork feature: what an agent session is doing now (docs/status.md). tools/status/hub_status.py puts a one-line
// status in the session's hub about line, "<status> [hcs1 t:<epoch s> s:<busy|wait|idle>]"; the roster brings it
// here. Only agents show it, and only a line with the tag is a status: the default "independent agent session", a
// person's about line and the claude-usage meter ([hcu1 ...], lib/usage.ts) never are. Pure: tools/agentstatus.test.ts.

export type StatusState = "busy" | "wait" | "idle";
export interface AgentStatus { text: string; /** when it was set, ms */ at: number; state: StatusState }
/** How a status is drawn: `working` has the dot, `stale` is greyed. */
export type StatusLook = "working" | "quiet" | "stale";

/** A status this recent, while the agent is busy, has the working dot. */
export const WORKING_MS = 2 * 60_000;
/** A status older than this is greyed: the session may be gone (hub-status refreshes an unchanged one every 5 min). */
export const STALE_MS = 15 * 60_000;

const TAG = /\[hcs1 t:(\d{1,12})(?: s:(busy|wait|idle))?\]/;
const ANY_TAG = /\[hc[a-z]\d [^\]]*\]/g;

/** An about line -> the status in it, or null when it has none. */
export function parseStatus(about: string | null | undefined): AgentStatus | null {
  const m = TAG.exec(about || "");
  if (!m) return null;
  const text = (about || "").replace(ANY_TAG, " ").replace(/\s+/g, " ").trim();
  if (!text) return null;
  return { text, at: Number(m[1]) * 1000, state: (m[2] as StatusState | undefined) ?? "busy" };
}

/** A contact's status: agents only (an org or an agent session), never a person. Kinds as in
 *  src/lib/kinds.ts: Mail hub 2.8 `agent`, `agent/<X>`, `agent/org`, and the legacy `chat` and `org` (with subtypes). */
const AGENT_KIND = /^(agent|chat|org)(\/|$)/i;
export function statusOf(c: { kind?: string; blurb?: string } | undefined | null): AgentStatus | null {
  if (!c || !AGENT_KIND.test((c.kind || "").trim())) return null;
  return parseStatus(c.blurb);
}

export function statusLook(s: AgentStatus, now: number): StatusLook {
  const age = now - s.at;
  if (age > STALE_MS) return "stale";
  return s.state === "busy" && age < WORKING_MS ? "working" : "quiet";
}

/** The hover text: the status and how long ago it was set. */
export function statusTitle(s: AgentStatus, now: number): string {
  const min = Math.max(0, Math.round((now - s.at) / 60_000));
  const ago = min < 1 ? "just now" : min < 60 ? min + " min ago" : Math.round(min / 60) + " h ago";
  return "Now: " + s.text + " (" + ago + ")";
}
