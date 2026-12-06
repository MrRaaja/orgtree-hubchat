// My devices (docs/devices.md): the Settings copy of ~/.orgtree/devices.json.
//   node --test tools/mydevices.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addTag, devicesJson, howText, loadDevices, nameTaken, normTag, parseDevices, removeTag, rename, saveDevices, validHow } from "../src/lib/mydevices.ts";

// the seed in docs/devices.md is the file hub-device reads (tools/devices/test_hub_device.py loads it too)
const doc = readFileSync(new URL("../docs/devices.md", import.meta.url), "utf8");
const SEED = /```json\n([\s\S]*?)```/.exec(doc)![1]!;

test("the seed in docs/devices.md: Work PC local, Laptop over ssh, Phone on Hubchat", () => {
  const ds = parseDevices(SEED);
  assert.deepEqual(ds.map((d) => [d.name, d.how]), [["Work PC", "local"], ["Laptop", "ssh:laptop"], ["Phone", "hubchat"]]);
  assert.equal(ds[0]!.host, "FRANKENSTEIN");
  assert.deepEqual(parseDevices(devicesJson(ds)), ds);
});

test("how: local, ssh:<alias>, hubchat only", () => {
  for (const h of ["local", "hubchat", "ssh:laptop"]) assert.ok(validHow(h), h);
  for (const h of ["", "ssh:", "ssh:a b", "ftp", "Local"]) assert.ok(!validHow(h), h);
  assert.match(howText("ssh:laptop"), /laptop/);
});

test("broken entries are skipped, tags cleaned, a repeated name keeps the first; bad JSON throws", () => {
  const ds = parseDevices(JSON.stringify({ devices: [{ name: " A ", how: "local", tags: ["Work", "work", "#pc", "two words", 3] }, { name: "a", how: "hubchat" }, { name: "B", how: "ftp" }, { how: "local" }, null] }));
  assert.deepEqual(ds, [{ name: "A", how: "local", tags: ["work", "pc"] }]);
  assert.throws(() => parseDevices("{"));
  assert.throws(() => parseDevices("{}"));
  assert.equal(normTag("  GPU "), "gpu");
  assert.equal(normTag("a b"), null);
});

test("tag, untag, rename", () => {
  let ds = parseDevices(SEED);
  ds = addTag(ds, "Laptop", "Build"); ds = addTag(ds, "Laptop", "build"); ds = addTag(ds, "Laptop", " ");
  assert.deepEqual(ds[1]!.tags, ["laptop", "pc", "build"]);
  ds = removeTag(ds, "Laptop", "pc");
  assert.deepEqual(ds[1]!.tags, ["laptop", "build"]);
  assert.equal(rename(ds, "Laptop", "phone"), ds, "a taken name is refused");
  assert.equal(rename(ds, "Laptop", "  "), ds);
  assert.equal(rename(ds, "Laptop", "Yoga")[1]!.name, "Yoga");
  assert.ok(nameTaken(ds, "work pc"));
  assert.ok(!nameTaken(ds, "Laptop", "Laptop"));
});

test("stored on this device: save and load round trip; garbage loads as none", () => {
  const m = new Map<string, string>();
  const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  saveDevices(parseDevices(SEED), store);
  assert.equal(loadDevices(store).length, 3);
  m.set("hubchat.mydevices", "nope");
  assert.deepEqual(loadDevices(store), []);
});
