// Markdown files sent as attachments (docs/md-viewer.md): which files open in the built-in viewer, and their
// bytes as text, cut at a size the viewer renders comfortably. Pure rules, no DOM: tools/mdfile.test.ts.

/** The most of a file the viewer renders; a bigger file shows its start and says so. */
export const MD_VIEW_MAX = 1024 * 1024;

/** A Markdown file by its name: .md, .markdown and their less common spellings, and `.md.txt` (a Markdown file
 *  some tools save as text). */
export const isMarkdownName = (name: string): boolean => /[^/\\]\.(md|markdown|mdown|mkd|mkdn|md\.txt)$/i.test(name.trim());

/** Offered View: a Markdown file whose bytes may still be had (an expired one keeps its plain file card). */
export const viewable = (a: { name: string; state: string }): boolean => isMarkdownName(a.name) && a.state !== "expired";

export interface MdText {
  /** The text the viewer shows: the whole file, or its first MD_VIEW_MAX bytes. */
  text: string;
  /** Cut short at MD_VIEW_MAX. */
  truncated: boolean;
  /** The file's whole size, in bytes. */
  bytes: number;
}

/** A file's bytes as text (UTF-8, a byte-order mark dropped, bytes that aren't UTF-8 shown as U+FFFD). Past `max`
 *  bytes it is cut at a character boundary, and at the last line break when one is near, so the last line shown
 *  is whole. */
export function decodeMd(buf: ArrayBuffer | Uint8Array, max = MD_VIEW_MAX): MdText {
  const all = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const truncated = all.length > max;
  let end = all.length;
  if (truncated) {
    end = max;
    // never inside a character: back off over UTF-8 continuation bytes to the byte that starts one
    while (end > 0 && (all[end]! & 0xc0) === 0x80) end--;
    // the last whole line, if one ends in the last 4 KB
    for (let i = end - 1; i >= Math.max(0, end - 4096); i--) if (all[i] === 0x0a) { end = i + 1; break; }
  }
  let text = new TextDecoder("utf-8").decode(all.subarray(0, end));
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return { text, truncated, bytes: all.length };
}
