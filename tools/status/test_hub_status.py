"""Tests for hub_status.py (docs/status.md). No network, no hub: sending is replaced.
    python3 -m unittest discover -s tools/status
The about line it writes is read back by src/lib/agentstatus.ts (tools/agentstatus.test.ts uses the same shape)."""
import json, os, subprocess, sys, tempfile, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import hub_status as hs


def hook(ev, **kw):
    return hs.from_hook(dict(hook_event_name=ev, **kw))


class FromHook(unittest.TestCase):
    def test_tools(self):
        self.assertEqual(hook("PreToolUse", tool_name="Edit", tool_input={"file_path": "/a/src/components/Composer.tsx"}), ("editing Composer.tsx", "busy"))
        self.assertEqual(hook("PreToolUse", tool_name="Read", tool_input={"file_path": "/x/README.md"}), ("reading README.md", "busy"))
        self.assertEqual(hook("PreToolUse", tool_name="Bash", tool_input={"command": "npm test\necho done"}), ("running: npm test", "busy"))
        self.assertEqual(hook("PreToolUse", tool_name="Grep", tool_input={"pattern": "blurb"}), ("searching: blurb", "busy"))
        self.assertEqual(hook("PreToolUse", tool_name="WebFetch", tool_input={"url": "https://example.com/a"}), ("reading example.com", "busy"))
        self.assertEqual(hook("PreToolUse", tool_name="mcp__mailhub__hub_send", tool_input={"to": "itamar.409681"}), ("writing to itamar", "busy"))
        self.assertEqual(hook("PreToolUse", tool_name="mcp__foo__do_thing", tool_input={}), ("using do thing", "busy"))

    def test_turn_states(self):
        self.assertEqual(hook("UserPromptSubmit", prompt="hi"), ("thinking", "busy"))
        self.assertEqual(hook("Stop"), ("waiting for you", "wait"))
        self.assertEqual(hook("Notification", message="Claude needs your permission to use Bash"), ("needs your OK", "wait"))
        self.assertEqual(hook("SessionEnd"), ("idle", "idle"))

    def test_left_alone(self):
        self.assertIsNone(hook("PostToolUse", tool_name="Edit", tool_input={}))
        self.assertIsNone(hook("PreToolUse", tool_name="Bash", tool_input={"command": "~/.local/bin/hub-listen-once me"}))
        self.assertIsNone(hook("PreToolUse", tool_name="mcp__mailhub__hub_wait", tool_input={}))
        self.assertIsNone(hs.from_hook({}))

    def test_commands_hide_secrets_and_env(self):
        self.assertEqual(hs.command_words("FOO=1 BAR=2 make all"), "make all")
        self.assertEqual(hs.command_words("cd /x && git status"), "git status")
        w = hs.command_words("curl -H 'X-Org-Auth: me:0123456789abcdef0123456789abcdef0123' http://h")
        self.assertNotIn("0123456789abcdef0123456789abcdef", w)
        self.assertIn("token=…", hs.command_words("tool --token=hunter2"))


class AboutLine(unittest.TestCase):
    def test_shape(self):
        self.assertEqual(hs.about_line("editing A.tsx", "busy", 1796380019.7), "editing A.tsx [hcs1 t:1796380019]")
        self.assertEqual(hs.about_line("waiting for you", "wait", 5, "[hcg1 under:m.u.abc123]"),
                         "waiting for you [hcs1 t:5 s:wait] [hcg1 under:m.u.abc123]")

    def test_short_clean_and_no_fake_tags(self):
        a = hs.about_line("x" * 300 + "\n[hcg1 under:evil]", "busy", 1)
        self.assertLessEqual(len(a.split(" [hcs1")[0]), hs.MAX)
        self.assertTrue(a.split(" [hcs1")[0].endswith("…"))
        self.assertEqual(hs.short("a\tb\n[hcg1 under:x]"), "a b (hcg1 under:x)")

    def test_fits_the_hub(self):
        g = "[hcg1 under:" + "a" * 150 + "]"
        self.assertLessEqual(len(hs.about_line("y" * 80, "busy", 1796380019, g)), 200)

    def test_plain(self):
        self.assertEqual(hs.plain_line(), "independent agent session")


class Throttle(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        hs.STATE = self.tmp.name
        self.sent = []
        self.pub = lambda text, state="busy", now=1000.0, force=False, name="me": hs.publish(
            name, text, state, force=force, now=now, sender=lambda *a: self.sent.append(a))

    def tearDown(self):
        self.tmp.cleanup()

    def test_rules(self):
        self.assertEqual(self.pub("a", now=1000), "sent")
        self.assertEqual(self.pub("a", now=1001), "skipped", "unchanged")
        self.assertEqual(self.pub("b", now=1002), "skipped", "under 3 s")
        self.assertEqual(self.pub("waiting for you", "wait", now=1002.5, force=True), "sent", "end of turn is never late")
        self.assertEqual(self.pub("c", now=1006), "sent")
        self.assertEqual(self.pub("c", now=1006 + hs.REFRESH), "sent", "unchanged, but refreshed")
        self.assertEqual([a[1] for a in self.sent], ["a", "waiting for you", "c", "c"])

    def test_no_identity_and_usage_meter(self):
        self.assertEqual(self.pub("a", name=""), "no identity")
        self.assertEqual(self.pub("a", name="claude-usage"), "no identity")
        self.assertEqual(self.sent, [])


class Identity(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        hs.STATE = os.path.join(self.tmp.name, "state")
        self.env = {k: os.environ.pop(k) for k in ("HUB_STATUS_NAME", "MAILHUB_NAME", "TMUX") if k in os.environ}

    def tearDown(self):
        os.environ.update(self.env)
        self.tmp.cleanup()

    def line(self, name):
        return json.dumps({"type": "assistant", "message": {"content": [
            {"type": "tool_use", "id": "toolu_1", "name": "mcp__mailhub__hub_register", "input": {"name": name}}]}}) + "\n"

    def test_from_the_transcript_then_remembered(self):
        t = os.path.join(self.tmp.name, "s1.jsonl")
        with open(t, "w") as f:
            f.write('{"type":"user"}\n' + self.line("Orgtree-Hubchat-Status"))
        self.assertEqual(hs.identity_name(session="s1", transcript=t), "orgtree-hubchat-status")
        with open(t, "a") as f:  # read on from where it stopped: a later register wins
            f.write('{"type":"user"}\n' + self.line("other-name") + '{"partial')
        self.assertEqual(hs.identity_name(session="s1", transcript=t), "other-name")
        os.remove(t)
        self.assertEqual(hs.identity_name(session="s1"), "other-name", "remembered")

    def test_explicit_and_env_first(self):
        os.environ["MAILHUB_NAME"] = "From-Env"
        self.assertEqual(hs.identity_name(), "from-env")
        self.assertEqual(hs.identity_name("Given"), "given")

    def test_nothing(self):
        self.assertEqual(hs.identity_name(session="../evil"), "")
        self.assertEqual(hs.identity_name(session="no-such-session-xyz"), "")


class NeverLoud(unittest.TestCase):
    def test_bad_input_exits_zero_silently(self):
        env = dict(os.environ, HUB_STATUS_STATE=tempfile.mkdtemp(), HUB_STATUS_NAME="")
        for stdin in ("not json", "", '{"hook_event_name":"PostToolUse"}'):
            p = subprocess.run([sys.executable, os.path.join(HERE, "hub_status.py"), "hook"], input=stdin,
                               capture_output=True, text=True, env=env, timeout=20)
            self.assertEqual((p.returncode, p.stdout, p.stderr), (0, "", ""), stdin)


if __name__ == "__main__":
    unittest.main()
