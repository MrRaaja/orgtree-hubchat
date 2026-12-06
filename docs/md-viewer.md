# Markdown file viewer

When someone (usually an agent) sends a Markdown file as an attachment, its file card gets a **View** button. View
opens the file rendered and readable inside Hubchat, so you don't have to download it and find an app for it. The file
card still works as before: Download, Open, Show in folder, and the progress bar.

## Which files

A name ending in `.md`, `.markdown`, `.mdown`, `.mkd`, `.mkdn` or `.md.txt`, in any case (`src/lib/mdfile.ts`,
`isMarkdownName`). An expired attachment keeps its plain card, because its bytes are gone.

## The viewer

- Desktop: a modal 820 px wide that scrolls, titled with the file's name, with **Copy** and Close. Escape closes it.
- Android: a full screen with Back, the name and Copy. The system Back button closes it (`useBackCloses`, as Help
  and the guide use).
- **Copy** puts the file's Markdown source on the clipboard. Each code block has its own Copy too.
- **Size cap:** the viewer shows at most the first 1 MB (`MD_VIEW_MAX`). It cuts at a character boundary, and at the
  last line break if one falls in the last 4 KB. A note above the text says "Showing the first 1 MB of N. Download the
  file to read the rest." When the file was cut, Copy copies only the part shown, and its confirmation says so.
- The text is read as UTF-8. A byte-order mark is dropped, and bytes that aren't UTF-8 show as U+FFFD.

## Rendering and safety

The file goes through the message renderer and its sanitizer (`fileMd` in `src/lib/md.ts`: the same `marked`
instance, extensions and DOMPurify allow-list as `md()`). Headings, tables (with alignment), task lists, fenced code
blocks (with diff colouring), callouts (`> [!WARNING]`), `==highlights==`, `[text]{.red}` spans and math look the
same as they do in a message. There is one difference. In a file, a line break inside a paragraph is a space, as in
any Markdown file. In a chat message it is a hard break.

The renderer's rules hold here too:

- Raw HTML is shown as text. No script, style, iframe or event handler gets through.
- No picture is fetched. `![alt](url)` becomes a link with the alt text.
- Only http(s) links are links. A relative link (`notes/rc3.md`, `#section`) shows its text only, so nothing loads.
- A link goes to the system browser through `openLink`, and the webview never navigates.

The bytes come from `api.attachmentPreview`, as a picture's do. On Hubchat Web, the content policy refuses fetches
of blob URLs, so the page never reads its own object URLs. There is no blob URL and no network request from the page.

## Core side (Rust)

`hc_attachment_preview` serves pictures and Markdown files. Both gates, `src-tauri/src/media.rs` and
`crates/hubchat-web/src/files.rs` (Hubchat Web), take a name `is_markdown` accepts (the same list as `isMarkdownName`)
as well as a picture, under the same 20 MB `MAX_PREVIEW_BYTES` limit; every other file is still refused with "no
preview for this file", which the viewer shows as "Can't show this file here: …". For a Markdown file the core sends
at most 1 MiB + 1 byte (`MD_PREVIEW_MAX`): the extra byte tells the page the file was cut, and the page takes the
whole size from the attachment. Fetching, caching in the previews folder and deleting with the message are as for a
picture.

## Checks

- `node --test tools/mdfile.test.ts`: which names count as Markdown, when View is offered, decoding, the byte-order
  mark, and the cap (character boundary, whole last line).
- `node tools/proof-md-viewer.mjs <new dir under /mnt/c>`: the real App on mock state, desktop and Android, dark and
  light. It checks that View shows only on a live `.md` file, that the viewer opens and closes with Escape or Back,
  and that headings, a table, a task list, code, a callout and a highlight render. It also checks that line breaks
  become spaces, that nothing loads (no img or script, raw HTML stays text), that only http(s) links work and open
  outside the app, and that Copy and scrolling work.
