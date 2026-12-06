// Thread pictures (fork, docs/thread-pictures.md): a thread's own picture, kept by Hubchat on this device. Each
// thread shows the procedural picture of its style card (lib/stylecard.ts), made from its key; "Generate picture"
// walks to the next card, "Upload picture…" keeps a square PNG of the person's choice, "Reset picture" goes back.
// Kept in localStorage per identity, as the folded threads are (lib/threadui.ts); nothing goes to a hub. This file
// decides (no DOM, no store; tools/thread-pictures.test.ts); lib/threadpicui.ts keeps the state.
import { avatarDataUrl, parseCard, styleCard, type StyleCard } from "./stylecard.ts";

export const THREAD_PICS_KEY = "hubchat.thread-pictures";
/** The largest uploaded picture kept (a PNG data: URL of a 128 px square is far below it). */
export const MAX_PNG_URL = 200_000;

/** What is kept for one thread: the n-th generated card, or an uploaded PNG (a data: URL). */
export type ThreadPic = { n?: number; card?: StyleCard; png?: string };
export type ThreadPics = Record<string, ThreadPic>;

/** The saved map, checked entry by entry (anything else in it is dropped). */
export function readPics(raw: string | null): ThreadPics {
  const out: ThreadPics = {};
  try {
    const o = raw ? JSON.parse(raw) : null;
    if (!o || typeof o !== "object") return out;
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      if (!v || typeof v !== "object") continue;
      const e = v as Record<string, unknown>, pic: ThreadPic = {};
      if (typeof e.n === "number" && Number.isInteger(e.n) && e.n > 0) pic.n = e.n;
      const card = parseCard(e.card);
      if (card) pic.card = card;
      if (typeof e.png === "string" && e.png.startsWith("data:image/png;base64,") && e.png.length <= MAX_PNG_URL) pic.png = e.png;
      if (pic.n || pic.card || pic.png) out[k] = pic;
    }
  } catch { /* nothing saved, or not ours */ }
  return out;
}

/** Where a chat's entry is kept: per identity, so another identity on this device has its own. */
export const picKey = (owner: string, key: string): string => owner + " " + key;

/** The style card a chat shows: one written for it, else the n-th card of its key. */
export function cardOf(key: string, pic: ThreadPic | undefined): StyleCard {
  return pic?.card ?? styleCard(key, pic?.n ?? 0);
}
/** The picture a chat shows (an <img> src): its uploaded PNG, else its card's procedural picture. */
export function picSrc(key: string, pic: ThreadPic | undefined): string {
  return pic?.png ?? avatarDataUrl(cardOf(key, pic));
}
/** The entry after "Generate picture": the next card; an upload or a written card gives way to it. */
export const generated = (pic: ThreadPic | undefined): ThreadPic => ({ n: (pic?.n ?? 0) + 1 });

