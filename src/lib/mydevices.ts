// My devices (docs/devices.md): Itamar's own machines, how agents reach each, and tags to pick them by.
// The source of truth for agents is ~/.orgtree/devices.json (tools/devices/hub_device.py, `hub-device`). Hubchat
// can't read that file without new native code, so Settings › My devices keeps its own copy on this device
// (localStorage) and can load devices.json through a file picker; agents never read this copy.

export type How = string; // "local" | "ssh:<alias>" | "hubchat"
export interface MyDevice { name: string; how: How; tags: string[]; host?: string; dir?: string; to?: string }

const KEY = "hubchat.mydevices";

export function validHow(how: string): boolean {
  return how === "local" || how === "hubchat" || /^ssh:\S+$/.test(how);
}

/** What `how` means, in words. */
export function howText(how: How): string {
  if (how === "local") return "This PC (WSL, Windows through powershell.exe)";
  if (how === "hubchat") return "Gets files on Hubchat (installed by hand)";
  if (how.startsWith("ssh:")) return "Over ssh (" + how.slice(4) + ")";
  return how;
}

/** One lower-case word, or null. */
export function normTag(t: string): string | null {
  const s = t.trim().toLowerCase().replace(/^#/, "");
  return s && !/\s/.test(s) ? s : null;
}

export function normTags(ts: unknown): string[] {
  const out: string[] = [];
  if (Array.isArray(ts)) for (const t of ts) { const n = typeof t === "string" ? normTag(t) : null; if (n && !out.includes(n)) out.push(n); }
  return out;
}

/** devices.json text (or the stored copy): the devices that make sense; a broken entry is skipped. Throws on bad JSON. */
export function parseDevices(text: string): MyDevice[] {
  const data = JSON.parse(text) as unknown;
  const list = Array.isArray(data) ? data : (data as { devices?: unknown })?.devices;
  if (!Array.isArray(list)) throw new Error("no \"devices\" list");
  const out: MyDevice[] = [];
  for (const d of list as Record<string, unknown>[]) {
    const name = typeof d?.name === "string" ? d.name.trim() : "";
    const how = typeof d?.how === "string" ? d.how : "";
    if (!name || !validHow(how) || out.some((o) => o.name.toLowerCase() === name.toLowerCase())) continue;
    const dev: MyDevice = { name, how, tags: normTags(d.tags) };
    for (const k of ["host", "dir", "to"] as const) if (typeof d[k] === "string") dev[k] = d[k] as string;
    out.push(dev);
  }
  return out;
}

/** The same shape as devices.json, so it can be pasted back into the file. */
export function devicesJson(ds: MyDevice[]): string {
  return JSON.stringify({ version: 1, devices: ds }, null, 2) + "\n";
}

export function nameTaken(ds: MyDevice[], name: string, except?: string): boolean {
  const n = name.trim().toLowerCase();
  return ds.some((d) => d.name.toLowerCase() === n && d.name !== except);
}

export function addTag(ds: MyDevice[], name: string, tag: string): MyDevice[] {
  const t = normTag(tag);
  return t ? ds.map((d) => (d.name === name && !d.tags.includes(t) ? { ...d, tags: [...d.tags, t] } : d)) : ds;
}

export function removeTag(ds: MyDevice[], name: string, tag: string): MyDevice[] {
  return ds.map((d) => (d.name === name ? { ...d, tags: d.tags.filter((x) => x !== tag) } : d));
}

export function rename(ds: MyDevice[], from: string, to: string): MyDevice[] {
  const n = to.trim();
  return !n || nameTaken(ds, n, from) ? ds : ds.map((d) => (d.name === from ? { ...d, name: n } : d));
}

export function loadDevices(store: Pick<Storage, "getItem"> = localStorage): MyDevice[] {
  try { const s = store.getItem(KEY); return s ? parseDevices(s) : []; } catch { return []; }
}

export function saveDevices(ds: MyDevice[], store: Pick<Storage, "setItem"> = localStorage): void {
  store.setItem(KEY, devicesJson(ds));
}
