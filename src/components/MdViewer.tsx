// Markdown files sent as attachments (docs/md-viewer.md): the file card gains View, which opens the file rendered
// (a modal on desktop, a full screen on Android; Escape or Back closes it) with the message renderer and its
// sanitizer, so callouts, ==highlights==, tables, task lists and code blocks read as they do in a message. The bytes
// come from api.attachmentPreview, as a picture's do (the web version's content policy refuses blob fetches); links
// go to the system browser and nothing is loaded from the network.
import { useEffect, useRef, useState, type ReactNode, type MouseEvent, type KeyboardEvent as ReactKeyEvent } from "react";
import { createRoot } from "react-dom/client";
import { api, type Attachment, type Message } from "../api";
import { bytes } from "../lib/format";
import { Icon } from "../lib/icons";
import { fileMd } from "../lib/md";
import { decodeMd, MD_VIEW_MAX } from "../lib/mdfile";
import { copyText, errText, openLink } from "../lib/native";
import { getSnap } from "../lib/store";
import { useBackCloses } from "./HubHelp";
import { Modal, ModalHead, PlatformCtx, usePlatform, type Platform } from "./ui";
import "../styles/setup.css";
import "../styles/mdviewer.css";

/** A Markdown file's card: the usual file card (Download, Open, progress) and a View button under it. */
export function AttMd({ a, m, card }: { a: Attachment; m: Message; card: ReactNode }) {
  return (
    <div className="att-md">
      {card}
      <button className="link att-md-view" onClick={(e) => { e.stopPropagation(); openMdFile(m, a); }} aria-label={"View " + a.name}>
        <Icon name="file" />View
      </button>
    </div>
  );
}

let shut: (() => void) | null = null;

/** Open the viewer over whatever is showing, in a React root of its own (as the guide opens). */
export function openMdFile(m: Message, a: Attachment, platform: Platform = getSnap().state?.platform ?? "desktop") {
  if (shut) return;
  const box = document.createElement("div");
  box.className = "mdv-root";
  document.body.appendChild(box);
  const root = createRoot(box);
  function close() {
    if (shut !== close) return;
    shut = null;
    setTimeout(() => { root.unmount(); box.remove(); }, 0);
  }
  shut = close;
  root.render(<PlatformCtx.Provider value={platform}><MdViewer m={m} a={a} onClose={close} /></PlatformCtx.Provider>);
}

type Shown = { st: "wait" } | { st: "bad"; why: string } | { st: "ok"; text: string; html: string; truncated: boolean; bytes: number };

function MdViewer({ m, a, onClose }: { m: Message; a: Attachment; onClose: () => void }) {
  const android = usePlatform() === "android";
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [shown, setShown] = useState<Shown>({ st: "wait" });
  useEffect(() => {
    let live = true;
    api.attachmentPreview(m.id, a.local_id).then((buf) => {
      const d = decodeMd(buf);
      // the core sends at most one byte past MD_VIEW_MAX: the whole size is the attachment's
      if (live) setShown({ st: "ok", ...d, bytes: Math.max(d.bytes, a.bytes), html: fileMd(d.text) });
    }, (e) => { if (live) setShown({ st: "bad", why: errText(e) }); });
    return () => { live = false; };
  }, [m.id, a.local_id]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeRef.current(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, []);
  useBackCloses(android, onClose);

  const copy = () => { if (shown.st === "ok") void copyText(shown.text, shown.truncated ? "Copied the part shown" : "Copied"); };
  const click = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    const code = t.closest("[data-act=copy-code]");
    if (code) { const pre = code.closest(".code")?.querySelector("pre"); if (pre) void copyText(pre.innerText, "Code copied"); return; }
    const link = t.closest<HTMLElement>("a.md-a");
    if (link) { e.preventDefault(); void openLink(link.dataset.href || ""); }
  };
  const keys = (e: ReactKeyEvent) => {
    const link = (e.target as HTMLElement).closest<HTMLElement>("[data-href]");
    if (e.key === "Enter" && link) { e.preventDefault(); link.click(); }
  };
  const copyBtn = <button className="btn ghost mdv-copy" onClick={copy} disabled={shown.st !== "ok"} title="Copy the Markdown"><Icon name="copy" />Copy</button>;
  const body = (
    <div className="guide mdv" dir="auto" onClick={click} onKeyDown={keys}>
      {shown.st === "wait" ? <p className="mdv-note" role="status">Loading…</p> : null}
      {shown.st === "bad" ? <p className="mdv-note bad" role="alert">Can't show this file here: {shown.why}</p> : null}
      {shown.st === "ok" && shown.truncated
        ? <p className="mdv-note" role="note">Showing the first {bytes(MD_VIEW_MAX)} of {bytes(shown.bytes)}. Download the file to read the rest.</p> : null}
      {shown.st === "ok" ? <div className="mdv-doc" dangerouslySetInnerHTML={{ __html: shown.html }} /> : null}
    </div>
  );
  if (android) {
    return (
      <div className="screen mdv-screen" role="dialog" aria-modal="true" aria-label={a.name}>
        <div className="appbar flat">
          <button className="icon-btn" onClick={onClose} aria-label="Back"><Icon name="back" /></button>
          <div className="title ell">{a.name}</div>
          <button className="icon-btn" onClick={copy} disabled={shown.st !== "ok"} aria-label="Copy the Markdown"><Icon name="copy" /></button>
        </div>
        <div className="scr-body">{body}</div>
      </div>
    );
  }
  return (
    <Modal onClose={onClose} className="mdv-modal">
      <ModalHead title={<span className="ell">{a.name}</span>} onClose={onClose}>{copyBtn}</ModalHead>
      <div className="modal-b">{body}</div>
    </Modal>
  );
}
