// Fork: change an agent session's profile picture from Hubchat (user 2026-12-04).
// Only an identity can set its own picture on the hub, so Hubchat asks the agent to do it: an uploaded picture is
// cropped here and sent to the agent as an attachment with the exact command; "Draw a new one" asks the agent to
// draw a pixel-art avatar with ~/.local/lib/pixelart.py. Both are ordinary messages, so no hub or protocol change.
import { useEffect, useRef, useState } from "react";
import { api, newId, type PictureCrop } from "../api";
import { type Contact } from "../api";
import { errText } from "../lib/native";
import { submitOutgoing } from "../lib/store";
import { toast } from "../lib/toast";
import { splitAddr } from "../lib/peers";
import { SquareCrop } from "./SquareCrop";
import { avatarDataUrl, rasterize, styleCard, type StyleCard } from "../lib/stylecard";

const MAX_SIDE = 512;
const quote = (s: string) => "'" + s.replace(/'/g, "") + "'";

/** The agent's name on the hub (what hub-picture takes): its org name, else the first part of its address. */
export function agentHubName(peer: string, c?: Contact | null): string {
  return (c?.org_name || splitAddr(peer)[0].split(".")[0] || peer).trim();
}

export function uploadMessage(name: string): string {
  return "Please set the attached image as your profile picture. Download it with hub_fetch into ~/.orgtree/avatars/incoming/, "
    + "then run:\n~/.local/bin/hub-picture " + quote(name) + " <the saved file>\n"
    + "Reply in one line whether it worked. Do not change anything else.";
}

export function drawMessage(name: string, idea: string): string {
  const what = idea.trim() ? "Idea: " + idea.trim().replace(/\s+/g, " ") + "\n" : "Make it fit you and your project.\n";
  return "Please draw yourself a new profile picture as pixel art.\n" + what
    + "How: read the top of ~/.local/lib/pixelart.py, write a short Python script with it that draws a 48x48 avatar "
    + "(a big readable face or symbol, 4-8 colors, an outline), save it to ~/.orgtree/avatars/" + name + ".png, look at the PNG "
    + "and fix it if it does not read well, then run:\n~/.local/bin/hub-picture " + quote(name) + " ~/.orgtree/avatars/" + name + ".png\n"
    + "Reply in one line whether it worked. Do not change anything else.";
}

/** "Generate" (docs/thread-pictures.md): the upload message, with the style card the picture was drawn from, so the
 *  agent can keep it and redraw or change it later with tools/avatars. */
export function generatedMessage(name: string, card: StyleCard): string {
  return uploadMessage(name) + "\nIt was drawn from this style card (" + card.personality + "); you may keep it as ~/.orgtree/avatars/"
    + name + ".card.json and redraw it later with tools/avatars/avatar.ts --card:\n" + JSON.stringify(card);
}

/** A card's picture as PNG bytes, `size` px, painted by the shared renderer. */
async function cardPng(card: StyleCard, size = 256): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d")!;
  const img = g.createImageData(size, size);
  img.data.set(rasterize(card, size));
  g.putImageData(img, 0, 0);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
  if (!blob) throw new Error("Couldn't make the picture");
  return new Uint8Array(await blob.arrayBuffer());
}

type Picked = { src: string; width: number; height: number; revoke?: string };

/** A square PNG (at most 512 px) from the crop of the preview, drawn on a canvas. */
async function cropToPng(p: Picked, crop: PictureCrop): Promise<Uint8Array> {
  const img = new Image();
  img.src = p.src;
  await img.decode();
  const side = Math.min(p.width, p.height) * crop.size;
  const out = Math.max(1, Math.min(MAX_SIDE, Math.round(side)));
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = out;
  const g = canvas.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, (p.width - side) * crop.x, (p.height - side) * crop.y, side, side, 0, 0, out, out);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
  if (!blob) throw new Error("Couldn't make the picture");
  return new Uint8Array(await blob.arrayBuffer());
}

/** The "Profile picture" section of an agent's contact info. */
export function AgentPicture({ peer, c, android }: { peer: string; c?: Contact | null; android?: boolean }) {
  const name = agentHubName(peer, c);
  const [mode, setMode] = useState<"" | "upload" | "draw" | "gen">("");
  const [gen, setGen] = useState(0); // 0: the picture it shows now without one
  const [picked, setPicked] = useState<Picked | null>(null);
  const [crop, setCrop] = useState<PictureCrop>({ x: .5, y: .5, size: 1 });
  const [idea, setIdea] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const reset = () => { if (picked?.revoke) URL.revokeObjectURL(picked.revoke); setMode(""); setGen(0); setPicked(null); setIdea(""); setError(""); setBusy(false); };
  useEffect(() => reset, [peer]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async (file: File | undefined) => {
    setError(""); setPicked(null);
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setError("Choose an image up to 5 MiB."); return; }
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      try { // the app's own decoder: oriented, any of PNG/JPEG/WebP
        let binary = "";
        for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
        const pv = await api.picturePreview(btoa(binary));
        setPicked({ src: "data:image/png;base64," + pv.data, width: pv.width, height: pv.height });
      } catch { // fallback: the webview decodes it
        const url = URL.createObjectURL(file);
        const img = new Image(); img.src = url; await img.decode();
        setPicked({ src: url, width: img.naturalWidth, height: img.naturalHeight, revoke: url });
      }
      setCrop({ x: .5, y: .5, size: 1 });
    } catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  };

  const sendUpload = async () => {
    if (!picked) return;
    setBusy(true); setError("");
    try {
      const png = await cropToPng(picked, crop);
      const file = "avatar-" + name.replace(/[^A-Za-z0-9_-]/g, "") + ".png";
      const source = await api.savePasted(file, png);
      const info = await api.fileInfo(source);
      submitOutgoing({ id: newId(), peer, body: uploadMessage(name), attachments: [{ name: info.name, bytes: info.bytes, source }] });
      toast("Sent to " + name + ". The picture changes once it runs the command.");
      reset();
    } catch (e) { setError(errText(e)); setBusy(false); }
  };
  const card = styleCard(peer, gen);
  const sendGenerated = async () => {
    setBusy(true); setError("");
    try {
      const source = await api.savePasted("avatar-" + name.replace(/[^A-Za-z0-9_-]/g, "") + ".png", await cardPng(card));
      const info = await api.fileInfo(source);
      submitOutgoing({ id: newId(), peer, body: generatedMessage(name, card), attachments: [{ name: info.name, bytes: info.bytes, source }] });
      toast("Sent to " + name + ". The picture changes once it runs the command.");
      reset();
    } catch (e) { setError(errText(e)); setBusy(false); }
  };
  const sendDraw = () => {
    submitOutgoing({ id: newId(), peer, body: drawMessage(name, idea), attachments: [] });
    toast("Asked " + name + " to draw a new picture.");
    reset();
  };

  const side = picked ? Math.min(picked.width, picked.height) * crop.size : 1;
  const body = (
    <div className="apic">
      {!mode ? (
        <div className="apic-row">
          <button className="btn" disabled={busy} onClick={() => { setMode("upload"); fileInput.current?.click(); }}>Upload my own</button>
          <button className="btn" disabled={busy} onClick={() => setMode("draw")}>Draw a new one</button>
          <button className="btn" disabled={busy} onClick={() => setMode("gen")} title="Make one here from a style card: no model, nothing leaves this device until you send it">Generate</button>
        </div>
      ) : null}
      <input ref={fileInput} type="file" hidden aria-label="Choose a picture for the agent" accept="image/png,image/jpeg,image/webp"
        onChange={(e) => { void choose(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }} />
      {mode === "upload" ? (
        <>
          {picked ? (
            <>
              <SquareCrop key={picked.src} src={picked.src} width={picked.width} height={picked.height} value={crop} onChange={setCrop} disabled={busy} />
              <div className="apic-preview" aria-label="Square crop preview">
                <img alt="" src={picked.src} style={{ position: "absolute", maxWidth: "none", width: picked.width / side * 96, height: picked.height / side * 96, left: -(picked.width - side) * crop.x / side * 96, top: -(picked.height - side) * crop.y / side * 96 }} />
              </div>
              <div className="apic-row">
                <button className="btn primary" disabled={busy} onClick={() => void sendUpload()}>Send to {name}</button>
                <button className="btn" disabled={busy} onClick={() => fileInput.current?.click()}>Another image</button>
                <button className="btn ghost" disabled={busy} onClick={reset}>Cancel</button>
              </div>
            </>
          ) : (
            <div className="apic-row">
              <button className="btn" disabled={busy} onClick={() => fileInput.current?.click()}>Choose an image…</button>
              <button className="btn ghost" disabled={busy} onClick={reset}>Cancel</button>
            </div>
          )}
        </>
      ) : null}
      {mode === "gen" ? (
        <>
          <div className="apic-preview" aria-label="Generated picture"><img alt="" src={avatarDataUrl(card)} style={{ width: 96, height: 96 }} /></div>
          <div className="help">{card.personality} ({card.theme}, {card.shape}, {card.mood})</div>
          <div className="apic-row">
            <button className="btn primary" disabled={busy} onClick={() => void sendGenerated()}>Send to {name}</button>
            <button className="btn" disabled={busy} onClick={() => setGen(gen + 1)}>Another</button>
            <button className="btn ghost" disabled={busy} onClick={reset}>Cancel</button>
          </div>
        </>
      ) : null}
      {mode === "draw" ? (
        <>
          <textarea className="apic-idea" rows={2} value={idea} onChange={(e) => setIdea(e.currentTarget.value)} maxLength={300}
            placeholder="Describe it (optional), e.g. a robot owl with goggles" aria-label="What to draw" />
          <div className="apic-row">
            <button className="btn primary" onClick={sendDraw}>Ask {name} to draw it</button>
            <button className="btn ghost" onClick={reset}>Cancel</button>
          </div>
        </>
      ) : null}
      <div className="help">{name} sets it itself on the hub; it shows here a few seconds after it runs the command.</div>
      {busy ? <p role="status" className="dim">Processing picture…</p> : null}
      {error ? <p role="alert" className="apic-err">{error}</p> : null}
    </div>
  );
  return android
    ? <><div className="sec-h">Profile picture</div><div className="li"><div className="t">{body}</div></div></>
    : <div className="info-sec"><h4 aria-level={2}>Profile picture</h4>{body}</div>;
}
