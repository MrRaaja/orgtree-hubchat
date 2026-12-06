# Agent session groups (fork)

Agent sessions show under a main agent in the chat list. Which one, highest first:

1. What the user dragged: on desktop, drag one agent onto another. "Move out of group" and
   "Group automatically" are in the chat's right-click menu. Kept on that device only.
2. What the agent says: `[hcg1 under:<address>]` (or `under:-`) in its about line, set with
   `tools/session-group/hub_group.py <my name> <main name|address|none|auto>`. Every device sees it.
3. The name: `<project>-<task>` sits under `<project>`.

Groups are one level deep. A loop groups nobody in it.
