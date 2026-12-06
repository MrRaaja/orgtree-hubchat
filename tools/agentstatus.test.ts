// What an agent session is doing now (docs/status.md): the about-line tag tools/status/hub_status.py writes, read back.
//   node --test tools/agentstatus.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStatus, statusLook, statusOf, statusTitle, STALE_MS, WORKING_MS } from "../src/lib/agentstatus.ts";

const T = 1796380019, MS = T * 1000;

test("the publisher's line: the text, when (ms) and the state (busy when unsaid)", () => {
  assert.deepEqual(parseStatus(`editing Composer.tsx [hcs1 t:${T}]`), { text: "editing Composer.tsx", at: MS, state: "busy" });
  assert.deepEqual(parseStatus(`waiting for you [hcs1 t:${T} s:wait] [hcg1 under:master.itamar.abc123]`), { text: "waiting for you", at: MS, state: "wait" });
  assert.equal(parseStatus(`idle [hcs1 t:${T} s:idle]`)?.state, "idle");
});

test("no status: the default blurb, the usage meter, a group tag alone, broken tags, nothing", () => {
  for (const s of ["", "independent agent session", "independent agent session [hcg1 under:-]",
    "Claude usage · 5h 23% [hcu1 t:1796380019 s:23:1796390000]", "x [hcs1 t:abc]", "x [hcs2 t:5]", "x [hcs1 t:5 s:nap]", `[hcs1 t:${T}]`])
    assert.equal(parseStatus(s), null, s);
  assert.equal(parseStatus(undefined), null);
});

test("agents only: a person's about line never shows as a status", () => {
  const about = `running: npm test [hcs1 t:${T}]`;
  assert.equal(statusOf({ kind: "person", blurb: about }), null);
  assert.equal(statusOf({ kind: "", blurb: about }), null);
  assert.equal(statusOf({ kind: "chat", blurb: about })?.text, "running: npm test");
  assert.equal(statusOf({ kind: "org", blurb: about })?.text, "running: npm test");
  assert.equal(statusOf({ kind: "agent", blurb: about })?.text, "running: npm test");
  assert.equal(statusOf({ kind: "agent/org", blurb: about })?.text, "running: npm test");
  assert.equal(statusOf({ kind: "Bridge/Slack", blurb: about }), null);
  assert.equal(statusOf(undefined), null);
});

test("the look: working dot while busy and recent, quiet, stale when old", () => {
  const busy = parseStatus(`editing a [hcs1 t:${T}]`)!, wait = parseStatus(`waiting for you [hcs1 t:${T} s:wait]`)!;
  assert.equal(statusLook(busy, MS + 1000), "working");
  assert.equal(statusLook(busy, MS + WORKING_MS + 1), "quiet");
  assert.equal(statusLook(wait, MS + 1000), "quiet", "waiting for you is not work");
  assert.equal(statusLook(busy, MS + STALE_MS + 1), "stale");
  assert.equal(statusLook(wait, MS + STALE_MS + 1), "stale");
  assert.equal(statusLook(busy, MS - 5000), "working", "a clock a little ahead still counts");
});

test("the hover text", () => {
  const s = parseStatus(`editing a [hcs1 t:${T}]`)!;
  assert.equal(statusTitle(s, MS + 10_000), "Now: editing a (just now)");
  assert.equal(statusTitle(s, MS + 5 * 60_000), "Now: editing a (5 min ago)");
  assert.equal(statusTitle(s, MS + 3 * 3600_000), "Now: editing a (3 h ago)");
});

test("the Python publisher's lines parse (same shape as tools/status/test_hub_status.py)", () => {
  assert.equal(parseStatus("editing A.tsx [hcs1 t:1796380019]")?.text, "editing A.tsx");
  assert.equal(parseStatus("waiting for you [hcs1 t:5 s:wait] [hcg1 under:m.u.abc123]")?.at, 5000);
});
