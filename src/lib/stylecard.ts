// Style cards and procedural avatars (fork, docs/thread-pictures.md). Every agent session and every thread gets a
// STYLE CARD: a small piece of data (theme, palette, shape language, mood, a one-line personality) made
// deterministically from its name, so no two look alike. `avatarShapes` draws a picture from a card as a list of
// flat shapes in a 100x100 box; `avatarSvg` writes them as SVG (what the app shows) and `rasterize` paints them into
// RGBA pixels (what tools/avatars writes as PNG, and what "Generate" sends to an agent). Pure: no DOM, no network, no
// model; the same card always gives the same picture, in the app and in Node (tools/stylecard.test.ts).

export const THEMES = ["orbit", "bloom", "mosaic", "tide", "crystal", "creature", "sunburst", "peaks"] as const;
export const SHAPES = ["round", "angular", "pixel", "soft"] as const;
export const MOODS = ["calm", "bold", "playful", "mysterious", "bright", "stoic", "dreamy"] as const;
export type Theme = typeof THEMES[number];
export type ShapeLang = typeof SHAPES[number];
export type Mood = typeof MOODS[number];
export type Palette = { bg: string; primary: string; secondary: string; accent: string; ink: string };
export type StyleCard = { v: 1; seed: string; theme: Theme; shape: ShapeLang; mood: Mood; palette: Palette; personality: string };

// ------------------------------------------------------------------ randomness from a name

/** A 32-bit hash of a string (cyrb53's mixing, folded to 32 bits). */
export function hash32(s: string): number {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h1 ^ h2) >>> 0;
}

type Rng = { f: () => number; int: (lo: number, hi: number) => number; pick: <T>(a: readonly T[]) => T; range: (lo: number, hi: number) => number };
/** mulberry32: a small seeded generator. */
function rng(seed: number): Rng {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { f, int: (lo, hi) => lo + Math.floor(f() * (hi - lo + 1)), pick: (arr) => arr[Math.floor(f() * arr.length)], range: (lo, hi) => lo + f() * (hi - lo) };
}

// ------------------------------------------------------------------ colour

function hsl(h: number, s: number, l: number): string {
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const ch = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, "0");
  return "#" + ch(0) + ch(8) + ch(4);
}
export function rgbOf(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** Relative luminance (WCAG), 0..1. */
export function luminance(hex: string): number {
  const lin = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = rgbOf(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
export function contrast(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// per mood: saturation of the figure, lightness of the background (dark or light), lightness of the figure
const MOOD_TONE: Record<Mood, { sat: [number, number]; bg: "dark" | "light" | "deep"; figL: [number, number] }> = {
  calm: { sat: [30, 50], bg: "light", figL: [38, 52] },
  bold: { sat: [75, 95], bg: "dark", figL: [50, 60] },
  playful: { sat: [70, 90], bg: "light", figL: [48, 58] },
  mysterious: { sat: [40, 65], bg: "deep", figL: [55, 70] },
  bright: { sat: [80, 100], bg: "deep", figL: [55, 65] },
  stoic: { sat: [8, 25], bg: "dark", figL: [55, 72] },
  dreamy: { sat: [45, 70], bg: "light", figL: [62, 74] },
};
// how far from the main hue the second and third colours sit
const SCHEMES: [number, number][] = [[30, 60], [180, 30], [120, 240], [150, 210], [-40, 140], [90, 200]];

function palette(r: Rng, mood: Mood): Palette {
  const t = MOOD_TONE[mood];
  const h = r.int(0, 359);
  const [o1, o2] = r.pick(SCHEMES);
  const sat = () => r.range(t.sat[0], t.sat[1]);
  const figL = () => r.range(t.figL[0], t.figL[1]);
  const bgL = t.bg === "dark" ? r.range(11, 19) : t.bg === "light" ? r.range(86, 94) : r.range(22, 30);
  const bg = hsl(h + r.int(-20, 20) + (t.bg === "deep" ? 180 : 0), t.bg === "light" ? r.range(25, 55) : r.range(20, 50), bgL);
  let primary = hsl(h, sat(), figL());
  // the figure must stand out from the background even on a 24 px avatar
  for (let l = 0; contrast(primary, bg) < 2.2 && l < 10; l++) primary = hsl(h, sat(), t.bg === "light" ? 45 - l * 3 : 60 + l * 3);
  const secondary = hsl(h + o1, sat(), figL());
  const accent = hsl(h + o2, Math.min(100, sat() + 15), t.bg === "light" ? r.range(40, 55) : r.range(60, 75));
  const ink = luminance(bg) > 0.3 ? "#1d1b22" : "#f7f4ee";
  return { bg, primary, secondary, accent, ink };
}

// ------------------------------------------------------------------ personality

const ADJ: Record<Mood, readonly string[]> = {
  calm: ["patient", "steady", "unhurried", "gentle", "even-handed"],
  bold: ["fearless", "decisive", "driven", "direct", "headstrong"],
  playful: ["curious", "mischievous", "cheerful", "restless", "witty"],
  mysterious: ["quiet", "cryptic", "watchful", "enigmatic", "far-seeing"],
  bright: ["sunny", "eager", "optimistic", "lively", "quick"],
  stoic: ["methodical", "terse", "unflappable", "precise", "dry-humoured"],
  dreamy: ["wistful", "imaginative", "drifting", "poetic", "soft-spoken"],
};
const ROLE: Record<Theme, readonly string[]> = {
  orbit: ["navigator", "astronomer", "satellite", "stargazer"],
  bloom: ["gardener", "botanist", "florist", "beekeeper"],
  mosaic: ["tinkerer", "builder", "puzzle-solver", "tile-setter"],
  tide: ["sailor", "lighthouse keeper", "diver", "harbour pilot"],
  crystal: ["jeweller", "analyst", "prism", "geologist"],
  creature: ["sprite", "critter", "familiar", "little robot"],
  sunburst: ["herald", "spark", "lamplighter", "morning person"],
  peaks: ["climber", "scout", "mountain guide", "cartographer"],
};
const HABIT: readonly string[] = [
  "keeps every loose thread tidy", "asks one more question before starting", "leaves notes for whoever comes next",
  "reads the whole log before answering", "would rather test it than guess", "turns big tasks into small steps",
  "remembers where everything was put", "says so when something looks off", "likes a clean diff",
  "finishes what it starts", "maps the ground before moving", "explains things with pictures",
  "hums while it works", "counts twice and cuts once", "brings back exactly what was asked for",
  "keeps calm when the build is red",
];
const an = (w: string) => (/^[aeiou]/.test(w) ? "An " : "A ") + w;

// ------------------------------------------------------------------ the card

/** The style card of `name`: the same name always gives the same card. `n` > 0 gives the n-th other one (what
 *  "Generate" walks through). */
export function styleCard(name: string, n = 0): StyleCard {
  const seed = n > 0 ? name + "#" + n : name;
  const r = rng(hash32("card|" + seed));
  const theme = r.pick(THEMES), shape = r.pick(SHAPES), mood = r.pick(MOODS);
  const p = palette(r, mood);
  const a1 = r.pick(ADJ[mood]);
  let a2 = r.pick(ADJ[mood]);
  if (a2 === a1) a2 = ADJ[mood][(ADJ[mood].indexOf(a1) + 1) % ADJ[mood].length];
  const personality = `${an(a1)}, ${a2} ${r.pick(ROLE[theme])} who ${r.pick(HABIT)}.`;
  return { v: 1, seed, theme, shape, mood, palette: p, personality };
}

const HEX = /^#[0-9a-fA-F]{6}$/;
/** A card read from storage or written by an agent (tools/avatars), checked field by field; null when it is not
 *  one. Text is bounded and kept as text (it is never put into markup unescaped). */
export function parseCard(x: unknown): StyleCard | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const p = o.palette as Record<string, unknown> | undefined;
  if (typeof o.seed !== "string" || !o.seed || o.seed.length > 200) return null;
  if (!THEMES.includes(o.theme as Theme) || !SHAPES.includes(o.shape as ShapeLang) || !MOODS.includes(o.mood as Mood)) return null;
  if (!p || typeof p !== "object") return null;
  const keys = ["bg", "primary", "secondary", "accent", "ink"] as const;
  if (!keys.every((k) => typeof p[k] === "string" && HEX.test(p[k] as string))) return null;
  const personality = typeof o.personality === "string" ? o.personality.slice(0, 200) : "";
  return {
    v: 1, seed: o.seed, theme: o.theme as Theme, shape: o.shape as ShapeLang, mood: o.mood as Mood, personality,
    palette: { bg: (p.bg as string).toLowerCase(), primary: (p.primary as string).toLowerCase(), secondary: (p.secondary as string).toLowerCase(), accent: (p.accent as string).toLowerCase(), ink: (p.ink as string).toLowerCase() },
  };
}

// ------------------------------------------------------------------ shapes

export type Shape =
  | { t: "rect"; x: number; y: number; w: number; h: number; fill: string; op?: number }
  | { t: "circle"; cx: number; cy: number; r: number; fill: string; op?: number }
  | { t: "ring"; cx: number; cy: number; r: number; w: number; fill: string; op?: number }
  | { t: "poly"; pts: [number, number][]; fill: string; op?: number };

const TAU = Math.PI * 2;
const polar = (cx: number, cy: number, r: number, a: number): [number, number] => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
const round1 = (n: number) => Math.round(n * 10) / 10;

/** One element in the card's shape language: a circle, a polygon, a square, or a squircle. */
function blob(shape: ShapeLang, cx: number, cy: number, r: number, fill: string, turn = 0, op?: number): Shape {
  if (shape === "round") return { t: "circle", cx, cy, r, fill, op };
  if (shape === "pixel") return { t: "rect", x: cx - r * 0.89, y: cy - r * 0.89, w: r * 1.78, h: r * 1.78, fill, op };
  if (shape === "angular") {
    const pts: [number, number][] = [];
    for (let i = 0; i < 6; i++) pts.push(polar(cx, cy, r, turn + i * TAU / 6));
    return { t: "poly", pts, fill, op };
  }
  const pts: [number, number][] = []; // squircle |x|^4 + |y|^4 = r^4
  for (let i = 0; i < 28; i++) {
    const a = i * TAU / 28, c = Math.cos(a), s = Math.sin(a);
    pts.push([cx + r * Math.sign(c) * Math.abs(c) ** 0.5, cy + r * Math.sign(s) * Math.abs(s) ** 0.5]);
  }
  return { t: "poly", pts, fill, op };
}

function orbit(c: StyleCard, r: Rng, out: Shape[]) {
  const p = c.palette;
  for (let i = r.int(4, 8); i > 0; i--) out.push({ t: "circle", cx: r.range(5, 95), cy: r.range(5, 95), r: r.range(0.8, 1.6), fill: p.ink, op: 0.7 });
  const cx = r.range(44, 56), cy = r.range(44, 56), R = r.range(20, 26);
  out.push({ t: "ring", cx, cy, r: R + r.range(9, 13), w: r.range(2.5, 4.5), fill: p.secondary, op: 0.9 });
  out.push(blob(c.shape, cx, cy, R, p.primary, r.range(0, TAU)));
  out.push({ t: "circle", cx: cx - R * 0.35, cy: cy - R * 0.35, r: R * 0.3, fill: p.secondary, op: 0.35 });
  const moons = r.int(1, 3), a0 = r.range(0, TAU);
  for (let i = 0; i < moons; i++) {
    const [mx, my] = polar(cx, cy, R + r.range(9, 13), a0 + i * TAU / moons);
    out.push(blob(c.shape, mx, my, r.range(4, 7), p.accent, r.range(0, TAU)));
  }
}

function bloom(c: StyleCard, r: Rng, out: Shape[]) {
  const p = c.palette, n = r.int(5, 9), cx = 50, cy = 50, dist = r.range(16, 22), pr = r.range(11, 16), a0 = r.range(0, TAU);
  for (let i = 0; i < n; i++) {
    const [x, y] = polar(cx, cy, dist, a0 + i * TAU / n);
    out.push(blob(c.shape, x, y, pr, i % 2 && r.f() < 0.5 ? p.accent : p.secondary, a0 + i * TAU / n, 0.92));
  }
  out.push(blob(c.shape, cx, cy, r.range(11, 15), p.primary, a0));
  out.push({ t: "circle", cx, cy, r: r.range(3.5, 6), fill: p.ink, op: 0.85 });
}

function mosaic(c: StyleCard, r: Rng, out: Shape[]) {
  const p = c.palette, cols = [p.primary, p.primary, p.secondary, p.accent];
  const n = 5, cell = 16, m = (100 - n * cell) / 2;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < 3; x++) {
      if (r.f() < 0.38) continue;
      const fill = r.pick(cols);
      for (const xx of x === 2 ? [2] : [x, n - 1 - x]) {
        const cx = m + xx * cell + cell / 2, cy = m + y * cell + cell / 2;
        out.push(c.shape === "pixel" ? { t: "rect", x: cx - cell / 2, y: cy - cell / 2, w: cell, h: cell, fill } : blob(c.shape, cx, cy, cell * 0.47, fill, Math.PI / 6));
      }
    }
  }
  if (out.length < 6) out.push(blob(c.shape, 50, 50, 14, p.primary)); // never an empty picture
}

function tide(c: StyleCard, r: Rng, out: Shape[]) {
  const p = c.palette;
  out.push(blob(c.shape, r.range(25, 75), r.range(20, 34), r.range(9, 14), p.accent, r.range(0, TAU)));
  const bands = r.int(3, 5), cols = [p.secondary, p.primary, p.accent, p.primary, p.secondary];
  const amp = r.range(3, 7), freq = r.range(1, 2.5);
  for (let b = 0; b < bands; b++) {
    const base = 46 + b * (50 / bands), ph = r.range(0, TAU), pts: [number, number][] = [];
    const steps = c.shape === "pixel" ? 10 : 24;
    for (let i = 0; i <= steps; i++) {
      const x = i * 100 / steps;
      let y = base + amp * Math.sin(ph + x / 100 * TAU * freq);
      if (c.shape === "angular") y = base + amp * (i % 2 ? 1 : -1);
      if (c.shape === "pixel") { y = Math.round(y / 5) * 5; pts.push([x, y], [x + 100 / steps, y]); continue; }
      pts.push([x, y]);
    }
    pts.push([100, 100], [0, 100]);
    out.push({ t: "poly", pts, fill: cols[b % cols.length], op: 0.95 });
  }
}

function crystal(c: StyleCard, r: Rng, out: Shape[]) {
  const p = c.palette, n = r.int(6, 10), cx = r.range(45, 55), cy = r.range(45, 55), a0 = r.range(0, TAU);
  const cols = [p.primary, p.secondary, p.accent];
  const rad = Array.from({ length: n }, () => r.range(24, 42));
  for (let i = 0; i < n; i++) {
    const a = a0 + i * TAU / n, b = a0 + (i + 1) * TAU / n;
    const tri: [number, number][] = c.shape === "round" || c.shape === "soft"
      ? [[cx, cy], polar(cx, cy, rad[i], a), polar(cx, cy, (rad[i] + rad[(i + 1) % n]) / 2 * 1.05, (a + b) / 2), polar(cx, cy, rad[(i + 1) % n], b)]
      : [[cx, cy], polar(cx, cy, rad[i], a), polar(cx, cy, rad[(i + 1) % n], b)];
    out.push({ t: "poly", pts: tri, fill: cols[i % 3], op: i % 2 ? 0.8 : 1 });
  }
  out.push(blob(c.shape, cx, cy, r.range(5, 8), p.ink, a0, 0.9));
}

function creature(c: StyleCard, r: Rng, out: Shape[]) {
  const p = c.palette, cx = 50, cy = r.range(54, 60), R = r.range(28, 34);
  // ears or antennae, in the shape language
  const earA = r.range(0.5, 0.9), earR = r.range(7, 11);
  for (const side of [-1, 1]) {
    const [ex, ey] = polar(cx, cy, R, -Math.PI / 2 + side * earA);
    if (c.shape === "angular") out.push({ t: "poly", pts: [[ex - earR, ey + 4], [ex + side * 3, ey - earR * 1.6], [ex + earR, ey + 4]], fill: p.secondary });
    else if (c.shape === "pixel") { out.push({ t: "rect", x: ex - 1.5, y: ey - earR * 1.6, w: 3, h: earR * 1.6, fill: p.secondary }); out.push({ t: "rect", x: ex - 4, y: ey - earR * 1.6 - 6, w: 8, h: 8, fill: p.accent }); }
    else out.push(blob(c.shape, ex, ey, earR, p.secondary));
  }
  out.push(blob(c.shape, cx, cy, R, p.primary, Math.PI / 6));
  const cyclops = r.f() < 0.2, eyeR = r.range(5.5, 9), gap = r.range(10, 14), eyeY = cy - r.range(2, 8);
  const look = r.range(-1.8, 1.8);
  for (const ex of cyclops ? [cx] : [cx - gap, cx + gap]) {
    const er = cyclops ? eyeR * 1.4 : eyeR;
    out.push(blob(c.shape === "pixel" ? "pixel" : "round", ex, eyeY, er, "#ffffff"));
    out.push(blob(c.shape === "pixel" ? "pixel" : "round", ex + look, eyeY + 1, er * 0.5, "#1d1b22"));
  }
  if (r.f() < 0.6) for (const sx of [-1, 1]) out.push({ t: "circle", cx: cx + sx * (gap + 8), cy: eyeY + 10, r: 4, fill: p.accent, op: 0.55 });
  const mw = r.range(6, 12), my = cy + r.range(10, 15);
  if (c.shape === "round" || c.shape === "soft") {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 10; i++) { const a = Math.PI * i / 10; pts.push([cx - mw * Math.cos(a), my + mw * 0.6 * Math.sin(a)]); }
    out.push({ t: "poly", pts, fill: p.ink, op: 0.85 });
  } else out.push({ t: "rect", x: cx - mw, y: my, w: mw * 2, h: 3, fill: p.ink, op: 0.85 });
}

function sunburst(c: StyleCard, r: Rng, out: Shape[]) {
  const p = c.palette, n = r.int(8, 16), a0 = r.range(0, TAU), cx = 50, cy = 50, half = TAU / n / 2 * r.range(0.45, 0.8);
  for (let i = 0; i < n; i++) {
    const a = a0 + i * TAU / n, fill = i % 2 ? p.secondary : p.accent;
    if (c.shape === "round" || c.shape === "pixel") { const [x, y] = polar(cx, cy, 36, a); out.push(blob(c.shape, x, y, r.range(5, 7), fill, a)); }
    else out.push({ t: "poly", pts: [polar(cx, cy, 18, a - half), polar(cx, cy, 62, a), polar(cx, cy, 18, a + half)], fill, op: 0.9 });
  }
  out.push(blob(c.shape, cx, cy, r.range(19, 25), p.primary, a0));
  out.push(blob(c.shape, cx, cy, r.range(7, 11), p.ink, a0, 0.35));
}

function peaks(c: StyleCard, r: Rng, out: Shape[]) {
  const p = c.palette;
  out.push(blob(c.shape, r.range(20, 80), r.range(18, 32), r.range(8, 13), p.accent, r.range(0, TAU)));
  const ranges = r.int(2, 3), cols = [p.secondary, p.primary, p.ink];
  for (let k = 0; k < ranges; k++) {
    const base = 62 + k * 14, pts: [number, number][] = [[0, 100]];
    const n = r.int(2, 4);
    for (let i = 0; i <= n * 2; i++) {
      const x = i * 100 / (n * 2), top = i % 2 ? base - r.range(18, 34) + k * 6 : base + r.range(-2, 6);
      if (c.shape === "pixel") { const y = Math.round(top / 6) * 6; pts.push([x, y], [x + 100 / (n * 2), y]); }
      else if (c.shape === "round" || c.shape === "soft") { const prev = pts[pts.length - 1]; pts.push([(prev[0] + x) / 2, (prev[1] + top) / 2 - (i % 2 ? 4 : -2)], [x, top]); }
      else pts.push([x, top]);
    }
    pts.push([100, 100]);
    out.push({ t: "poly", pts, fill: cols[k], op: k === 2 ? 0.55 : 1 });
  }
}

const DRAW: Record<Theme, (c: StyleCard, r: Rng, out: Shape[]) => void> = { orbit, bloom, mosaic, tide, crystal, creature, sunburst, peaks };

/** The picture of a card, as flat shapes in a 100x100 box, painted in order over a full background square. */
export function avatarShapes(c: StyleCard): Shape[] {
  const out: Shape[] = [{ t: "rect", x: 0, y: 0, w: 100, h: 100, fill: c.palette.bg }];
  DRAW[c.theme](c, rng(hash32("draw|" + c.seed + "|" + c.theme + "|" + c.shape)), out);
  return out;
}

// ------------------------------------------------------------------ output

/** The card's picture as an SVG document, `size` pixels square. Only numbers and checked colours go in it. */
export function avatarSvg(c: StyleCard, size = 128): string {
  const op = (s: Shape) => (s.op !== undefined && s.op < 1 ? ` fill-opacity="${round1(s.op * 100) / 100}"` : "");
  const body = avatarShapes(c).map((s) => {
    if (s.t === "rect") return `<rect x="${round1(s.x)}" y="${round1(s.y)}" width="${round1(s.w)}" height="${round1(s.h)}" fill="${s.fill}"${op(s)}/>`;
    if (s.t === "circle") return `<circle cx="${round1(s.cx)}" cy="${round1(s.cy)}" r="${round1(s.r)}" fill="${s.fill}"${op(s)}/>`;
    if (s.t === "ring") return `<circle cx="${round1(s.cx)}" cy="${round1(s.cy)}" r="${round1(s.r)}" fill="none" stroke="${s.fill}" stroke-width="${round1(s.w)}"${s.op !== undefined && s.op < 1 ? ` stroke-opacity="${round1(s.op * 100) / 100}"` : ""}/>`;
    return `<polygon points="${s.pts.map(([x, y]) => round1(x) + "," + round1(y)).join(" ")}" fill="${s.fill}"${op(s)}/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">${body}</svg>`;
}

const urls = new Map<string, string>();
/** The card's picture as a data: URL for an <img> (kept for the last 200 cards drawn). */
export function avatarDataUrl(c: StyleCard): string {
  const key = JSON.stringify(c);
  let u = urls.get(key);
  if (!u) {
    u = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(avatarSvg(c, 128));
    urls.set(key, u);
    if (urls.size > 200) urls.delete(urls.keys().next().value!);
  }
  return u;
}

function inside(s: Shape, x: number, y: number): boolean {
  if (s.t === "rect") return x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h;
  if (s.t === "circle") return (x - s.cx) ** 2 + (y - s.cy) ** 2 <= s.r * s.r;
  if (s.t === "ring") { const d = Math.hypot(x - s.cx, y - s.cy); return Math.abs(d - s.r) <= s.w / 2; }
  let odd = false;
  for (let i = 0, j = s.pts.length - 1; i < s.pts.length; j = i++) {
    const [xi, yi] = s.pts[i], [xj, yj] = s.pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) odd = !odd;
  }
  return odd;
}
function bbox(s: Shape): [number, number, number, number] {
  if (s.t === "rect") return [s.x, s.y, s.x + s.w, s.y + s.h];
  if (s.t === "circle") return [s.cx - s.r, s.cy - s.r, s.cx + s.r, s.cy + s.r];
  if (s.t === "ring") { const e = s.r + s.w / 2; return [s.cx - e, s.cy - e, s.cx + e, s.cy + e]; }
  const xs = s.pts.map((p) => p[0]), ys = s.pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** The card's picture painted into RGBA pixels, `size` square, 3x3 samples a pixel. */
export function rasterize(c: StyleCard, size = 128): Uint8ClampedArray {
  const shapes = avatarShapes(c).map((s) => ({ s, b: bbox(s), rgb: rgbOf(s.fill), op: s.op ?? 1 }));
  const out = new Uint8ClampedArray(size * size * 4), k = 3, unit = 100 / size;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let R = 0, G = 0, B = 0;
      for (let sy = 0; sy < k; sy++) {
        for (let sx = 0; sx < k; sx++) {
          const x = (px + (sx + 0.5) / k) * unit, y = (py + (sy + 0.5) / k) * unit;
          let r = 0, g = 0, b = 0;
          for (const { s, b: bb, rgb, op } of shapes) {
            if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3] || !inside(s, x, y)) continue;
            r = r * (1 - op) + rgb[0] * op; g = g * (1 - op) + rgb[1] * op; b = b * (1 - op) + rgb[2] * op;
          }
          R += r; G += g; B += b;
        }
      }
      const i = (py * size + px) * 4;
      out[i] = R / (k * k); out[i + 1] = G / (k * k); out[i + 2] = B / (k * k); out[i + 3] = 255;
    }
  }
  return out;
}
