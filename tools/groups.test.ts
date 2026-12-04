//   node --test tools/groups.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { mainOf, merged } from "../src/lib/groups.ts";

const a = (name: string, blurb = "") => ({ peer: name + ".u.1", name, blurb });
const of = (m: Map<string, string>) => Object.fromEntries([...m].map(([k, v]) => [k.split(".")[0], v.split(".")[0]]));
const list = [a("orgtree"), a("orgtree-ui"), a("chat-meter"), a("rich")];

test("by name, then dragged", () => {
  assert.deepEqual(of(mainOf(list, {})), { "orgtree-ui": "orgtree" });
  assert.deepEqual(of(mainOf(list, merged(list, {}, "rich.u.1", "orgtree-ui.u.1"))), { "orgtree-ui": "orgtree", rich: "orgtree" });
});
test("a main agent takes its sessions along", () => {
  assert.deepEqual(of(mainOf(list, merged(list, {}, "orgtree.u.1", "rich.u.1"))), { orgtree: "rich", "orgtree-ui": "rich" });
});
test("a main agent dropped on its own session swaps them", () => {
  assert.deepEqual(of(mainOf(list, merged(list, {}, "orgtree.u.1", "orgtree-ui.u.1"))), { orgtree: "orgtree-ui" });
});
test("the agent's own tag, overridden by the user's choice", () => {
  const l = [a("orgtree"), a("rich", "x [hcg1 under:orgtree.u.1]")];
  assert.deepEqual(of(mainOf(l, {})), { rich: "orgtree" });
  assert.deepEqual(of(mainOf(l, { "rich.u.1": "-" })), {});
});
test("a loop hides nobody", () => {
  const l = [a("x", "[hcg1 under:y.u.1]"), a("y", "[hcg1 under:x.u.1]")];
  assert.equal(mainOf(l, {}).size, 0);
});
