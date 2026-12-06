// Thread pictures and style cards (docs/thread-pictures.md): a card is made from a name, the same name always gives
// the same card and picture, names differ from each other, saved and agent-written cards are checked, and the
// tools/avatars CLI writes a real PNG.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { MOODS, SHAPES, THEMES, avatarShapes, avatarSvg, contrast, parseCard, rasterize, styleCard } from "../src/lib/stylecard.ts";
import { THREAD_PICS_KEY, cardOf, generated, picKey, picSrc, readPics } from "../src/lib/threadpics.ts";
import { encodePng, withSets } from "./avatars/avatar.ts";

const names = Array.from({ length: 400 }, (_, i) => (i % 2 ? "agent-" : "alex.3f9c2a/thread-") + i);

test("a name always gives the same card and the same picture", () => {
  assert.deepEqual(styleCard("ui"), styleCard("ui"));
  assert.equal(avatarSvg(styleCard("alex.3f9c2a/release-notes")), avatarSvg(styleCard("alex.3f9c2a/release-notes")));
  assert.deepEqual(rasterize(styleCard("qa"), 32), rasterize(styleCard("qa"), 32));
  assert.equal(styleCard("ui", 0).seed, "ui");
  assert.equal(styleCard("ui", 3).seed, "ui#3");
  assert.notDeepEqual(styleCard("ui", 1), styleCard("ui", 2));
});

test("cards vary: every theme, shape and mood turns up, and pictures differ", () => {
  const cards = names.map((n) => styleCard(n));
  for (const t of THEMES) assert.ok(cards.some((c) => c.theme === t), t);
  for (const s of SHAPES) assert.ok(cards.some((c) => c.shape === s), s);
  for (const m of MOODS) assert.ok(cards.some((c) => c.mood === m), m);
  const svgs = new Set(cards.map((c) => avatarSvg(c)));
  assert.equal(svgs.size, cards.length);
  const lines = new Set(cards.map((c) => c.personality));
  assert.ok(lines.size > cards.length * 0.8, "personalities mostly differ: " + lines.size);
  const bgs = new Set(cards.map((c) => c.palette.bg));
  assert.ok(bgs.size > cards.length * 0.9);
});

test("the figure stands out from the background, and the picture is never just the background", () => {
  for (const n of names) {
    const c = styleCard(n);
    assert.ok(contrast(c.palette.primary, c.palette.bg) >= 2, n + " " + JSON.stringify(c.palette));
    assert.ok(avatarShapes(c).length >= 3, n);
    for (const s of avatarShapes(c)) assert.match(s.fill, /^#[0-9a-f]{6}$/);
  }
});

test("a personality line is one short sentence", () => {
  for (const n of names.slice(0, 50)) {
    const p = styleCard(n).personality;
    assert.match(p, /^An? [a-z-]+, [a-z-]+ [a-z -]+ who [a-z ,'-]+\.$/, p);
    assert.ok(p.length < 120);
  }
});

test("parseCard keeps a valid card and refuses anything else", () => {
  const c = styleCard("core");
  assert.deepEqual(parseCard(JSON.parse(JSON.stringify(c))), c);
  assert.equal(parseCard(null), null);
  assert.equal(parseCard({ ...c, theme: "nope" }), null);
  assert.equal(parseCard({ ...c, palette: { ...c.palette, bg: "red" } }), null);
  assert.equal(parseCard({ ...c, palette: { ...c.palette, bg: '#000000"/><script>' } }), null);
  assert.equal(parseCard({ ...c, seed: "" }), null);
  assert.equal(parseCard({ ...c, personality: "x".repeat(500) })!.personality.length, 200);
  // the SVG holds only numbers and checked colours: a personality never reaches it
  assert.ok(!avatarSvg({ ...c, personality: "<script>" }).includes("script"));
});

test("saved thread pictures: per identity, checked on the way in, Generate walks on", () => {
  assert.equal(THREAD_PICS_KEY, "hubchat.thread-pictures");
  const key = "alex.3f9c2a/release-notes";
  assert.equal(picKey("me.1", key), "me.1 alex.3f9c2a/release-notes");
  assert.notEqual(picKey("me.1", key), picKey("me.2", key));
  assert.deepEqual(cardOf(key, undefined), styleCard(key));
  assert.deepEqual(cardOf(key, { n: 2 }), styleCard(key, 2));
  assert.deepEqual(generated(undefined), { n: 1 });
  assert.deepEqual(generated({ n: 4 }), { n: 5 });
  assert.deepEqual(generated({ png: "data:image/png;base64,AAAA" }), { n: 1 });
  assert.equal(picSrc(key, { png: "data:image/png;base64,AAAA" }), "data:image/png;base64,AAAA");
  assert.match(picSrc(key, undefined), /^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
  const card = styleCard("written");
  const raw = JSON.stringify({
    "me.1 a/x": { n: 3 }, "me.1 a/y": { png: "data:image/png;base64,AAAA" }, "me.1 a/z": { card },
    "me.1 a/bad": { png: "javascript:alert(1)", n: -1 }, "me.1 a/big": { png: "data:image/png;base64," + "A".repeat(300_000) }, junk: 5,
  });
  assert.deepEqual(readPics(raw), { "me.1 a/x": { n: 3 }, "me.1 a/y": { png: "data:image/png;base64,AAAA" }, "me.1 a/z": { card } });
  assert.deepEqual(readPics(null), {});
  assert.deepEqual(readPics("{not json"), {});
});

function decodePng(buf: Buffer): { w: number; h: number; px: Buffer } {
  assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  let at = 8; const idat: Buffer[] = [];
  while (at < buf.length) { const len = buf.readUInt32BE(at), type = buf.toString("latin1", at + 4, at + 8); if (type === "IDAT") idat.push(buf.subarray(at + 8, at + 8 + len)); at += 12 + len; }
  return { w, h, px: inflateSync(Buffer.concat(idat)) };
}

test("encodePng writes the pixels it was given", () => {
  const rgba = rasterize(styleCard("qa"), 16);
  const { w, h, px } = decodePng(encodePng(rgba, 16, 16));
  assert.equal(w, 16); assert.equal(h, 16);
  for (let y = 0; y < 16; y++) {
    assert.equal(px[y * 65], 0);
    assert.deepEqual([...px.subarray(y * 65 + 1, y * 65 + 65)], [...rgba.subarray(y * 64, y * 64 + 64)]);
  }
});

test("withSets changes a card by hand and refuses a bad value", () => {
  const c = withSets(styleCard("ui"), ["theme=creature", "mood=calm", "bg=#102030", "personality=Me."])!;
  assert.equal(c.theme, "creature"); assert.equal(c.mood, "calm"); assert.equal(c.palette.bg, "#102030"); assert.equal(c.personality, "Me.");
  assert.equal(withSets(styleCard("ui"), ["theme=blob"]), null);
  assert.equal(withSets(styleCard("ui"), ["noequals"]), null);
});

test("tools/avatars writes a card, an SVG and a PNG, and redraws an edited card", () => {
  const dir = mkdtempSync(join(tmpdir(), "avatars-"));
  try {
    const tool = new URL("./avatars/avatar.ts", import.meta.url).pathname;
    const out = JSON.parse(execFileSync(process.execPath, [tool, "my-agent", "--out", dir, "--size", "64"], { encoding: "utf8" }));
    const card = JSON.parse(readFileSync(out.card, "utf8"));
    assert.deepEqual(card, styleCard("my-agent"));
    assert.match(readFileSync(out.svg, "utf8"), /^<svg /);
    const png = decodePng(readFileSync(out.png));
    assert.equal(png.w, 64);
    const again = JSON.parse(execFileSync(process.execPath, [tool, "my-agent", "--card", out.card, "--set", "theme=creature", "--out", dir], { encoding: "utf8" }));
    assert.equal(JSON.parse(readFileSync(again.card, "utf8")).theme, "creature");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
