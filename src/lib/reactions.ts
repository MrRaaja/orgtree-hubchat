// Reactions (docs/reactions.md). A reaction is an ordinary one-line message (`👍 to: <first line>`) that the core
// recognises and places (`Message.react`, its `on` the message it is on). Here: which messages the timeline shows,
// and the badges under the messages reacted to. A reaction the core could not place stays an ordinary message.
import type { Message } from "../api";

/** The picker's emoji, in order. */
export const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "👀", "✅"] as const;

/** One emoji under a message: how many reacted with it, and whether one of them is us. */
export interface Badge {
  emoji: string;
  count: number;
  mine: boolean;
}

/** The badges of one message, and our own reactions on it (the messages to take back on a second tap). */
export interface Reactions {
  badges: Badge[];
  /** Every reaction of ours on the message, newest last. */
  own: Message[];
  /** The emoji our latest reaction is. */
  mineNow: string | null;
}

/** A reaction the core placed on a message: not a row of its own. */
export const isReaction = (m: Message): boolean => !!m.react?.on;

export interface Gathered {
  /** The timeline's messages: every message but the placed reactions (the SAME array when there are none). */
  shown: Message[];
  /** By the id of the message reacted to. */
  on: Map<string, Reactions>;
}

const NO_REACTIONS: Map<string, Reactions> = new Map();

/** Split a chat's loaded messages (oldest first) into the rows and the reactions on them. Per message, each
 *  side's (ours, theirs) latest reaction wins. */
export function gather(msgs: Message[]): Gathered {
  if (!msgs.some(isReaction)) return { shown: msgs, on: NO_REACTIONS };
  const shown: Message[] = [];
  // per target: each side's latest, and our own reactions
  const latest = new Map<string, { mine?: Message; theirs?: Message; own: Message[] }>();
  for (const m of msgs) {
    if (!isReaction(m)) { shown.push(m); continue; }
    const id = m.react!.on!;
    const e = latest.get(id) ?? { own: [] };
    if (m.outgoing) { e.mine = m; e.own.push(m); } else e.theirs = m;
    latest.set(id, e);
  }
  const on = new Map<string, Reactions>();
  for (const [id, e] of latest) {
    const badges: Badge[] = [];
    for (const r of [e.theirs, e.mine]) {
      if (!r) continue;
      const emoji = r.react!.emoji;
      const b = badges.find((x) => x.emoji === emoji);
      if (b) { b.count++; b.mine ||= r.outgoing; } else badges.push({ emoji, count: 1, mine: r.outgoing });
    }
    on.set(id, { badges, own: e.own, mineNow: e.mine?.react?.emoji ?? null });
  }
  return { shown, on };
}

/** What a tap on `emoji` for a message does: take our reaction back when it is that emoji already (on this
 *  device and our hubs only: the other side keeps what it got), else react with it (a newer one wins). */
export function tapPlan(r: Reactions | undefined, emoji: string): { remove: string[] } | { send: string } {
  if (r && r.mineNow === emoji) return { remove: r.own.map((m) => m.id) };
  return { send: emoji };
}

/** The chat list's line for a reaction: "Reacted 👍 to “…”". */
export function reactionPreview(m: Message): string | null {
  const r = m.react;
  if (!r) return null;
  return "Reacted " + r.emoji + (r.to ? " to “" + r.to + "”" : "");
}
