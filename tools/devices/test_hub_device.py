"""Tests for hub_device.py (docs/devices.md). Nothing is installed, copied or sent: commands are recorded.
    python3 -m unittest discover -s tools/devices"""
import base64, json, os, subprocess, sys, tempfile, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import hub_device as hd

SEED = {"version": 1, "devices": [
    {"name": "Work PC", "host": "FRANKENSTEIN", "how": "local", "tags": ["work", "pc"]},
    {"name": "Laptop", "how": "ssh:laptop", "tags": ["laptop", "pc"]},
    {"name": "Phone", "how": "hubchat", "tags": ["phone"]},
]}


def script_of(cmd):
    return base64.b64decode(cmd[-1].split()[-1]).decode("utf-16-le")


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.path = os.path.join(self.dir, "devices.json")
        with open(self.path, "w") as f:
            json.dump(SEED, f)
        self.exe = os.path.join(self.dir, "Hubchat_1.6.0_x64-setup.exe")
        open(self.exe, "w").close()
        self.ran, self.lines = [], []

    def run_cli(self, *args):
        def run(cmd):
            self.ran.append(cmd)
            return subprocess.CompletedProcess(cmd, 0)
        return hd.main(["--file", self.path, *args], out=self.lines.append, run=run)

    def data(self):
        with open(self.path) as f:
            return json.load(f)


class Edit(Base):
    def test_list(self):
        self.assertEqual(self.run_cli("list"), 0)
        self.assertEqual(self.lines[0].split(), ["Work", "PC", "local", "#work", "#pc"])

    def test_add_tag_untag_rename_rm(self):
        self.assertEqual(self.run_cli("add", "Mini PC", "--how", "ssh:mini", "--tag", "Home", "--tag", "home", "--dir", "C:\\hc"), 0)
        dev = self.data()["devices"][-1]
        self.assertEqual(dev, {"name": "Mini PC", "how": "ssh:mini", "tags": ["home"], "dir": "C:\\hc"})
        self.run_cli("tag", "mini pc", "gpu"); self.run_cli("tag", "Mini PC", "gpu")
        self.assertEqual(self.data()["devices"][-1]["tags"], ["home", "gpu"])
        self.run_cli("untag", "Mini PC", "home")
        self.assertEqual(self.data()["devices"][-1]["tags"], ["gpu"])
        self.run_cli("rename", "Mini PC", "Den PC")
        self.assertEqual(self.data()["devices"][-1]["name"], "Den PC")
        self.run_cli("rm", "Den PC")
        self.assertEqual(self.data(), SEED)

    def test_refusals_change_nothing(self):
        for args in (("add", "Laptop", "--how", "local"), ("add", "X", "--how", "ftp"), ("add", "X", "--how", "ssh:"),
                     ("tag", "Nope", "t"), ("tag", "Laptop", "two words"), ("rename", "Laptop", "phone")):
            self.assertEqual(self.run_cli(*args), 1, args)
        self.assertEqual(self.data(), SEED)

    def test_missing_file_is_empty_and_add_creates_it(self):
        self.path = os.path.join(self.dir, "sub", "devices.json")
        self.assertEqual(self.run_cli("list"), 0)
        self.run_cli("add", "Phone", "--how", "hubchat")
        self.assertEqual(self.data()["devices"], [{"name": "Phone", "how": "hubchat", "tags": []}])


class DocSeed(unittest.TestCase):
    def test_the_seed_in_docs_devices_md_loads(self):
        import re
        doc = open(os.path.join(HERE, "..", "..", "docs", "devices.md")).read()
        path = os.path.join(tempfile.mkdtemp(), "devices.json")
        with open(path, "w") as f:
            f.write(re.search(r"```json\n(.*?)```", doc, re.S).group(1))
        data = hd.load(path)
        self.assertEqual([(d["name"], d["how"]) for d in data["devices"]], [("Work PC", "local"), ("Laptop", "ssh:laptop"), ("Phone", "hubchat")])
        self.assertEqual([d["name"] for d in hd.pick(data, "pc")], ["Work PC", "Laptop"])


class Install(Base):
    def test_dry_run_by_default(self):
        self.assertEqual(self.run_cli("install", "pc", self.exe), 0)
        self.assertEqual(self.ran, [])
        text = "\n".join(self.lines)
        self.assertIn("[Work PC] DRY RUN", text); self.assertIn("[Laptop] DRY RUN", text)
        self.assertNotIn("Phone", text)
        self.assertIn("Nothing was done", text)

    def test_local(self):
        self.run_cli("install", "Work PC", self.exe, "--yes")
        (cmd,) = self.ran
        self.assertEqual(cmd[:3], ["powershell.exe", "-NoProfile", "-EncodedCommand"])
        s = script_of(cmd)
        order = [s.index(x) for x in ("Copy-Item", "Stop-Process", "'/S'", "Start-Process \"$env:LOCALAPPDATA\\Hubchat\\hubchat.exe\"")]
        self.assertEqual(order, sorted(order))
        self.assertNotIn("/D=", s)

    def test_ssh_laptop(self):
        self.run_cli("install", "laptop", self.exe, "--yes")
        scp, ssh = self.ran
        self.assertEqual(scp, ["scp", self.exe, "laptop:D:/hubchat-build/Hubchat_1.6.0_x64-setup.exe"])
        self.assertEqual(ssh[:2], ["ssh", "laptop"])
        s = script_of(ssh)
        self.assertIn("$f = 'D:\\hubchat-build\\Hubchat_1.6.0_x64-setup.exe'", s)
        self.assertIn("'/S','/D=D:\\hubchat'", s)
        self.assertIn("schtasks /run /tn hubchat-relaunch", s)

    def test_hubchat_phone(self):
        apk = os.path.join(self.dir, "hubchat.apk"); open(apk, "w").close()
        self.run_cli("install", "phone", apk, "--yes")
        self.assertEqual(self.ran, [[hd.SEND_FILE, "dev", "itamar.409681", apk, "-m", "Install: hubchat.apk (for Phone)"]])

    def test_bad_installer_fails_before_anything_runs(self):
        apk = os.path.join(self.dir, "hubchat.apk"); open(apk, "w").close()
        self.assertEqual(self.run_cli("install", "pc", apk, "--yes"), 1)
        self.assertEqual(self.run_cli("install", "nothing", self.exe, "--yes"), 1)
        self.assertEqual(self.run_cli("install", "pc", "/no/such.exe", "--yes"), 1)
        self.assertEqual(self.ran, [])

    def test_a_failed_step_stops(self):
        def run(cmd):
            self.ran.append(cmd)
            return subprocess.CompletedProcess(cmd, 1)
        self.assertEqual(hd.main(["--file", self.path, "install", "pc", self.exe, "--yes"], out=self.lines.append, run=run), 1)
        self.assertEqual(len(self.ran), 1)

    def test_msi(self):
        msi = os.path.join(self.dir, "x.msi"); open(msi, "w").close()
        self.run_cli("install", "Work PC", msi, "--yes")
        self.assertIn("msiexec.exe", script_of(self.ran[0]))


if __name__ == "__main__":
    unittest.main()
