// Settings › My devices (docs/devices.md): a simple list kept on this device. Agents use ~/.orgtree/devices.json
// (`hub-device`); this copy can load that file and copy itself back out as the same JSON.
import { useRef, useState } from "react";
import { Icon } from "../lib/icons";
import { copyText } from "../lib/native";
import { toast } from "../lib/toast";
import { addTag, devicesJson, howText, loadDevices, nameTaken, parseDevices, removeTag, rename, saveDevices, validHow, type MyDevice } from "../lib/mydevices";

export function MyDevices() {
  const [ds, setDs] = useState<MyDevice[]>(() => loadDevices());
  const [name, setName] = useState("");
  const [how, setHow] = useState("local");
  const file = useRef<HTMLInputElement>(null);
  const put = (next: MyDevice[]) => { setDs(next); saveDevices(next); };
  const canAdd = name.trim() !== "" && validHow(how) && !nameTaken(ds, name);
  const load = async (f: File | undefined) => {
    if (!f) return;
    try { const next = parseDevices(await f.text()); put(next); toast(`Loaded ${next.length} devices`); }
    catch (e) { toast("Not a devices.json: " + (e as Error).message); }
  };
  return (
    <div className="set-sec mydevices" style={{ marginTop: 6 }}>
      <p className="help">The devices you install things on, with tags to pick them by. Kept on this device; agents use
        ~/.orgtree/devices.json (hub-device), which you can load here.</p>
      {ds.map((d) => <DeviceRow key={d.name} d={d} ds={ds} put={put} />)}
      {ds.length === 0 ? <p className="help">No devices yet.</p> : null}
      <div className="set-row" style={{ gap: 8, flexWrap: "wrap" }}>
        <label className="input" style={{ flex: 1, minWidth: 140 }}><input aria-label="New device name" placeholder="Name (e.g. Laptop)" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
        <label className="input" style={{ width: 150 }}><input aria-label="How to reach it" placeholder="local, ssh:alias, hubchat" value={how} onChange={(e) => setHow(e.target.value.trim())} /></label>
        <button className="btn" disabled={!canAdd} onClick={() => { put([...ds, { name: name.trim(), how, tags: [] }]); setName(""); }}><Icon name="add" />Add</button>
      </div>
      <div className="set-row" style={{ gap: 8 }}>
        <button className="btn" onClick={() => file.current?.click()}><Icon name="upload" />Load devices.json</button>
        <button className="btn" disabled={!ds.length} onClick={() => void copyText(devicesJson(ds), "Copied as devices.json")}><Icon name="copy" />Copy as JSON</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
    </div>
  );
}

function DeviceRow({ d, ds, put }: { d: MyDevice; ds: MyDevice[]; put: (n: MyDevice[]) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [tag, setTag] = useState("");
  const done = () => { if (editing !== null) put(rename(ds, d.name, editing)); setEditing(null); };
  return (
    <div className="set-card" style={{ marginBottom: 8, padding: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Icon name={d.how === "hubchat" ? "phone" : "computer"} />
        {editing === null
          ? <strong style={{ flex: 1 }}>{d.name}</strong>
          : <label className="input" style={{ flex: 1 }}><input autoFocus aria-label="Device name" value={editing} maxLength={40} onChange={(e) => setEditing(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") done(); if (e.key === "Escape") setEditing(null); }} /></label>}
        <button className="icon-btn" title="Rename" aria-label={"Rename " + d.name} onClick={() => setEditing(d.name)}><Icon name="edit" /></button>
        <button className="icon-btn" title="Remove" aria-label={"Remove " + d.name} onClick={() => put(ds.filter((x) => x !== d))}><Icon name="delete" /></button>
      </div>
      <div className="help" title="Set in devices.json; read only here">{howText(d.how)} · <code>{d.how}</code>{d.host ? " · " + d.host : ""}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginTop: 6 }}>
        {d.tags.map((t) => (
          <span key={t} className="chip" style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>#{t}
            <button className="icon-btn" style={{ width: 20, height: 20 }} aria-label={`Remove tag ${t}`} onClick={() => put(removeTag(ds, d.name, t))}><Icon name="close" style={{ width: 14, height: 14 }} /></button>
          </span>
        ))}
        <label className="input" style={{ width: 120 }}><input aria-label={"Add a tag to " + d.name} placeholder="+ tag" value={tag} onChange={(e) => setTag(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && tag.trim()) { put(addTag(ds, d.name, tag)); setTag(""); } }} /></label>
      </div>
    </div>
  );
}
