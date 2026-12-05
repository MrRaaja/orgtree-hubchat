#!/usr/bin/env python3
"""claude_usage.py: publish this machine's Claude usage limits to the mail hub, for Hubchat's meter.

The numbers go into the about line of a dedicated hub identity, "claude-usage". Every Hubchat
(desktop, Android, web) gets roster changes live, so the meter updates with no message piling up.
A stock Hubchat just shows a contact with a readable about line. docs/usage-limits.md

Modes:
  claude_usage.py statusline   Claude Code statusLine command: reads the status-line JSON on stdin,
                               prints a short line ("5h 23% · wk 79% · Fable 72%"), keeps the JSON's
                               rate_limits as a fallback, and starts a publish at most every 10 minutes.
  claude_usage.py publish      Reads the limits and sets the about line when it changed.
  claude_usage.py show         Prints what publish would send, sends nothing.

Sources, in order:
  1. Claude Code's usage endpoint (GET /api/oauth/usage, the one /usage and the VS Code extension
     read) with Claude Code's own login token. It is not a documented API, used with the user's
     permission (2026-12-04) because it alone has the per-model (Fable) weekly limit. The token is
     read, never refreshed, written, printed or sent anywhere but api.anthropic.com.
  2. The documented status-line `rate_limits` (5-hour and 7-day only), kept by `statusline`.

About line: a readable part, then a tag Hubchat parses (src/lib/usage.ts):
  Claude usage · 5h 23% · week 79% · Fable 72% [hcu1 t:1796379600 s:23:1796390000 w:79.2:1796461200 m.Fable:72.2:1796461200]
  t: when read (epoch s); s: 5-hour; w: weekly, all models; m.<model>: that model's weekly.
  Each is key:percent:resets_at (epoch s, 0 = unknown).
"""
import json, os, re, sqlite3, subprocess, sys, time, urllib.error, urllib.request
from datetime import datetime

NAME = "claude-usage"
HUB = os.environ.get("CLAUDE_USAGE_HUB", "http://127.0.0.1:7378")
HOME = os.path.expanduser("~")
CREDS = os.path.join(HOME, ".claude", ".credentials.json")
STATE = os.path.join(HOME, ".cache", "claude-usage")
HUBTOOL = os.path.join(HOME, ".orgtree", "hubtool", "hubtool.py")
CLIENTS = os.path.join(HOME, ".orgtree", "hub-clients", "clients.sqlite3")
EVERY = 600  # seconds between publishes started by the status line (user 2026-12-04 13:31Z: every 10 min)
TAG = "hcu1"


def iso_epoch(s):
    """ISO time ("2026-12-05T09:00:00.16+00:00") -> epoch seconds, 0 when missing or bad."""
    if not s:
        return 0
    try:
        return round(datetime.fromisoformat(str(s).replace("Z", "+00:00")).timestamp())
    except ValueError:
        return 0


def pct(x):
    return round(float(x), 1)


def from_endpoint(d):
    """The usage endpoint's answer -> [(key, percent, resets_at)]. Reads its `limits` list, and the
    older five_hour / seven_day fields for what the list does not carry."""
    out = {}
    for l in d.get("limits") or []:
        p = l.get("percent_precise", l.get("percent"))
        if p is None:
            continue
        kind, scope = l.get("kind") or "", l.get("scope") or {}
        model = ((scope.get("model") or {}).get("display_name") or "").strip()
        if kind == "weekly_all":
            key = "w"
        elif kind == "weekly_scoped" and model:
            key = "m." + re.sub(r"[^A-Za-z0-9 ._-]", "", model).replace(" ", "_")
        elif l.get("group") == "session" or kind.startswith("session") or kind.startswith("five_hour"):
            key = "s"
        else:
            continue
        out.setdefault(key, (key, pct(p), iso_epoch(l.get("resets_at"))))
    for key, field in (("s", "five_hour"), ("w", "seven_day")):
        w = d.get(field)
        if key not in out and isinstance(w, dict) and w.get("utilization") is not None:
            out[key] = (key, pct(w.get("utilization_precise", w["utilization"])), iso_epoch(w.get("resets_at")))
    order = {"s": 0, "w": 1}
    return sorted(out.values(), key=lambda e: (order.get(e[0], 2), e[0]))


def from_statusline(rl, now):
    """Status-line rate_limits -> [(key, percent, resets_at)], dropping windows already reset."""
    out = []
    for key, field in (("s", "five_hour"), ("w", "seven_day")):
        w = (rl or {}).get(field)
        if isinstance(w, dict) and w.get("used_percentage") is not None:
            r = int(w.get("resets_at") or 0)
            if r == 0 or r > now:
                out.append((key, pct(w["used_percentage"]), r))
    return out


def label(key):
    return {"s": "5h", "w": "week"}.get(key) or key[2:].replace("_", " ")


def about_line(limits, now):
    """The about line for these limits ("" for none)."""
    if not limits:
        return ""
    show = " · ".join(f"{label(k)} {round(p)}%" for k, p, _ in limits)
    tag = " ".join([f"t:{int(now)}"] + [f"{k}:{p:g}:{int(r)}" for k, p, r in limits])
    return f"Claude usage · {show} [{TAG} {tag}]"


def short_line(limits):
    names = {"s": "5h", "w": "wk"}
    return " · ".join(f"{names.get(k) or label(k)} {round(p)}%" for k, p, _ in limits)


def read_endpoint():
    """The usage endpoint's limits, or None (no login, expired token, offline, refused)."""
    try:
        o = json.load(open(CREDS))["claudeAiOauth"]
        tok, exp = o["accessToken"], int(o.get("expiresAt") or 0)
    except (OSError, ValueError, KeyError, TypeError):
        return None
    if exp and exp / 1000 < time.time() + 30:
        return None  # Claude Code refreshes it; never here
    req = urllib.request.Request("https://api.anthropic.com/api/oauth/usage", headers={
        "Authorization": "Bearer " + tok, "anthropic-beta": "oauth-2025-04-20", "User-Agent": "hubchat-usage"})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return from_endpoint(json.load(r))
    except (urllib.error.URLError, OSError, ValueError):
        return None


def kept_statusline(now):
    try:
        return from_statusline(json.load(open(os.path.join(STATE, "statusline.json"))), now)
    except (OSError, ValueError):
        return []


def identity():
    """(slug, secret) of the claude-usage identity, registering it once."""
    def look():
        try:
            return sqlite3.connect(CLIENTS).execute(
                "select slug, uid from identities where name=? order by created_at desc limit 1", (NAME,)).fetchone()
        except sqlite3.Error:
            return None
    row = look()
    if not row or not row[0]:
        subprocess.run([sys.executable, HUBTOOL, "register", NAME], capture_output=True, timeout=30)
        row = look()
    return row if row and row[0] else None


def set_about(about):
    ident = identity()
    if not ident:
        return False
    slug, secret = ident
    req = urllib.request.Request(HUB + "/api/profile", method="POST",
                                 data=json.dumps({"about": about, "about_at": int(time.time() * 1000)}).encode(),
                                 headers={"Content-Type": "application/json", "X-Org-Auth": f"{slug}:{secret}"})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return 200 <= r.status < 300
    except (urllib.error.URLError, OSError):
        return False


def current(now):
    got = read_endpoint()
    return got if got else kept_statusline(now)


def same(a, b):
    """Two about lines say the same (ignoring when they were read)."""
    strip = lambda s: re.sub(r"\bt:\d+ ?", "", s or "")
    return strip(a) == strip(b)


def publish(limits, now):
    about = about_line(limits, now)
    if not about:
        return
    os.makedirs(STATE, exist_ok=True)
    last = os.path.join(STATE, "published")
    try:
        prev = open(last).read()
        age = now - os.path.getmtime(last)
    except OSError:
        prev, age = "", 1e9
    # unchanged numbers are sent again every 30 minutes, so Hubchat can tell they are fresh
    if same(prev, about) and age < 1800:
        return
    if set_about(about):
        open(last, "w").write(about)


def statusline():
    now = time.time()
    try:
        d = json.load(sys.stdin)
    except ValueError:
        d = {}
    os.makedirs(STATE, exist_ok=True)
    if d.get("rate_limits"):
        with open(os.path.join(STATE, "statusline.json"), "w") as f:
            json.dump(d["rate_limits"], f)
    try:
        f = os.path.join(STATE, "shown.json")
        shown = json.load(open(f)) if now - os.path.getmtime(f) < 1800 else []
    except (OSError, ValueError):
        shown = []
    print(short_line([tuple(x) for x in shown] or from_statusline(d.get("rate_limits"), now)))
    stamp = os.path.join(STATE, "started")
    try:
        if now - os.path.getmtime(stamp) < EVERY:
            return
    except OSError:
        pass
    open(stamp, "w").close()
    subprocess.Popen([sys.executable, os.path.abspath(__file__), "publish"], stdin=subprocess.DEVNULL,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def main(argv):
    mode = argv[1] if len(argv) > 1 else ""
    if mode == "statusline":
        statusline()
    elif mode == "publish":
        now = time.time()
        limits = current(now)
        publish(limits, now)
        try:  # what the status line shows next time
            with open(os.path.join(STATE, "shown.json"), "w") as f:
                json.dump(limits, f)
        except OSError:
            pass
    elif mode == "show":
        print(about_line(current(time.time()), time.time()) or "(no limits to show)")
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
