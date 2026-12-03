// Fork feature (MrRaaja): agent sessions grouped by project in the chat list.
// An agent named "<project>-<task>" nests under the agent named "<project>". A top-level agent row gets a "+"
// that asks that agent, in a normal message, to start another session for its project (hub-session on its machine).
import { useState, useSyncExternalStore } from "react";
import { newId } from "../api";
import { Icon } from "../lib/icons";
import { displayName, kindOf } from "../lib/peers";
const isSession = (c: Parameters<typeof kindOf>[0]) => kindOf(c) === "chat";
import { getSnap, submitOutgoing } from "../lib/store";
import { Modal, ModalHead, usePlatform } from "./ui";

export interface TreeRow<R> { row: R; depth: 0 | 1; head: boolean; kids: number; open: boolean; /** a session under its project: just its task part */ label?: string }

// ---- collapsed projects, kept in localStorage
const KEY = "hubchat.fork.collapsed";
const subs = new Set<() => void>();
let collapsed: Set<string> = (() => { try { return new Set<string>(JSON.parse(localStorage.getItem(KEY) || "[]")); } catch { return new Set<string>(); } })();
export function toggleProject(peer: string) {
  collapsed = new Set(collapsed);
  if (collapsed.has(peer)) collapsed.delete(peer); else collapsed.add(peer);
  try { localStorage.setItem(KEY, JSON.stringify([...collapsed])); } catch { /* private mode: keep it in memory */ }
  subs.forEach((f) => f());
}
export function useCollapsed() {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => collapsed);
}

/** Orders rows so each project's sessions follow their project agent (the group sits where its newest chat is). */
export function projectTree<R extends { peer: string }>(rows: R[], closed: Set<string>): TreeRow<R>[] {
  const snap = getSnap();
  const name = (r: R) => displayName(snap.byAddr.get(r.peer), r.peer).toLowerCase();
  const agents = rows.filter((r) => isSession(snap.byAddr.get(r.peer)));
  const parentOf = new Map<string, R>();
  for (const r of agents) {
    const n = name(r);
    let best: R | undefined;
    for (const p of agents) {
      const pn = name(p);
      if (p !== r && n.startsWith(pn + "-") && (!best || pn.length > name(best).length)) best = p;
    }
    if (best) parentOf.set(r.peer, best);
  }
  // one level only: a session's own sessions show under the same project agent
  const top = (r: R): R => { let p = r; const seen = new Set<string>(); while (parentOf.has(p.peer) && !seen.has(p.peer)) { seen.add(p.peer); p = parentOf.get(p.peer)!; } return p; };
  const kids = new Map<string, R[]>();
  for (const r of rows) if (parentOf.has(r.peer)) { const t = top(r).peer; kids.set(t, [...(kids.get(t) || []), r]); }
  const out: TreeRow<R>[] = [];
  const placed = new Set<string>();
  for (const r of rows) {
    const head = parentOf.has(r.peer) ? top(r) : r;
    if (placed.has(head.peer)) continue;
    placed.add(head.peer);
    const ks = kids.get(head.peer) || [];
    const open = !closed.has(head.peer);
    out.push({ row: head, depth: 0, head: isSession(snap.byAddr.get(head.peer)), kids: ks.length, open });
    const full = (r: R) => displayName(snap.byAddr.get(r.peer), r.peer);
    if (open) for (const k of ks) out.push({ row: k, depth: 1, head: false, kids: 0, open: true, label: full(k).slice(full(head).length + 1) || undefined });
  }
  return out;
}

const MODELS = ["opus", "sonnet", "haiku"] as const;
/** Fable: kept apart (red, locked) for special cases; never the default, and Enter doesn't start with it. */
const SPECIAL = "fable";

/** The request the project agent gets; it runs hub-session, which names the new agent "<project>-<task>". */
function request(project: string, task: string, model: string, what: string) {
  const q = (s: string) => "'" + s.replace(/'/g, "'\\''") + "'";
  return `Please start another session for this project. Run:\n~/.local/bin/hub-session ${q(project)} ${q(task)} ${model}${what ? " " + q(what) : ""}\n`
    + `Then reply with one line saying whether it started. Do not do the task yourself.`;
}

export function NewSessionDialog({ peer, onClose }: { peer: string; onClose: () => void }) {
  const platform = usePlatform();
  const project = displayName(getSnap().byAddr.get(peer), peer);
  const [task, setTask] = useState("");
  const [what, setWhat] = useState("");
  const [model, setModel] = useState<string>("opus");
  const clean = task.trim().replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  const start = () => {
    if (!clean) return;
    submitOutgoing({ id: newId(), peer, body: request(project, clean, model, what.trim()) });
    onClose();
  };
  const body = (
    <div className="nsess">
      <label>Session name<input autoFocus value={task} onChange={(e) => setTask(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && model !== SPECIAL) start(); }} placeholder="e.g. homography" autoComplete="off" autoCapitalize="off" spellCheck={false} /></label>
      {clean ? <div className="nsess-hint">Shows as <b>{project}-{clean}</b></div> : null}
      <label>Task (optional)<textarea value={what} onChange={(e) => setWhat(e.target.value)} rows={3} placeholder="What this session should work on" dir="auto" /></label>
      <div className="nsess-models">{MODELS.map((m) => <button key={m} type="button" className={"fchip" + (model === m ? " on" : "")} onClick={() => setModel(m)}>{m}</button>)}
        <button type="button" className={"fchip nsess-special" + (model === SPECIAL ? " on" : "")} onClick={() => setModel(model === SPECIAL ? "opus" : SPECIAL)} title="Fable: for special cases only"><Icon name="lock" />fable</button></div>
      {model === SPECIAL ? <div className="nsess-warn"><Icon name="lock" />Fable is for special cases. This session will run on Fable.</div> : null}
      <div className="nsess-f"><button className="btn ghost" onClick={onClose}>Cancel</button><button className={"btn primary" + (model === SPECIAL ? " nsess-special-go" : "")} disabled={!clean} onClick={start}>{model === SPECIAL ? <Icon name="lock" /> : <Icon name="add" />}{model === SPECIAL ? "Start with Fable" : "Start session"}</button></div>
    </div>
  );
  if (platform === "android") {
    return (
      <>
        <div className="sheet-scrim" onClick={onClose} />
        <div className="sheet" role="dialog" aria-modal="true"><div className="grip" /><h4>New session · {project}</h4>{body}</div>
      </>
    );
  }
  return (
    <Modal onClose={onClose}>
      <ModalHead title={"New session · " + project} onClose={onClose} />
      <div className="modal-b">{body}</div>
    </Modal>
  );
}
