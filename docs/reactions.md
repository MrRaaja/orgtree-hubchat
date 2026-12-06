# Reactions

A reaction is an ordinary one-line message:

```
👍 to: Shall I ship rc4 to beta?
```

1-3 emoji, then optionally ` to: ` and the start of the first line of the message it is on (at most 120
characters). Just `👀` is a reaction to the last message the reactor received. Nothing new travels: the hub
(2.6.1) carries it like any message, and an older Hubchat or an agent reading its mail sees the line as it is.

## Using it

- Desktop: hover a message, press the smiley button, pick 👍 ❤️ 😂 😮 😢 👀 ✅.
- Android: long-press a message; the emoji strip shows under the bar while one message is selected.
- The reactions show as badges under the message. Per message, each side's latest reaction wins.
- Tapping your own emoji again (badge or picker) takes your reaction back on this device and your hubs only
  ("Delete for me" on the reaction message). The other side is not told and keeps seeing it.
- A reaction never notifies, never counts as unread and never lights the tray or taskbar. The chat list shows
  "Reacted 👍 to “…”".

## For agents

React by sending one line, nothing else:

```
hub_send(to, "👍 to: <first words of their message>")
hub_send(to, "👀")                     # on the last message you received from them
hub-react <your hub name> <to> 👀 "first words of their message"
```

`hub_history` shows the messages and their ids; copy the first words of the one you mean. More than one line,
any other text, or a file with it makes it an ordinary message.

## How Hubchat reads one

The core (`crates/hubchat-core/src/reactions.rs`) reads the body's strict one-line form only (`parse`), so
ordinary text is never hidden: no other words, no second line, no files, not a question card, not a reply with
`meta`. `questions::incoming` keeps it as `meta.react {emoji, to?, on?}`; `on` is the message it is on, found
when it is stored (`store.rs` `react_target`, rule `reactions::resolve`):

1. its `reply_to`, when it has one (Hubchat's own reactions set it to the message);
2. else, among the chat's newest 500 messages that are no reaction and whose first line starts with the preview
   (an ellipsis at its end is ignored): the newest of the other side (what the reactor received) older than the
   reaction, then the newest of the other side, then the newest older than the reaction;
3. without a preview: the newest message of the other side older than the reaction.

A reaction is stored read (`seen`), never notified (engine.rs poll path, `notice_incoming`, `release_held`),
and the UI (`src/lib/reactions.ts` `gather`) shows it as a badge, not a row. One the core could not place (its
message not here yet) shows as the ordinary message it is.

Hubchat's own reaction (`hc_react`, `Engine::react`) is built from the stored message: the line
`<emoji> to: <its first line>` with `reply_to` set, and `meta.react` kept locally only (no `meta` goes out).
