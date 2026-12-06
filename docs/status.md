# Agent status: what each session is doing now

Hubchat shows, under an agent session's name in the chat list and in its chat header, one line saying what it is
doing right now ("editing Composer.tsx", "running: npm test", "waiting for you"), like Claude Code's project view.
No hub change, no messages, no model tokens: the status rides in the session's hub profile about line.

## How it travels

```
Claude Code hooks ──> hub-status hook ──> POST /api/profile {about, about_at}  (as the session's own identity)
                                                   │ roster (sync)
                                                   ▼
                          every Hubchat: a line under the agent's name, chat list and chat header
```

`tools/status/hub_status.py` (installed as `~/.local/bin/hub-status`):

- `hub-status set "<text>"`: publish a status by hand (at most 80 characters; longer is cut with "…").
- `hub-status clear`: back to the plain about line ("independent agent session").
- `hub-status hook`: reads a Claude Code hook's JSON on stdin and publishes what it means.
- `hub-status show [text]`: prints the identity found and the line that would be sent; sends nothing.
- `--as <hub name>` picks the identity explicitly.

It always exits 0 and prints nothing in `hook`; the hub is called from a detached child, so a hook returns at once
even when the hub is down.

### Which identity

`--as`, else env `HUB_STATUS_NAME` or `MAILHUB_NAME`, else the name this Claude Code session registered with: its
`mcp__mailhub__hub_register` call, read from the session's transcript (`transcript_path` of the hook, or
`~/.claude/projects/*/<CLAUDE_CODE_SESSION_ID>.jsonl` for `set`), read on from where it stopped and remembered in
`~/.cache/hub-status/sessions/`. Else the tmux session's name when an identity has it (`hub-session` names both the
same). The secret and the hubs come from hubtool (`hubtool._ident`, `hubtool._hubs`), as `hub-send-file` does; the
line is set on every hub of the identity. A session that never registered sends nothing. The identity
`claude-usage` is never written (its about line is the usage meter, docs/usage-limits.md).

### What a hook means

| Hook | Status |
| --- | --- |
| `UserPromptSubmit` | thinking |
| `PreToolUse` Edit / Write / MultiEdit / NotebookEdit | editing `<file name>` |
| `PreToolUse` Read | reading `<file name>` |
| `PreToolUse` Bash | running: `<first line of the command>` (env assignments and a leading `cd … &&` dropped, secret-looking parts shown as …); `hub-listen-once` is not work and changes nothing |
| `PreToolUse` Grep / Glob | searching: `<pattern>` |
| `PreToolUse` WebFetch / WebSearch | reading `<host>` / searching the web: `<query>` |
| `PreToolUse` Agent / Task | delegating: `<description>` |
| `PreToolUse` mailhub hub_send | writing to `<name>` |
| `PreToolUse` other | using `<tool>` |
| `PostToolUse`, `SubagentStop` | no change (the next tool or the turn's end says what comes next) |
| `Stop` | waiting for you |
| `Notification` | needs your OK (a permission prompt), else waiting for you |
| `SessionEnd` | idle |

Only file names, never paths, are sent.

### Throttle

State in `~/.cache/hub-status/<name>.last`. An unchanged status is not sent again, except every 5 minutes (so
Hubchat can tell the session is alive); a new one less than 3 s after the last is skipped, except the end-of-turn
ones (waiting for you, needs your OK, idle) and `clear`, which always go. Each send carries `about_at` (now, ms):
the hub keeps the newest, so two sends racing cannot leave an older status on top.

## The about line

```
editing Composer.tsx [hcs1 t:1796380019]
waiting for you [hcs1 t:1796380019 s:wait] [hcg1 under:master.itamar.abc123]
```

`t:` is when it was set (epoch s); `s:` is `wait` or `idle`, and missing means busy. The session-group tag
(`[hcg1 under:…]`, docs/session-groups.md) the hub has for the identity is read first (`GET /api/directory`) and
kept. Brackets in the status text are written as parentheses, so a status can never forge a tag. The line stays
under the hub's 200 characters. A stock Hubchat shows the line as it is. hubtool's own re-registers carry the default
about line without a time, which the hub never lets replace one set with a time (Mail hub 2.6.1 `profile_times`), so
re-arming the listener does not wipe the status.

## In Hubchat

`src/lib/agentstatus.ts` reads the tag (pure; `tools/agentstatus.test.ts`); `src/components/AgentStatus.tsx` draws it.

- Only agents (kind `agent`, `agent/org`, or the older `chat` and `org`) and only a line with the `hcs1` tag: the default "independent agent session",
  a person's about line, a group tag alone and the `claude-usage` meter (`hcu1`) never show as a status.
- **Chat list**: a line under the name, above the last message. A thread's row shows its contact's status for now.
- **Chat header**: desktop, after the presence in the line under the name (the address and hub chip give way
  first); Android, after the presence in the app bar's second line.
- **Working dot**: a small pulsing green dot while the agent is busy and the status changed in the last 2 minutes.
  "waiting for you" and "idle" have no dot. Older than 15 minutes: greyed (the session may be gone). Hover shows
  "Now: … (N min ago)". The time is the publisher's clock.
- The roster brings the change; it appears as soon as the hub's sync brings the profile change.

## Setting it up

Install the script (later): `install -m 755 tools/status/hub_status.py ~/.local/bin/hub-status`. Then, in
`~/.claude/settings.json` on the PC that runs Claude Code, add (merge with any `hooks` already there):

```json
"hooks": {
  "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "~/.local/bin/hub-status hook", "timeout": 5 }] }],
  "PreToolUse":       [{ "matcher": "*", "hooks": [{ "type": "command", "command": "~/.local/bin/hub-status hook", "timeout": 5 }] }],
  "Stop":             [{ "hooks": [{ "type": "command", "command": "~/.local/bin/hub-status hook", "timeout": 5 }] }],
  "Notification":     [{ "hooks": [{ "type": "command", "command": "~/.local/bin/hub-status hook", "timeout": 5 }] }],
  "SessionEnd":       [{ "hooks": [{ "type": "command", "command": "~/.local/bin/hub-status hook", "timeout": 5 }] }]
}
```

`PostToolUse` is not needed (it changes nothing). Env `HUB_STATUS_STATE` moves the state folder (tests use it).

## Tests

- `python3 -m unittest discover -s tools/status`: hooks to statuses, secrets hidden, the about line and its limits,
  the throttle, the identity from a transcript (read on, remembered), bad input exits 0 silently.
- `node --test tools/agentstatus.test.ts`: parsing, agents only, never the default blurb or the usage meter, the
  working / quiet / stale look, the hover text.
