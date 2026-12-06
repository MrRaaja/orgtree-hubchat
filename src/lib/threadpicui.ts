// Thread pictures, the part that keeps state (lib/threadpics.ts decides; docs/thread-pictures.md).
import { useSyncExternalStore } from "react";
import { type StyleCard } from "./stylecard";
import { MAX_PNG_URL, THREAD_PICS_KEY, cardOf, generated, picKey, picSrc, readPics, type ThreadPic, type ThreadPics } from "./threadpics";
import { getSnap, subscribeSnap } from "./store";
import { type MenuEntry } from "./ctxmenu";
import { toast } from "./toast";


function saved(): string | null {
  try { return typeof localStorage === "undefined" ? null : localStorage.getItem(THREAD_PICS_KEY); } catch { return null; }
}
let pics: ThreadPics = readPics(saved());
const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const me = () => getSnap().state?.me?.address ?? "";

function put(key: string, pic: ThreadPic | null): void {
  const k = picKey(me(), key);
  const next = { ...pics };
  if (pic) next[k] = pic; else delete next[k];
  pics = next;
  try { localStorage.setItem(THREAD_PICS_KEY, JSON.stringify(pics)); } catch { /* kept for this run only */ }
  subs.forEach((f) => f());
}

/** The picture a thread shows now (re-renders when it changes). */
export function useThreadPic(key: string): { src: string; card: StyleCard; custom: boolean } {
  const all = useSyncExternalStore(subscribe, () => pics);
  const owner = useSyncExternalStore(subscribeSnap, me);
  const pic = all[picKey(owner, key)];
  return { src: picSrc(key, pic), card: cardOf(key, pic), custom: !!pic };
}
export function generateThreadPic(key: string): void { put(key, generated(pics[picKey(me(), key)])); }
export function resetThreadPic(key: string): void { put(key, null); }
export function hasThreadPic(key: string): boolean { return !!pics[picKey(me(), key)]; }
export function setThreadPng(key: string, png: string): void {
  if (!png.startsWith("data:image/png;base64,") || png.length > MAX_PNG_URL) throw new Error("That picture is too large");
  put(key, { png });
}

/** Asks for an image file and keeps its centre square, 128 px, as the thread's picture. */
export function uploadThreadPic(key: string): Promise<boolean> {
  return new Promise((done) => {
    const input = document.createElement("input");
    input.type = "file"; input.accept = "image/png,image/jpeg,image/webp";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) { done(false); return; }
      const url = URL.createObjectURL(file);
      try {
        const img = new Image(); img.src = url; await img.decode();
        const side = Math.min(img.naturalWidth, img.naturalHeight), out = 128;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = out;
        const g = canvas.getContext("2d")!;
        g.imageSmoothingQuality = "high";
        g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
        setThreadPng(key, canvas.toDataURL("image/png"));
        done(true);
      } catch (e) { toast(e instanceof Error && e.message.includes("large") ? e.message : "Couldn't read that image"); done(false); } finally { URL.revokeObjectURL(url); }
    };
    input.click();
  });
}

/** A thread's picture entries, for its row's menu and its conversation's header menu. */
export function threadPicEntries(key: string): MenuEntry[] {
  return [
    "sep",
    { label: "Generate picture", icon: "palette", run: () => generateThreadPic(key) },
    { label: "Upload picture…", icon: "image", run: () => void uploadThreadPic(key).then((ok) => { if (!ok) return; toast("Thread picture set on this device"); }) },
    ...(hasThreadPic(key) ? [{ label: "Reset picture", icon: "restart", run: () => resetThreadPic(key) } as MenuEntry] : []),
    "sep",
  ];
}
