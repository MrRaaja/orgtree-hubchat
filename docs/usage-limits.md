# Claude usage limits in Hubchat

Hubchat shows how much of your Claude plan's limits is used, live, the way the VS Code extension
and Claude Code's `/usage` do: the 5-hour limit, the weekly limit (all models) and any per-model
weekly limit (Fable), each with its reset time.

Decided: user 2026-12-04 10:24Z ("A ok, B use the private endpoint").

## How the numbers travel

```
Claude Code (statusLine) ──> claude_usage.py ──> hub profile "about" of the identity claude-usage
                                                         │ roster
                                                         ▼
                              every Hubchat: title-bar pill, Settings › Claude usage
```

1. `tools/claude-usage/claude_usage.py statusline` is the Claude Code status-line command. Each
   time any session's status line runs (every reply, and at each window's reset) it prints a short
   line (`5h 23% · wk 79% · Fable 72%`), keeps the status-line `rate_limits` as a fallback, and at
   most every 10 minutes starts `claude_usage.py publish` in the background.
2. `publish` reads the limits, builds the about line and, when it changed (or every 30 minutes, so
   Hubchat can tell the numbers are fresh), sets it with `POST /api/profile {about}` as the hub
   identity `claude-usage` (registered once through hubtool; its secret stays in hubtool's store).
3. The roster carries the about line to every Hubchat (desktop, Android, web). `src/lib/usage.ts`
   reads it; a stock Hubchat just shows a contact with a readable about line. No messages are sent.

## Sources

- **The usage endpoint** (`GET https://api.anthropic.com/api/oauth/usage`, the one `/usage` and the
  VS Code extension read), with Claude Code's own login token from `~/.claude/.credentials.json`.
  It is not a documented API; it is used with the user's permission because it alone has the
  per-model weekly (Fable) limit. Its `limits` list gives `weekly_all`, `weekly_scoped` (with the
  model's name) and the session window. The token is only read: never refreshed, written, printed,
  logged or sent anywhere but api.anthropic.com. An expired token skips the endpoint (Claude Code
  refreshes it).
- **The status-line JSON** (documented: code.claude.com/docs/en/statusline): `rate_limits.five_hour`
  and `rate_limits.seven_day`, `{used_percentage 0-100, resets_at epoch s}`. Used when the endpoint
  can't be read; it has no per-model limit.

## The about line

```
Claude usage · 5h 23% · week 79% · Fable 72% [hcu1 t:1796380019 s:23:1796397000 w:79.2:1796461200 m.Fable:72.2:1796461200]
```

The tag ends the line. `t:` is when the numbers were read (epoch s). Each limit is
`key:percent:resets_at` (epoch s, `0` unknown): `s` 5-hour, `w` weekly (all models), `m.<Model>`
that model's weekly (spaces as `_`). Unknown keys and broken parts are skipped; a repeated key keeps
the first. Hubchat reads only contacts named exactly `claude-usage`; with several, the newest `t:`
wins.

## In Hubchat

- **Desktop title bar**: a pill `5h 23% · Wk 79% · Fable 72%` with a tiny bar per limit, coloured
  by the fullest limit (80% warn, 100% full; theme tokens `--sky`, `--warn`, `--bad`). Hover lists
  each limit and its reset; a click opens Settings › Claude usage. It is a no-drag island (see the
  title-bar entry in AGENTS.md). Hidden when there are no numbers.
- **Settings › Claude usage** (desktop and Android): one bar per limit, "N% used", "resets Sat
  11:00 · in 1d 2h", and when the numbers were read. The Android settings list row sums them.
- A window whose reset time has passed is not shown (its numbers are from before the reset). After
  45 minutes without a publish the pill dims and Settings says no Claude Code session is running.
- **New session picker**: `UsageBars compact` is made for it; the picker lives on the
  agent-pictures branch and gets the meter once that is merged.

## Setting it up

In `~/.claude/settings.json` on the PC that runs Claude Code:

```json
"statusLine": { "type": "command", "command": "python3 /path/to/hubchat/tools/claude-usage/claude_usage.py statusline" }
```

`claude_usage.py show` prints what would be sent; `publish` sends it now. Env `CLAUDE_USAGE_HUB`
picks the hub (default `http://127.0.0.1:7378`). State: `~/.cache/claude-usage/`.

## Tests

- `node --test tools/usage.test.ts`: parsing, choosing the contact, dropping reset windows, levels,
  wording, staleness.
- `python3 -m unittest discover -s tools/claude-usage`: the endpoint's and the status line's shapes
  to limits, the about line.
- `node tools/proof-usage.mjs <new dir under /mnt/c>`: the real App mounted (desktop and Android,
  dark and light): the pill, its colour and tooltip, no-drag, the bars and their values, the
  Android list row.
