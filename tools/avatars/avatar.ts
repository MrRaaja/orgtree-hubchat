// tools/avatars: an agent's (or a person's) own style card and picture, made on the command line with the same code
// the app draws with (src/lib/stylecard.ts; docs/thread-pictures.md). No network, no model, no dependencies.
//
//   node tools/avatars/avatar.ts <name> [--n N] [--set key=value ...] [--card in.json] [--out DIR] [--size PX]
//   node tools/avatars/avatar.ts --sheet <name> <name> ... --out DIR      (one PNG with many, to compare)
//
// Writes <DIR>/<slug>.card.json, <slug>.svg and <slug>.png (DIR defaults to ~/.orgtree/avatars). Keys for --set:
// theme, shape, mood, personality, bg, primary, secondary, accent, ink. Edit the JSON by hand and pass it back with
// --card to redraw it. An agent then sets the PNG as its hub picture with `~/.local/bin/hub-picture <name> <png>`.
import { deflateSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { avatarSvg, parseCard, rasterize, styleCard, type StyleCard } from "../../src/lib/stylecard.ts";

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(b: Uint8Array): number { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}
/** RGBA pixels as a PNG file (8-bit RGBA, no filter). */
export function encodePng(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array(0))]);
}

const slug = (s: string) => s.replace(/[^A-Za-z0-9_.-]+/g, "-").replace(/^-+|-+$/g, "") || "avatar";

/** A card with fields set by hand (`key=value`); null when the result is not a valid card. */
export function withSets(card: StyleCard, sets: string[]): StyleCard | null {
  const o = JSON.parse(JSON.stringify(card)) as Record<string, any>;
  for (const kv of sets) {
    const i = kv.indexOf("=");
    if (i < 1) return null;
    const k = kv.slice(0, i), v = kv.slice(i + 1);
    if (["bg", "primary", "secondary", "accent", "ink"].includes(k)) o.palette[k] = v; else o[k] = v;
  }
  return parseCard(o);
}

/** Many cards side by side, `cell` px each, in rows of `cols`. */
export function sheet(cards: StyleCard[], cell = 96, cols = 8, gap = 8): { png: Buffer; w: number; h: number } {
  const rows = Math.ceil(cards.length / cols), w = cols * (cell + gap) + gap, h = rows * (cell + gap) + gap;
  const px = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let i = 0; i < px.length; i += 4) { px[i] = 0x22; px[i + 1] = 0x24; px[i + 2] = 0x29; }
  cards.forEach((c, n) => {
    const img = rasterize(c, cell), ox = gap + (n % cols) * (cell + gap), oy = gap + Math.floor(n / cols) * (cell + gap);
    for (let y = 0; y < cell; y++) px.set(img.subarray(y * cell * 4, (y + 1) * cell * 4), ((oy + y) * w + ox) * 4);
  });
  return { png: encodePng(px, w, h), w, h };
}

function main(argv: string[]) {
  const names: string[] = [], sets: string[] = [];
  let n = 0, out = join(homedir(), ".orgtree", "avatars"), size = 256, cardFile = "", many = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--n") n = Number(argv[++i]);
    else if (a === "--set") sets.push(argv[++i]);
    else if (a === "--card") cardFile = argv[++i];
    else if (a === "--out") out = argv[++i];
    else if (a === "--size") size = Math.max(16, Math.min(1024, Number(argv[++i]) || 256));
    else if (a === "--sheet") many = true;
    else if (a === "-h" || a === "--help") { console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 12).join("\n")); return; }
    else names.push(a);
  }
  mkdirSync(out, { recursive: true });
  if (many) {
    const s = sheet(names.map((x) => styleCard(x, n)));
    const file = join(out, "sheet.png");
    writeFileSync(file, s.png);
    console.log(file);
    return;
  }
  let card = cardFile ? parseCard(JSON.parse(readFileSync(cardFile, "utf8"))) : names[0] ? styleCard(names[0], n) : null;
  if (!card) throw new Error(cardFile ? "Not a style card: " + cardFile : "Give a name (or --card file.json); see --help");
  if (sets.length) { const c = withSets(card, sets); if (!c) throw new Error("A --set made the card invalid"); card = c; }
  const base = join(out, slug(names[0] ?? card.seed));
  writeFileSync(base + ".card.json", JSON.stringify(card, null, 2) + "\n");
  writeFileSync(base + ".svg", avatarSvg(card, size));
  writeFileSync(base + ".png", encodePng(rasterize(card, size), size, size));
  console.log(JSON.stringify({ card: base + ".card.json", svg: base + ".svg", png: base + ".png", personality: card.personality }));
}

if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) main(process.argv.slice(2));
