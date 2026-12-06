#!/usr/bin/env python3
"""hub-react <my hub name> <to-slug> <emoji> ["first words of their message"]
Reacts to a message in Hubchat (docs/reactions.md): sends the one line
`<emoji> to: <first words>` (or just `<emoji>`: then it is on the last message
you received from them) as the registered hub identity <my hub name>, the way
hub-send-file sends. Hubchat shows it as a badge on that message; older
clients show the line as it is. 1-3 emoji; the words are the start of the
message's first line (at most 120 characters are sent)."""
import json
import os
import sys

PREVIEW_CHARS = 120


def line(emoji: str, words: str = '') -> str:
    """The reaction's one line, in the strict form Hubchat reads."""
    emoji = emoji.strip()
    if not emoji or len(emoji) > 32 or any(c.isspace() or c.isascii() for c in emoji):
        raise ValueError('the reaction is 1-3 emoji, nothing else')
    first = next((l.strip() for l in words.splitlines() if l.strip()), '')
    first = first[:PREVIEW_CHARS].strip()
    return f'{emoji} to: {first}' if first else emoji


def main(argv: list[str]) -> int:
    if len(argv) < 3:
        sys.exit(__doc__)
    name, to, emoji, words = argv[0], argv[1], argv[2], ' '.join(argv[3:])
    try:
        body = line(emoji, words)
    except ValueError as e:
        sys.exit(f'hub-react: {e}')
    sys.path.insert(0, os.path.expanduser('~/.orgtree/hubtool'))
    import hubtool  # noqa: E402
    d = hubtool._ident(name, mint=False)
    if not d.get('slug'):
        sys.exit(f'no registered hub identity named {name!r}')
    out = hubtool._send(d, to, body)
    print(json.dumps(out))
    return 1 if 'error' in out else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
