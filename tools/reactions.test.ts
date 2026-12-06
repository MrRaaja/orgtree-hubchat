// Reactions (docs/reactions.md): which messages are rows, the badges under the others, and what a tap does.
//   node --test tools/reactions.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { gather, reactionPreview, tapPlan } from "../src/lib/reactions.ts";
import type { Message } from "../src/api.ts";

let n = 0;
const msg = (o: Partial<Message>): Message => ({
  id: "m" + ++n, peer: "ann.111111", outgoing: false, hub: null, body: "", kind: null, reply_to: null, sent_at: null,
  received_at: null, created_at: "2026-12-06T10:00:00Z", state: "received", fetched_at: null, delivered_at: null,
  read_at: null, error: null, seen: true, attachments: [], ...o,
});

test("no reactions: the same array, no badges", () => {
  const msgs = [msg({ body: "hi" }), msg({ body: "👍", react: { emoji: "👍" } })];
  const g = gather(msgs);
  assert.equal(g.shown, msgs, "an unplaced reaction stays an ordinary row");
  assert.equal(g.on.size, 0);
});

test("placed reactions are badges on their message; each side's latest wins", () => {
  const a = msg({ id: "a", outgoing: true, body: "Ship it?" });
  const b = msg({ id: "b", body: "Yes" });
  const msgs = [
    a, b,
    msg({ id: "t1", body: "👍 to: Ship it?", react: { emoji: "👍", to: "Ship it?", on: "a" } }),
    msg({ id: "t2", body: "❤️ to: Ship it?", react: { emoji: "❤️", to: "Ship it?", on: "a" } }),
    msg({ id: "o1", outgoing: true, body: "❤️ to: Ship it?", react: { emoji: "❤️", on: "a" } }),
    msg({ id: "o2", outgoing: true, body: "👀 to: Yes", react: { emoji: "👀", to: "Yes", on: "b" } }),
  ];
  const g = gather(msgs);
  assert.deepEqual(g.shown.map((m) => m.id), ["a", "b"]);
  assert.deepEqual(g.on.get("a")!.badges, [{ emoji: "❤️", count: 2, mine: true }]);
  assert.equal(g.on.get("a")!.mineNow, "❤️");
  assert.deepEqual(g.on.get("b")!.badges, [{ emoji: "👀", count: 1, mine: true }]);
});

test("a tap on our own emoji takes every reaction of ours on it back; another emoji is sent", () => {
  const msgs = [
    msg({ id: "a" }),
    msg({ id: "o1", outgoing: true, react: { emoji: "👍", on: "a" } }),
    msg({ id: "o2", outgoing: true, react: { emoji: "😂", on: "a" } }),
  ];
  const r = gather(msgs).on.get("a");
  assert.deepEqual(tapPlan(r, "😂"), { remove: ["o1", "o2"] });
  assert.deepEqual(tapPlan(r, "👍"), { send: "👍" });
  assert.deepEqual(tapPlan(undefined, "👍"), { send: "👍" });
});

test("the chat list says what a reaction is", () => {
  assert.equal(reactionPreview(msg({ react: { emoji: "👍", to: "Ship it?" } })), "Reacted 👍 to “Ship it?”");
  assert.equal(reactionPreview(msg({ react: { emoji: "👀" } })), "Reacted 👀");
  assert.equal(reactionPreview(msg({ body: "hi" })), null);
});
