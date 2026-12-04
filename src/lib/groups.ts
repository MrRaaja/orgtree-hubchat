// Fork feature (MrRaaja): which agent session sits under which main agent. docs/session-groups.md
// Highest first: what the user dragged on this device, what the agent says about itself (a tag in its
// about line, set by tools/session-group/hub_group.py), then the "<project>-<task>" name.
export interface Agent { peer: string; name: string; blurb: string }
/** peer -> its main agent's address, or "-" for "on its own". */
export type Choices = Readonly<Record<string, string>>;

const TAG = /\[hcg1 under:([A-Za-z0-9._-]+)\]/;
export const declared = (blurb: string | null | undefined): string | null => TAG.exec(blurb || "")?.[1] ?? null;

/** Each grouped agent -> the top agent it shows under (one level only). */
export function mainOf(agents: readonly Agent[], chosen: Choices): Map<string, string> {
  const have = new Set(agents.map((a) => a.peer));
  const parent = new Map<string, string>();
  for (const a of agents) {
    // a choice naming an agent that is not listed now falls through to the next rule
    const said = [chosen[a.peer], declared(a.blurb)].find((p) => p === "-" || (!!p && p !== a.peer && have.has(p)));
    if (said === "-") continue;
    if (said) { parent.set(a.peer, said); continue; }
    const n = a.name.toLowerCase();
    let best: Agent | undefined;
    for (const p of agents) if (p !== a && n.startsWith(p.name.toLowerCase() + "-") && (!best || p.name.length > best.name.length)) best = p;
    if (best) parent.set(a.peer, best.peer);
  }
  const out = new Map<string, string>();
  for (const a of agents) {
    let p = a.peer;
    const seen = new Set<string>();
    while (parent.has(p) && !seen.has(p)) { seen.add(p); p = parent.get(p)!; }
    // a loop (two agents each naming the other) groups nobody in it, so no row can disappear
    if (p !== a.peer && !parent.has(p)) out.set(a.peer, p);
  }
  return out;
}

/** The choices after dragging `from` onto `onto`: `from` (and its sessions) join `onto`'s main agent. */
export function merged(agents: readonly Agent[], chosen: Choices, from: string, onto: string): Choices {
  const mains = mainOf(agents, chosen);
  let target = mains.get(onto) ?? onto;
  if (from === onto) return chosen;
  const next: Record<string, string> = { ...chosen };
  // dragged a main agent onto one of its own sessions: that session becomes the main one
  if (target === from) { target = onto; next[onto] = "-"; }
  next[from] = target;
  for (const [peer, main] of mains) if (main === from && peer !== target) next[peer] = target;
  return next;
}
