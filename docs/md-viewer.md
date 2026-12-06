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

## Needs a core change (Rust, not in this branch)

`hc_attachment_preview` serves only images today. Two gates refuse every other file with "no preview for this file",
and the viewer shows that refusal as "Can't show this file here: …":

- `src-tauri/src/media.rs`, `hc_attachment_preview`: `if !is_image(&a.name) || a.bytes > MAX_PREVIEW_BYTES`.
- `crates/hubchat-web/src/files.rs` (Hubchat Web): the same check.

For the viewer to work on desktop, Android and Web, both checks must also let Markdown names through, the same list
as `isMarkdownName`. The 20 MB `MAX_PREVIEW_BYTES` limit can stay, because the page cuts the text at 1 MB. Fetching,
caching in the previews folder and deleting with the message need no change. This change belongs to `core`. Until it
lands, View works only in the mock and the proof.

## Checks

- `node --test tools/mdfile.test.ts`: which names count as Markdown, when View is offered, decoding, the byte-order
  mark, and the cap (character boundary, whole last line).
- `node tools/proof-md-viewer.mjs <new dir under /mnt/c>`: the real App on mock state, desktop and Android, dark and
  light. It checks that View shows only on a live `.md` file, that the viewer opens and closes with Escape or Back,
  and that headings, a table, a task list, code, a callout and a highlight render. It also checks that line breaks
  become spaces, that nothing loads (no img or script, raw HTML stays text), that only http(s) links work and open
  outside the app, and that Copy and scrolling work.
