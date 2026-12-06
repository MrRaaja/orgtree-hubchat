// Markdown files sent as attachments (docs/md-viewer.md): which files the viewer opens, and their bytes as text with
// the size cap. Pure rules, no DOM; the rendering is the message renderer's (md.ts fileMd), proved by
// tools/proof-md-viewer.mjs.
//   node --test tools/mdfile.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeMd, isMarkdownName, MD_VIEW_MAX, viewable } from "../src/lib/mdfile.ts";

test("Markdown files by name, any case", () => {
  for (const n of ["notes.md", "README.MD", "plan.markdown", "a.mdown", "b.mkd", "c.mkdn", "export.md.txt", " spaced.md "])
    assert.ok(isMarkdownName(n), n);
  for (const n of ["notes.txt", "md", ".md", "x.md.zip", "x.mdx", "image.png", "dir/.md", "notes.md.pdf"])
    assert.ok(!isMarkdownName(n), n);
});

test("View is offered until the file has expired", () => {
  assert.ok(viewable({ name: "a.md", state: "remote" }));
  assert.ok(viewable({ name: "a.md", state: "saved" }));
  assert.ok(!viewable({ name: "a.md", state: "expired" }));
  assert.ok(!viewable({ name: "a.pdf", state: "saved" }));
});

const enc = (s: string) => new TextEncoder().encode(s);

test("a small file is all of it, UTF-8, without its byte-order mark", () => {
  assert.deepEqual(decodeMd(enc("﻿# שלום\nhé")), { text: "# שלום\nhé", truncated: false, bytes: enc("﻿# שלום\nhé").length });
  assert.equal(decodeMd(enc("abc").buffer as ArrayBuffer).text, "abc");
  assert.equal(decodeMd(new Uint8Array([0x61, 0xff, 0x62])).text, "a�b");
});

test("past the cap: cut, flagged, never inside a character", () => {
  // "é" is two bytes: a cap of 2 falls inside the second one
  const d = decodeMd(enc("aéé"), 2);
  assert.deepEqual(d, { text: "a", truncated: true, bytes: 5 });
  assert.equal(decodeMd(enc("aéé"), 3).text, "aé");
  assert.ok(!decodeMd(enc("abc"), 3).truncated);
});

test("past the cap: the last line shown is whole when a line break is near", () => {
  const line = "x".repeat(99) + "\n";
  const big = enc(line.repeat(20000)); // ~2 MB
  const d = decodeMd(big);
  assert.ok(d.truncated);
  assert.equal(d.bytes, big.length);
  assert.ok(d.text.endsWith("\n"));
  assert.ok(enc(d.text).length <= MD_VIEW_MAX && enc(d.text).length > MD_VIEW_MAX - 4096);
  // one huge line: cut at the cap itself
  assert.equal(decodeMd(enc("y".repeat(10000)), 5000).text.length, 5000);
});
