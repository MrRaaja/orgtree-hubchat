# My devices: where to install things

Itamar installs things sometimes on the work PC, sometimes on the laptop, sometimes on the phone. The devices, how
an agent reaches each, and tags to pick them by live in one file, `~/.orgtree/devices.json`. Agents read and change
it with `hub-device`; Hubchat shows a simple copy in Settings › My devices.

## The file

`~/.orgtree/devices.json` (override with env `HUB_DEVICES_FILE` or `hub-device --file`). Nothing creates it for
you: copy the seed below, or start with `hub-device add`.

```json
{
  "version": 1,
  "devices": [
    { "name": "Work PC", "host": "FRANKENSTEIN", "how": "local", "tags": ["work", "pc"] },
    { "name": "Laptop", "how": "ssh:laptop", "dir": "D:\\hubchat", "tags": ["laptop", "pc"] },
    { "name": "Phone", "how": "hubchat", "to": "itamar.409681", "tags": ["phone", "android"] }
  ]
}
```

| field | meaning |
| --- | --- |
| `name` | unique, any case; commands match it case-insensitively |
| `how` | `local` (this PC: WSL, and its Windows host through `powershell.exe`), `ssh:<alias>` (an `~/.ssh/config` host), `hubchat` (gets files on the hub) |
| `tags` | lower-case words; a tag picks every device that has it |
| `host` | optional, for people (the machine's name) |
| `dir` | optional install folder, passed to an NSIS setup as `/D=<dir>` (ssh default `D:\hubchat`; local default: the installer's own, `%LOCALAPPDATA%\Hubchat`) |
| `stage` | optional, ssh: where the file is copied first (default `D:/hubchat-build`) |
| `to` | optional, hubchat: who gets the file (default `itamar.409681`) |

## hub-device

`tools/devices/hub_device.py`, to be installed as `~/.local/bin/hub-device` (not installed by this change).

```
hub-device list
hub-device show [<name-or-tag>]
hub-device add <name> --how <local|ssh:<alias>|hubchat> [--tag t]... [--dir D] [--to peer] [--host H]
hub-device rename <name> <new name>
hub-device tag <name> <tag>      hub-device untag <name> <tag>
hub-device rm <name>
hub-device install <name-or-tag> <file> [--yes]
```

`install` is a **dry run unless `--yes`**: it prints, per device, what it would do and the PowerShell it would run,
and runs nothing. With `--yes`:

- `local`: copies the file to Windows `%TEMP%`, stops Hubchat, runs the installer silently (NSIS `.exe` with `/S`,
  `.msi` with `msiexec /qn`), starts Hubchat again (the pattern of `C:\Users\itama\hubchat-install\install.ps1`).
- `ssh:<alias>`: `scp` to `<alias>:<stage>/`, then over `ssh` the same steps with `/D=<dir>`; Hubchat is started
  again through a one-shot scheduled task so it gets a desktop (`D:\hubchat-build\lap2.ps1`).
- `hubchat`: `~/.local/bin/hub-send-file <from> <to> <file> -m "Install: …"` (`<from>`: env `HUB_DEVICE_FROM`,
  default `dev`). The phone installs it by hand.

A tag that matches several devices does each in file order; every plan is made first, so an unknown file type fails
before anything runs, and a failed step stops the rest. Only Windows installers are known for `local`/`ssh`.

## Settings › My devices (Hubchat)

A list kept on this device (`localStorage`, key `hubchat.mydevices`, the same JSON shape): add a device (name and
`how`), rename, remove, add and remove tags; `how` is shown read only. **Load devices.json** reads the file through
the system file picker (on this PC: `\\wsl$\Ubuntu\home\itamar\.orgtree\devices.json`), **Copy as JSON** gives the
list back in the file's shape. It is a stub on purpose: Hubchat can't read `~/.orgtree` without new native (Rust)
code, so it does not sync with the file; agents use only the file. `src/lib/mydevices.ts`,
`src/components/MyDevices.tsx`.

## Tests

```
python3 -m unittest discover -s tools/devices
node --test tools/mydevices.test.ts
```
