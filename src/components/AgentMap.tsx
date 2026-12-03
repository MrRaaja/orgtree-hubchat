// Fork feature (MrRaaja): the Agent map of an agent session (its Claude subagents), like VS Code's.
// The data comes from the hub (GET /api/x/agent-map), written there by a collector on the agent's machine.
import { useEffect, useState } from "react";
import { api, type AgentMapData } from "../api";
import { Icon } from "../lib/icons";
import { errText } from "../lib/native";
import { Modal, ModalHead, usePlatform } from "./ui";

const tok = (n: number | null | undefined) => (!n ? "" : n >= 1000 ? (n / 1000).toFixed(1) + "k tokens" : n + " tokens");
const dur = (s: number | null | undefined) => {
  if (s == null || s < 0) return "";
  const m = Math.floor(s / 60);
  return m ? `${m}m ${s % 60}s` : `${s}s`;
};
const model = (m: string | null | undefined) => (m || "").replace(/^claude-/, "").replace(/-(\d+)-(\d+)$/, " $1.$2").replace(/^./, (c) => c.toUpperCase());
const clock = (t: number | null | undefined) => (t ? new Date(t * 1000).toLocaleString([], { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" }) : "");

function useAgentMap(peer: string) {
  const [map, setMap] = useState<AgentMapData | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => api.agentMap(peer).then((m) => { if (live) { setMap(m); setErr(null); } }, (e) => { if (live) setErr(errText(e)); });
    load();
    const t = setInterval(load, 4000);
    return () => { live = false; clearInterval(t); };
  }, [peer]);
  return { map, err };
}

function MapBody({ peer }: { peer: string }) {
  const { map, err } = useAgentMap(peer);
  const [open, setOpen] = useState<string | null>(null);
  if (map === undefined && !err) return <div className="amap-note">Loading…</div>;
  if (!map) return <div className="amap-note">{err ? "Couldn't load the agent map: " + err : "No agent map for this session. It shows for Claude sessions on a hub that runs the agent-map collector."}</div>;
  const s = map.session;
  const running = map.agents.filter((a) => a.status === "running").length;
  return (
    <>
      <div className="amap-sub">{map.agents.length} {map.agents.length === 1 ? "agent" : "agents"}{running ? ` · ${running} running` : ""} · click an agent for details</div>
      <div className="amap">
        <div className="amap-root">
          <div className={"amap-card" + (s.active ? " on" : "")}>
            <div className="amap-t"><i className={"amap-dot" + (s.active ? " run" : "")} />{s.name}</div>
            <div className="amap-m">{[model(s.model), tok(s.context_tokens) + (s.context_tokens ? " in context" : "")].filter(Boolean).join(" · ")}</div>
          </div>
        </div>
        <div className="amap-kids">
          {map.agents.length ? [...map.agents].reverse().map((a) => (
            <div key={a.id} className="amap-kid">
              <button type="button" className={"amap-card" + (open === a.id ? " sel" : "")} onClick={() => setOpen(open === a.id ? null : a.id)}>
                <div className="amap-t"><i className={"amap-dot" + (a.status === "running" ? " run" : a.status === "stopped" ? " stop" : "")} />{a.description}</div>
                <div className="amap-m">{[dur(a.seconds), tok(a.tokens)].filter(Boolean).join(" · ")}</div>
                {open === a.id ? (
                  <div className="amap-d">
                    <div><b>Status</b> {a.status}{a.background ? " (background)" : ""}</div>
                    {a.type ? <div><b>Type</b> {a.type}</div> : null}
                    {a.model ? <div><b>Model</b> {model(a.model)}</div> : null}
                    {a.started ? <div><b>Started</b> {clock(a.started)}{a.ended ? " · ended " + clock(a.ended) : ""}</div> : null}
                    {a.output_tokens ? <div><b>Output</b> {tok(a.output_tokens)}</div> : null}
                    {a.task ? <div className="amap-task" dir="auto">{a.task}</div> : null}
                  </div>
                ) : null}
              </button>
            </div>
          )) : <div className="amap-note">No subagents yet.</div>}
        </div>
      </div>
    </>
  );
}

/** The header button of an agent session's chat, and its window. */
export function AgentMapButton({ peer }: { peer: string }) {
  const platform = usePlatform();
  const [on, setOn] = useState(false);
  const close = () => setOn(false);
  return (
    <>
      <button className="icon-btn" onClick={() => setOn(true)} title="Agent map" aria-label="Agent map"><Icon name="bot" /></button>
      {!on ? null : platform === "android" ? (
        <>
          <div className="sheet-scrim" onClick={close} />
          <div className="sheet amap-sheet" role="dialog" aria-modal="true"><div className="grip" /><h4>Agent map</h4><div className="amap-pad"><MapBody peer={peer} /></div></div>
        </>
      ) : (
        <Modal onClose={close} className="amap-modal">
          <ModalHead title="Agent map" onClose={close} />
          <div className="modal-b"><MapBody peer={peer} /></div>
        </Modal>
      )}
    </>
  );
}
