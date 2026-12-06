// Claude usage limits (docs/usage-limits.md): the about-line tag claude_usage.py writes, read back.
//   node --test tools/usage.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { level, liveLimits, parseUsage, pillText, resetText, stale, untilText, usageFrom } from "../src/lib/usage.ts";
import type { Contact } from "../src/api.ts";

const ABOUT = "Claude usage · 5h 23% · week 79% · Fable 72% [hcu1 t:1796380019 s:23:1796390000 w:79.2:1796461200 m.Fable:72.2:1796461200]";

test("the publisher's about line: every limit, its label, percent and reset in ms", () => {
  assert.deepEqual(parseUsage(ABOUT), {
    at: 1796380019000,
    limits: [
      { key: "s", label: "5-hour", percent: 23, resetsAt: 1796390000000 },
      { key: "w", label: "Weekly", percent: 79.2, resetsAt: 1796461200000 },
      { key: "m.Fable", label: "Fable weekly", percent: 72.2, resetsAt: 1796461200000 },
    ],
  });
});

test("no tag, an empty tag or only broken parts: no usage", () => {
  for (const s of ["", "independent agent session", "[hcu1 ]", "[hcu1 t:5]", "[hcu1 w:abc:1 x:1:2 w:-3:1]", "[hcu2 w:1:2]", "[hcu1 w:1:2] trailing"])
    assert.equal(parseUsage(s), null, s);
  assert.equal(parseUsage(undefined), null);
});

test("broken parts are skipped, a repeated key keeps the first, a bad reset is unknown (0)", () => {
  const u = parseUsage("[hcu1 w:10:1 junk w:99:1 s:5:soon m.<b>:1:1]")!;
  assert.deepEqual(u.limits.map((l) => [l.key, l.percent, l.resetsAt]), [["w", 10, 1000], ["s", 5, 0]]);
});

test("model names with an underscore read as spaces", () => {
  assert.equal(parseUsage("[hcu1 m.Opus_5:3:0]")!.limits[0].label, "Opus 5 weekly");
});

const contact = (org_name: string, blurb: string): Contact =>
  ({ address: org_name + ".x", kind: "chat", org_name, username: "u", blurb, online: true, last_seen: null, hubs: [] });

test("the directory: only a contact named claude-usage counts, and the newest numbers win", () => {
  assert.equal(usageFrom([contact("someone", ABOUT)]), null);
  const old = contact("claude-usage", "[hcu1 t:100 w:1:0]");
  const fresh = contact("claude-usage", "[hcu1 t:200 w:2:0]");
  assert.equal(usageFrom([old, fresh])!.limits[0].percent, 2);
  assert.equal(usageFrom([fresh, old])!.limits[0].percent, 2);
});

test("a window past its reset is not shown; one with no reset time stays", () => {
  const u = parseUsage("[hcu1 s:90:100 w:50:300 m.Fable:5:0]")!;
  assert.deepEqual(liveLimits(u, 200_000).map((l) => l.key), ["w", "m.Fable"]);
  assert.deepEqual(liveLimits(null, 0), []);
});

test("levels: under 80 ok, 80 warn, 100 full", () => {
  assert.deepEqual([0, 79.9, 80, 99, 100, 140].map(level), ["ok", "ok", "warn", "warn", "full", "full"]);
});

test("the pill text", () => {
  assert.equal(pillText(parseUsage(ABOUT)!.limits), "5h 23% · Wk 79% · Fable 72%");
});

test("reset and countdown wording", () => {
  const now = new Date(2026, 11, 4, 12, 0).getTime();
  assert.match(resetText(new Date(2026, 11, 4, 15, 10).getTime(), now, "en-GB"), /^resets 15:10$/);
  assert.match(resetText(new Date(2026, 11, 5, 11, 0).getTime(), now, "en-GB"), /^resets Sat 11:00$/);
  assert.match(resetText(new Date(2026, 11, 20, 11, 0).getTime(), now, "en-GB"), /^resets 20 Dec$/);
  assert.equal(resetText(0, now), "");
  assert.equal(untilText(now + 12 * 60_000, now), "in 12m");
  assert.equal(untilText(now + 200 * 60_000, now), "in 3h 20m");
  assert.equal(untilText(now + (52 * 60 + 1) * 60_000, now), "in 2d 4h");
  assert.equal(untilText(now - 1, now), "");
});

test("stale after 45 minutes without a publish", () => {
  const u = parseUsage("[hcu1 t:1000 w:1:0]")!;
  assert.equal(stale(u, 1_000_000 + 44 * 60_000), false);
  assert.equal(stale(u, 1_000_000 + 46 * 60_000), true);
  assert.equal(stale(null, 0), false);
});
