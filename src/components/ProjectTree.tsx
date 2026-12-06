// Fork feature (MrRaaja): agent sessions grouped by project in the chat list.
// An agent named "<project>-<task>" nests under the agent named "<project>". A top-level agent row gets a "+"
// that asks that agent, in a normal message, to start another session for its project (hub-session on its machine).
import { useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { newId } from "../api";
import { Icon } from "../lib/icons";
import { displayName, kindBase, kindOf } from "../lib/peers";
import { mainOf, merged, type Agent, type Choices } from "../lib/groups";
const isSession = (c: Parameters<typeof kindOf>[0]) => kindBase(c) === "agent";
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

// ---- what the user dragged, kept in localStorage (this device only)
const CKEY = "hubchat.fork.groups";
const csubs = new Set<() => void>();
let choices: Choices = (() => { try { return JSON.parse(localStorage.getItem(CKEY) || "{}") as Choices; } catch { return {}; } })();
function setChoices(next: Choices) {
  choices = next;
  try { localStorage.setItem(CKEY, JSON.stringify(next)); } catch { /* private mode: keep it in memory */ }
  csubs.forEach((f) => f());
}
export function useChoices() {
  return useSyncExternalStore((f) => { csubs.add(f); return () => csubs.delete(f); }, () => choices);
}
function agentsNow(peers: string[]): Agent[] {
  const snap = getSnap();
  return peers.filter((p) => isSession(snap.byAddr.get(p))).map((peer) => ({ peer, name: displayName(snap.byAddr.get(peer), peer), blurb: snap.byAddr.get(peer)?.blurb || "" }));
}

/** The chat menu's grouping entries for an agent session. */
export function groupEntries(peer: string) {
  if (!isSession(getSnap().byAddr.get(peer))) return [];
  const forget = () => { const next = { ...choices }; delete next[peer]; setChoices(next); };
  return [
    { label: "Move out of group", icon: "close" as const, run: () => setChoices({ ...choices, [peer]: "-" }) },
    ...(choices[peer] ? [{ label: "Group automatically", icon: "history" as const, run: forget }] : []),
  ];
}

/** Drag an agent's row onto another to put both under one main agent. Pointer events, not HTML drag and
 *  drop: Tauri takes native drops for files, so the page never gets them on Windows. */
export function useRowDrag(peers: string[], on: boolean) {
  const [drag, setDrag] = useState<{ from: string; over: string | null } | null>(null);
  const dragged = useRef(false);
  const start = (from: string) => (e: ReactPointerEvent) => {
    dragged.current = false;
    if (!on || e.button !== 0 || !isSession(getSnap().byAddr.get(from)) || (e.target as Element).closest("button")) return;
    const x = e.clientX, y = e.clientY;
    let over: string | null = null;
    const move = (m: PointerEvent) => {
      if (!dragged.current && Math.hypot(m.clientX - x, m.clientY - y) < 6) return;
      dragged.current = true;
      m.preventDefault();
      const hit = document.elementFromPoint(m.clientX, m.clientY)?.closest("[data-peer]")?.getAttribute("data-peer") ?? null;
      over = hit && hit !== from && isSession(getSnap().byAddr.get(hit)) ? hit : null;
      setDrag({ from, over });
    };
    const end = (u: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      setDrag(null);
      if (u.type === "pointerup" && dragged.current && over) setChoices(merged(agentsNow(peers), choices, from, over));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  /** true once for the click that ends a drag: it must not open the chat */
  const wasDrag = () => { const d = dragged.current; dragged.current = false; return d; };
  return { drag, start, wasDrag };
}

/** Orders rows so each project's sessions follow their project agent (the group sits where its newest chat is). */
export function projectTree<R extends { peer: string }>(rows: R[], closed: Set<string>, chosen: Choices = choices): TreeRow<R>[] {
  const snap = getSnap();
  const mains = mainOf(agentsNow(rows.map((r) => r.peer)), chosen);
  const byPeer = new Map(rows.map((r) => [r.peer, r]));
  const parentOf = mains;
  const top = (r: R): R => byPeer.get(mains.get(r.peer) ?? r.peer) ?? r;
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
    if (open) for (const k of ks) out.push({ row: k, depth: 1, head: false, kids: 0, open: true, label: full(k).toLowerCase().startsWith(full(head).toLowerCase() + "-") ? full(k).slice(full(head).length + 1) || undefined : undefined });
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
