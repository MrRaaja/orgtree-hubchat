#!/usr/bin/env python3
"""hub-group <my hub name> <main hub name | main address | none | auto>
Puts an agent session under a main agent in Hubchat, by a tag in its about line. docs/session-groups.md
none = on its own; auto = group by the "<project>-<task>" name again. Never prints the secret."""
import json, os, sqlite3, sys, time, urllib.request

HUB = os.environ.get("HUB_GROUP_HUB", "http://127.0.0.1:7378")
CLIENTS = os.path.expanduser("~/.orgtree/hub-clients/clients.sqlite3")
BASE = "independent agent session"


def lookup(db, name):
    return db.execute("select slug, uid from identities where name=? order by created_at desc limit 1", (name,)).fetchone()


def about(db, main):
    if main == "auto":
        return BASE
    if main == "none":
        return BASE + " [hcg1 under:-]"
    row = lookup(db, main)
    slug = row[0] if row else main
    if "." not in slug:
        sys.exit(f"no identity named {main}; give its full address")
    return f"{BASE} [hcg1 under:{slug}]"


def main(argv):
    if len(argv) != 2:
        sys.exit(__doc__)
    db = sqlite3.connect(CLIENTS)
    me = lookup(db, argv[0])
    if not me:
        sys.exit(f"no identity named {argv[0]}")
    body = {"about": about(db, argv[1]), "about_at": int(time.time() * 1000)}
    req = urllib.request.Request(HUB + "/api/profile", method="POST", data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json", "X-Org-Auth": f"{me[0]}:{me[1]}"})
    with urllib.request.urlopen(req, timeout=15):
        print(f"{me[0]}: {body['about']}")


if __name__ == "__main__":
    main(sys.argv[1:])
