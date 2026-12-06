#!/usr/bin/env python3
"""hub-device: Itamar's devices, how to reach each, and tags to pick them by. docs/devices.md

  hub-device list                                   one line per device: name, how, tags
  hub-device show [<name-or-tag>]                   the file (or the matching devices) as JSON
  hub-device add <name> --how <local|ssh:<alias>|hubchat> [--tag t]... [--dir D] [--to peer]
  hub-device rename <name> <new name>
  hub-device tag <name> <tag>  /  hub-device untag <name> <tag>
  hub-device rm <name>
  hub-device install <name-or-tag> <file> [--yes]   DRY RUN unless --yes: prints what it would do

The file: ~/.orgtree/devices.json (env HUB_DEVICES_FILE or --file overrides). It is the source of truth for agents;
Hubchat's Settings › My devices keeps its own copy on each device (it can load this file).

install, by `how`:
  local       this PC (WSL; the Windows host through powershell.exe). A Windows installer (.exe NSIS, /S; .msi,
              /qn) is copied to %TEMP%, Hubchat is stopped, the installer runs silently, Hubchat is started again
              (C:\\Users\\itama\\hubchat-install\\install.ps1). --dir passes /D=<dir> to an NSIS setup.
  ssh:<alias> scp the file to <alias>:<stage dir> (default D:/hubchat-build), then over ssh the same PowerShell
              steps with /D=<dir> (default D:\\hubchat), relaunched through a one-shot scheduled task so it gets
              a desktop (D:\\hubchat-build\\lap2.ps1).
  hubchat     sends the file on the hub: ~/.local/bin/hub-send-file <from> <to> <file> -m "Install: <file>"
              (from: env HUB_DEVICE_FROM or "dev"; to: the device's "to", default itamar.409681). The phone
              installs it by hand.
A tag matching several devices installs on each, in file order. Without --yes nothing runs and nothing is copied.
"""
import argparse, base64, json, ntpath, os, shlex, subprocess, sys

DEFAULT_FILE = os.path.join(os.path.expanduser("~"), ".orgtree", "devices.json")
HOWS = ("local", "hubchat")  # plus ssh:<alias>
SSH_STAGE = "D:/hubchat-build"
SSH_DIR = "D:\\hubchat"
HUB_TO = "itamar.409681"
SEND_FILE = os.path.join(os.path.expanduser("~"), ".local", "bin", "hub-send-file")


class Fail(Exception):
    pass


# ---------------------------------------------------------------- the file

def path_of(arg=None):
    return arg or os.environ.get("HUB_DEVICES_FILE") or DEFAULT_FILE


def load(path):
    if not os.path.exists(path):
        return {"version": 1, "devices": []}
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    devs = data.get("devices")
    if not isinstance(devs, list):
        raise Fail(f"{path}: no \"devices\" list")
    for d in devs:
        check_how(d.get("how", ""))
        d["tags"] = norm_tags(d.get("tags", []))
    return data


def save(path, data):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp, path)


def check_how(how):
    if how in HOWS or (how.startswith("ssh:") and len(how) > 4 and " " not in how):
        return how
    raise Fail(f"how must be local, ssh:<alias> or hubchat (got {how!r})")


def norm_tag(t):
    t = t.strip().lower()
    if not t or any(c.isspace() for c in t):
        raise Fail(f"bad tag {t!r}: one word")
    return t


def norm_tags(tags):
    out = []
    for t in tags:
        t = norm_tag(t)
        if t not in out:
            out.append(t)
    return out


def find(data, name):
    for d in data["devices"]:
        if d["name"].lower() == name.lower():
            return d
    raise Fail(f"no device named {name!r}")


def pick(data, key):
    """A device by name, else every device with that tag (file order)."""
    k = key.lower()
    named = [d for d in data["devices"] if d["name"].lower() == k]
    if named:
        return named
    tagged = [d for d in data["devices"] if k in d.get("tags", [])]
    if not tagged:
        raise Fail(f"no device or tag {key!r}")
    return tagged


# ---------------------------------------------------------------- install plans

def ps_quote(s):
    return "'" + s.replace("'", "''") + "'"


def installer_args(file, inst_dir):
    ext = os.path.splitext(file)[1].lower()
    if ext == ".exe":
        return ["/S"] + (["/D=" + inst_dir] if inst_dir else [])
    if ext == ".msi":
        return None  # msiexec, below
    raise Fail(f"don't know how to install {os.path.basename(file)} on Windows (.exe NSIS setup or .msi)")


def ps_install(name, file_ps, inst_dir, relaunch, pre=()):
    """PowerShell: stop Hubchat, run the installer (file_ps: a PowerShell expression) silently, start Hubchat again."""
    ext = os.path.splitext(name)[1].lower()
    if ext == ".msi":
        run = f"$p = Start-Process msiexec.exe -ArgumentList '/i',('\"' + $f + '\"'),'/qn' -PassThru -Wait"
    else:
        args = ",".join(ps_quote(a) for a in installer_args(name, inst_dir))
        run = f"$p = Start-Process $f -ArgumentList {args} -PassThru -Wait"
    return "\n".join([
        "$ErrorActionPreference = 'Stop'",
        f"$f = {file_ps}",
        *pre,
        "Get-Process hubchat -ErrorAction SilentlyContinue | Stop-Process -Force",
        "Start-Sleep 3",
        run,
        '"installer exit $($p.ExitCode)"',
        relaunch,
    ])


def encoded(script):
    return base64.b64encode(script.encode("utf-16-le")).decode()


def plan(dev, file):
    """The commands (argv lists) that install `file` on `dev`, and a one-line summary."""
    how = dev["how"]
    base = os.path.basename(file)
    if how == "hubchat":
        frm = os.environ.get("HUB_DEVICE_FROM") or "dev"
        to = dev.get("to") or HUB_TO
        return [[SEND_FILE, frm, to, file, "-m", f"Install: {base} (for {dev['name']})"]], f"send {base} to {to} on the hub"
    if how == "local":
        installer_args(file, dev.get("dir"))
        exe = (dev["dir"] + "\\hubchat.exe") if dev.get("dir") else "$env:LOCALAPPDATA\\Hubchat\\hubchat.exe"
        copy = f"Copy-Item -LiteralPath (wsl.exe wslpath -w {ps_quote(os.path.abspath(file))}).Trim() -Destination $f -Force"
        script = ps_install(base, f"Join-Path $env:TEMP {ps_quote(base)}", dev.get("dir"), f'Start-Process "{exe}"', pre=[copy])
        return [["powershell.exe", "-NoProfile", "-EncodedCommand", encoded(script)]], f"install {base} on this PC (Windows), script:\n{script}"
    alias = how[4:]
    installer_args(file, None)
    stage = (dev.get("stage") or SSH_STAGE).rstrip("/\\")
    remote = stage.replace("/", "\\") + "\\" + base
    inst_dir = dev.get("dir") or SSH_DIR
    relaunch = "\n".join([
        "if (-not (Get-Process hubchat -ErrorAction SilentlyContinue)) {",
        f"  schtasks /create /f /tn hubchat-relaunch /tr {ps_quote(inst_dir + chr(92) + 'hubchat.exe')} /sc once /st 23:59 /it | Out-Null",
        "  schtasks /run /tn hubchat-relaunch | Out-Null",
        "  Start-Sleep 8",
        "  schtasks /delete /f /tn hubchat-relaunch | Out-Null",
        "}",
    ])
    script = ps_install(base, ps_quote(remote), inst_dir, relaunch)
    cmds = [["scp", file, f"{alias}:{stage}/{base}"],
            ["ssh", alias, "powershell -NoProfile -EncodedCommand " + encoded(script)]]
    return cmds, f"copy {base} to {alias}:{stage}/ and install into {inst_dir}, script:\n{script}"


def install(data, key, file, yes, run=subprocess.run, out=print):
    if not os.path.isfile(file):
        raise Fail(f"no file {file}")
    devs = pick(data, key)
    plans = [(d, *plan(d, file)) for d in devs]  # every plan first: a bad file fails before anything runs
    for d, cmds, what in plans:
        out(f"[{d['name']}] {'' if yes else 'DRY RUN: would '}{what}")
        for c in cmds:
            shown = c if c[0] != "powershell.exe" and not c[-1].startswith("powershell ") else c[:-1] + ["<script above, base64>"]
            out("  $ " + " ".join(shlex.quote(x) for x in shown))
        if not yes:
            continue
        for c in cmds:
            r = run(c)
            if r.returncode != 0:
                raise Fail(f"[{d['name']}] failed ({r.returncode}): {c[0]}")
    if not yes:
        out("Nothing was done. Add --yes to do it.")


# ---------------------------------------------------------------- the commands

def line(d):
    tags = " ".join("#" + t for t in d.get("tags", []))
    return f"{d['name']:<20} {d['how']:<14} {tags}".rstrip()


def main(argv=None, out=print, run=subprocess.run):
    ap = argparse.ArgumentParser(prog="hub-device", description="Devices, how to reach them, tags. docs/devices.md")
    ap.add_argument("--file", dest="devices_file")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    s = sub.add_parser("show"); s.add_argument("key", nargs="?")
    a = sub.add_parser("add"); a.add_argument("name"); a.add_argument("--how", required=True)
    a.add_argument("--tag", action="append", default=[]); a.add_argument("--dir"); a.add_argument("--to"); a.add_argument("--host")
    r = sub.add_parser("rename"); r.add_argument("name"); r.add_argument("new")
    for c in ("tag", "untag"):
        t = sub.add_parser(c); t.add_argument("name"); t.add_argument("tag")
    d = sub.add_parser("rm"); d.add_argument("name")
    i = sub.add_parser("install"); i.add_argument("key"); i.add_argument("file"); i.add_argument("--yes", action="store_true")
    o = ap.parse_args(argv)
    path = path_of(o.devices_file)
    try:
        data = load(path)
        if o.cmd == "list":
            for dev in data["devices"]:
                out(line(dev))
            if not data["devices"]:
                out(f"(no devices in {path}; see docs/devices.md)")
        elif o.cmd == "show":
            out(json.dumps(pick(data, o.key) if o.key else data, indent=2, ensure_ascii=False))
        elif o.cmd == "add":
            if any(x["name"].lower() == o.name.lower() for x in data["devices"]):
                raise Fail(f"{o.name!r} is already there")
            dev = {"name": o.name.strip(), "how": check_how(o.how), "tags": norm_tags(o.tag)}
            for k in ("host", "dir", "to"):
                if getattr(o, k):
                    dev[k] = getattr(o, k)
            data["devices"].append(dev); save(path, data); out(line(dev))
        elif o.cmd == "rename":
            if any(x["name"].lower() == o.new.lower() for x in data["devices"]):
                raise Fail(f"{o.new!r} is already there")
            dev = find(data, o.name); dev["name"] = o.new.strip(); save(path, data); out(line(dev))
        elif o.cmd in ("tag", "untag"):
            dev = find(data, o.name); t = norm_tag(o.tag)
            if o.cmd == "tag" and t not in dev["tags"]:
                dev["tags"].append(t)
            if o.cmd == "untag" and t in dev["tags"]:
                dev["tags"].remove(t)
            save(path, data); out(line(dev))
        elif o.cmd == "rm":
            dev = find(data, o.name); data["devices"].remove(dev); save(path, data); out(f"removed {dev['name']}")
        elif o.cmd == "install":
            install(data, o.key, o.file, o.yes, run=run, out=out)
    except (Fail, json.JSONDecodeError) as e:
        print(f"hub-device: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
