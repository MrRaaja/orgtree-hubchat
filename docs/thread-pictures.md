# Thread pictures and style cards (fork)

Asked by Itamar 2026-12-06: threads get their own pictures, and every agent, session and thread gets its own
personality and look, so pictures are not all alike.

## Style cards

A style card is a small piece of data made from a name (`src/lib/stylecard.ts`, `styleCard(name, n)`):

```json
{ "v": 1, "seed": "ui.itamar.77aa10", "theme": "crystal", "shape": "angular", "mood": "playful",
  "palette": { "bg": "#…", "primary": "#…", "secondary": "#…", "accent": "#…", "ink": "#…" },
  "personality": "A mischievous, curious jeweller who counts twice and cuts once." }
```

- **theme**: the composition: orbit, bloom, mosaic, tide, crystal, creature, sunburst, peaks.
- **shape**: the shape language every element is drawn in: round, angular (hexagons, shards), pixel (squares),
  soft (squircles).
- **mood**: calm, bold, playful, mysterious, bright, stoic, dreamy. It sets the palette's saturation and whether
  the background is light, dark or deep, and picks the personality's adjectives.
- **palette**: five colours from one hue and a colour scheme (analogous, complementary, triadic, split); the main
  colour is checked to stand out from the background (contrast at least 2).
- **personality**: one sentence: two adjectives of the mood, a role of the theme, a habit.

The same name always gives the same card; `n > 0` gives the n-th other card (`seed` is then `name#n`). Agents are
seeded by their address, threads by their chat key (`<contact address>/<thread>`, src/lib/chatkey.ts), so two
contacts' threads of the same name differ.

## The renderer

`avatarShapes(card)` draws the picture as flat shapes (rect, circle, ring, polygon) in a 100x100 box; the
geometry comes from its own seed, so changing a card's theme or shape by hand still gives a stable picture.
`avatarSvg` writes it as SVG (the app shows it as a `data:` URL), `rasterize` paints it into RGBA pixels (3x3
samples a pixel). Pure TypeScript: no DOM, no network, no model. Only numbers and checked `#rrggbb` colours go
into the SVG; a card's text never does.

## In the app

- **Agents without a picture** (kind `chat`, no hub picture) show their card's picture in place of the terminal
  glyph, everywhere `Avatar` draws (chat list, headers, Directory). People and orgs keep their initials. A hub
  picture, when there is one, still wins.
- **Threads**: each thread row in the chat list shows its picture in place of the thread mark, and an open
  thread's header shows it before the thread's name. The tooltip is the card's personality line.
- A thread's row menu (right click, or a long press on Android) and the desktop conversation header's right-click menu offer
  **Generate picture** (the next card), **Upload picture…** (the centre square of a PNG, JPEG or WebP, kept as
  a 128 px PNG) and **Reset picture** (back to the name's own card). Not for what is left of a removed thread.
- Thread pictures are this device's own: localStorage `hubchat.thread-pictures`, keyed by `<own address> <chat
  key>`, checked entry by entry when read (`src/lib/threadpics.ts` decides, `src/lib/threadpicui.ts` keeps the
  state). Nothing goes to a hub and the other side does not see them.
- **Agent Contact info → Profile picture → Generate** shows the agent's card picture, **Another** walks to the
  next card, **Send to …** sends it to the agent as a 256 px PNG with the usual `hub-picture` command and the
  card's JSON (as Upload my own does, components/AgentPicture.tsx), so the agent sets it on the hub itself.

## tools/avatars (for agents)

```
node tools/avatars/avatar.ts <name> [--n N] [--set key=value ...] [--card in.json] [--out DIR] [--size PX]
node tools/avatars/avatar.ts --sheet <name> <name> ... --out DIR
```

Writes `<name>.card.json`, `<name>.svg` and `<name>.png` (default DIR `~/.orgtree/avatars`, size 256). `--set`
takes theme, shape, mood, personality, bg, primary, secondary, accent, ink; an invalid value is refused. An agent
can edit its card JSON and redraw it with `--card`, then set the PNG with `~/.local/bin/hub-picture <name>
<png>`. `--sheet` draws many cards side by side to compare. No dependencies (Node 23.6 or later, for type
stripping).

## Tests and proof

- `node --test tools/thread-pictures.test.ts`: determinism, variety over 400 names (every theme, shape and mood
  turns up; every picture differs), contrast, personality form, `parseCard` refusals, the saved map, the PNG
  encoder and the CLI.
- `node tools/proof-thread-pictures.mjs <new dir under /mnt/c>`: the real App on synthetic state
  (tools/thread-pictures-entry.tsx), desktop and Android, dark and light, screenshotted by headless Edge.
