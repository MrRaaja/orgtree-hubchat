#!/usr/bin/env python3
"""hub-status: an agent session says what it is doing now, in the about line of its hub profile. docs/status.md

  hub-status set "<text>" [--as <hub name>]   publish a one-line status (at most 80 characters)
  hub-status clear [--as <hub name>]          back to the plain about line
  hub-status hook                             read a Claude Code hook's JSON on stdin and publish what it means
  hub-status show                             print the about line `hook`/`set` would send (nothing is sent)

The about line: "<status> [hcs1 t:<epoch s> s:<busy|wait|idle>]", plus the session-group tag ([hcg1 ...],
tools/session-group/hub_group.py) when the hub has one for us. Hubchat reads the tag (src/lib/agentstatus.ts);
a stock Hubchat shows the line as it is. Nothing is sent as a message, no model is called.

Which identity: --as, else env HUB_STATUS_NAME or MAILHUB_NAME, else the name this Claude Code session registered
with (its mcp__mailhub__hub_register call, read from the session's transcript once and remembered), else the tmux
session's name when an identity has it (hub-session names both the same). None found: nothing is sent.

Never fails loudly and never blocks: it always exits 0, and the hub is called from a detached child.
Throttle: an unchanged status is not sent again (except every 5 minutes, so Hubchat can tell it is fresh), and a new
one less than 3 s after the last is skipped, except the end-of-turn ones (waiting for you, idle) and clear.
"""
import glob, json, os, re, sqlite3, subprocess, sys, time, urllib.parse, urllib.request

HOME = os.path.expanduser("~")
CLIENTS = os.path.join(HOME, ".orgtree", "hub-clients", "clients.sqlite3")
HUBTOOL_DIR = os.path.join(HOME, ".orgtree", "hubtool")
STATE = os.environ.get("HUB_STATUS_STATE") or os.path.join(HOME, ".cache", "hub-status")
PROJECTS = os.path.join(HOME, ".claude", "projects")
BASE = "independent agent session"  # hubtool's own about line, put back by clear
NEVER = {"claude-usage"}            # its about line is the usage meter (docs/usage-limits.md)
MAX = 80
GAP = 3          # s: a new status sooner than this after the last is skipped
REFRESH = 300    # s: an unchanged status is sent again this often
TAG = "hcs1"
GROUP = re.compile(r"\[hcg1 [^\]]*\]")
REGISTER = re.compile(r'"name"\s*:\s*"mcp__mailhub__hub_register"\s*,\s*"input"\s*:\s*\{\s*"name"\s*:\s*"([^"]+)"')


# ---------------------------------------------------------------- what a hook means

def short(text, most=MAX):
    """One clean line: no control characters, no brackets (a tag is ours alone), at most `most` characters."""
    t = re.sub(r"\s+", " ", str(text or "")).strip()
    t = t.replace("[", "(").replace("]", ")")
    return t if len(t) <= most else t[:most - 1].rstrip() + "…"


def base(path):
    return os.path.basename(str(path or "").rstrip("/\\")) or str(path or "")


SECRETISH = re.compile(r"(?i)((?:token|secret|password|passwd|auth|key)\S*?[=:]\s*)\S+|[A-Za-z0-9_\-+/]{32,}")


def command_words(cmd):
    """A Bash command, shortened for the roster: its first line, env assignments dropped, secret-looking parts hidden."""
    line = str(cmd or "").strip().splitlines()[0] if str(cmd or "").strip() else ""
    line = re.sub(r"^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)+", "", line)
    line = re.sub(r"^cd \S+ && ", "", line)
    return SECRETISH.sub(lambda m: (m.group(1) or "") + "…", line)


def from_tool(name, inp):
    inp = inp if isinstance(inp, dict) else {}
    if name in ("Edit", "Write", "MultiEdit", "NotebookEdit"):
        return "editing " + base(inp.get("file_path") or inp.get("notebook_path"))
    if name == "Read":
        return "reading " + base(inp.get("file_path"))
    if name == "Bash":
        words = command_words(inp.get("command"))
        if "hub-listen-once" in words:
            return None  # arming the hub listener is not work; the turn's end says "waiting for you"
        return "running: " + words if words else "running a command"
    if name in ("Grep", "Glob"):
        return "searching: " + str(inp.get("pattern") or "")
    if name == "WebFetch":
        return "reading " + (urllib.parse.urlsplit(str(inp.get("url") or "")).hostname or "a web page")
    if name == "WebSearch":
        return "searching the web: " + str(inp.get("query") or "")
    if name in ("Agent", "Task"):
        return "delegating: " + str(inp.get("description") or inp.get("subagent_type") or "a task")
    if name == "TodoWrite":
        return "planning"
    if name.startswith("mcp__mailhub__"):
        verb = name[len("mcp__mailhub__"):]
        if verb == "hub_send":
            return "writing to " + str(inp.get("to") or "someone").split(".")[0]
        if verb in ("hub_wait", "hub_fetch", "hub_register", "hub_unregister", "hub_list", "hub_hubs"):
            return None
        return "reading mail"
    if name.startswith("mcp__"):
        return "using " + name.split("__")[-1].replace("_", " ")
    return "using " + name if name else None


def from_hook(d):
    """A hook's JSON -> (status, state) to publish, or None to leave the status as it is."""
    ev = d.get("hook_event_name") or ""
    if ev == "UserPromptSubmit":
        return ("thinking", "busy")
    if ev == "PreToolUse":
        s = from_tool(str(d.get("tool_name") or ""), d.get("tool_input"))
        return (s, "busy") if s else None
    if ev == "Stop":
        return ("waiting for you", "wait")
    if ev == "Notification":
        msg = str(d.get("message") or "").lower()
        return ("needs your OK", "wait") if "permission" in msg else ("waiting for you", "wait")
    if ev == "SessionEnd":
        return ("idle", "idle")
    return None  # PostToolUse, SubagentStop, ...: the status stays (docs/status.md)


def about_line(text, state, now, group=""):
    """The about line for a status, within the hub's 200 characters."""
    tag = f"[{TAG} t:{int(now)}" + ("" if state == "busy" else f" s:{state}") + "]"
    tail = " " + tag + (" " + group if group else "")
    return short(text, min(MAX, 200 - len(tail))) + tail


def plain_line(group=""):
    return BASE + (" " + group if group else "")


# ---------------------------------------------------------------- who we are

def load(path):
    with open(path) as f:
        return json.load(f)


def save(path, value):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(value, f)


def norm(name):
    return re.sub(r"[^a-z0-9-]+", "-", str(name or "").strip().lower()).strip("-")


def known(name):
    try:
        return bool(name) and sqlite3.connect(CLIENTS).execute(
            "select 1 from identities where name=? and slug is not null", (name,)).fetchone() is not None
    except sqlite3.Error:
        return False


def registered_in(transcript, start=0):
    """(the last name the transcript registered with on the hub, or "", the offset read up to)."""
    try:
        with open(transcript, "rb") as f:
            f.seek(start)
            data = f.read()
    except OSError:
        return "", start
    end = data.rfind(b"\n") + 1  # a line still being written is read next time
    found = REGISTER.findall(data[:end].decode("utf-8", "replace"))
    return (norm(found[-1]) if found else ""), start + end


def transcript_of(session):
    hits = glob.glob(os.path.join(PROJECTS, "*", session + ".jsonl")) if session else []
    return max(hits, key=os.path.getmtime) if hits else ""


def session_name(session, transcript=""):
    """The hub name of a Claude Code session, from what it registered with; remembered per session."""
    if not re.fullmatch(r"[A-Za-z0-9_-]+", session or ""):
        return ""
    memo = os.path.join(STATE, "sessions", session + ".json")
    try:
        m = load(memo)
    except (OSError, ValueError):
        m = {}
    transcript = transcript or m.get("transcript") or transcript_of(session)
    if not transcript:
        return m.get("name", "")
    name, upto = registered_in(transcript, m.get("upto", 0) if m.get("transcript") == transcript else 0)
    name = name or m.get("name", "")
    if (name, upto, transcript) != (m.get("name", ""), m.get("upto"), m.get("transcript")):
        save(memo, {"name": name, "upto": upto, "transcript": transcript})
    return name


def tmux_name():
    if not os.environ.get("TMUX"):
        return ""
    try:
        out = subprocess.run(["tmux", "display-message", "-p", "#S"], capture_output=True, text=True, timeout=2)
        return norm(out.stdout)
    except (OSError, subprocess.SubprocessError):
        return ""


def identity_name(explicit="", session="", transcript=""):
    for name in (explicit, os.environ.get("HUB_STATUS_NAME"), os.environ.get("MAILHUB_NAME")):
        if name:
            return norm(name)
    name = session_name(session or os.environ.get("CLAUDE_CODE_SESSION_ID", ""), transcript)
    if name:
        return name
    name = tmux_name()
    return name if known(name) else ""


# ---------------------------------------------------------------- sending

def due(name, text, now, force):
    """Whether to send `text` now (the throttle), by what was last sent for this identity."""
    try:
        last = load(os.path.join(STATE, name + ".last"))
    except (OSError, ValueError):
        return True
    age = now - float(last.get("at", 0))
    if last.get("text") == text:
        return age >= REFRESH
    return force or age >= GAP


def remember(name, text, now):
    save(os.path.join(STATE, name + ".last"), {"text": text, "at": now})


def hub_targets(name):
    """[(hub url, slug, secret)] for a registered identity, by hubtool's own rules."""
    sys.path.insert(0, HUBTOOL_DIR)
    import hubtool  # noqa: E402  (only in the detached child: it is slow to import)
    d = hubtool._ident(name, mint=False)
    if not d.get("slug"):
        return []
    return [(h, d["slug"], d["uid"]) for h in hubtool._hubs(d)]


def call(url, auth, body=None, timeout=8):
    req = urllib.request.Request(url, method="POST" if body is not None else "GET",
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", "X-Org-Auth": auth})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode() or "{}")


def group_tag(hub, slug, auth):
    """The session-group tag our about line has on this hub now, kept across status changes."""
    try:
        q = urllib.parse.urlencode({"q": slug, "limit": 5})
        for e in call(f"{hub}/api/directory?{q}", auth).get("entries") or []:
            if e.get("slug") == slug:
                m = GROUP.search(e.get("blurb") or "")
                return m.group(0) if m else ""
    except Exception:  # noqa: BLE001 - a hub that cannot say keeps no tag
        pass
    return ""


def send(name, text, state, now):
    """Set the about line on every hub of the identity (text None: the plain line). Runs in the detached child."""
    for hub, slug, secret in hub_targets(name):
        auth = f"{slug}:{secret}"
        group = group_tag(hub, slug, auth)
        about = plain_line(group) if text is None else about_line(text, state, now, group)
        try:
            call(hub + "/api/profile", auth, {"about": about, "about_at": int(now * 1000)})
        except Exception:  # noqa: BLE001
            pass


def detach(fn, *args):
    """Run fn(*args) in a child that outlives us and holds none of our pipes, so the hook returns at once."""
    try:
        pid = os.fork()
    except (AttributeError, OSError):
        return fn(*args)
    if pid:
        return None
    try:
        os.setsid()
        null = os.open(os.devnull, os.O_RDWR)
        for fd in (0, 1, 2):
            os.dup2(null, fd)
        fn(*args)
    finally:
        os._exit(0)


def publish(name, text, state, force=False, now=None, sender=None):
    """Throttle, remember and send. Returns what was decided ("sent", "skipped", "no identity")."""
    now = time.time() if now is None else now
    if not name or name in NEVER:
        return "no identity"
    key = text if text is not None else "\0clear"
    if not due(name, key + "\0" + state, now, force):
        return "skipped"
    remember(name, key + "\0" + state, now)
    (sender or (lambda *a: detach(send, *a)))(name, text, state, now)
    return "sent"


# ---------------------------------------------------------------- command line

def main(argv):
    explicit = ""
    if "--as" in argv:
        i = argv.index("--as")
        explicit = argv[i + 1] if i + 1 < len(argv) else ""
        argv = argv[:i] + argv[i + 2:]
    verb = argv[0] if argv else ""
    if verb == "hook":
        d = json.loads(sys.stdin.read() or "{}")
        got = from_hook(d)
        if got:
            name = identity_name(explicit, str(d.get("session_id") or ""), str(d.get("transcript_path") or ""))
            publish(name, got[0], got[1], force=got[1] != "busy")
    elif verb == "set" and len(argv) > 1:
        publish(identity_name(explicit), " ".join(argv[1:]), "busy")
    elif verb == "clear":
        publish(identity_name(explicit), None, "idle", force=True)
    elif verb == "show":
        text = " ".join(argv[1:]) or "thinking"
        print(f"as {identity_name(explicit) or '(no identity found)'}: {about_line(short(text), 'busy', time.time())}")
    else:
        print(__doc__)


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except BaseException:  # noqa: BLE001 - a status must never break the session that runs it
        pass
    sys.exit(0)
