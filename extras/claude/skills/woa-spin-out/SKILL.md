---
name: woa-spin-out
description: Spin a side topic out of this chat into a new Claude agent in its own tab in the same Herdr space, with a short handoff brief, so this chat keeps its original purpose. The new agent shows nested under this one in the Herdr World of Agents panel. Use when a second topic has come up mid-chat, or when asked to "spin this out", "hand this off to a new agent", "new tab for this", or "split this into its own agent".
---

# Spin out: hand a side topic to a new agent

Chats drift: one starts on a thing, then other things come up. Instead of letting one chat carry several purposes, create a new agent in a new tab in the same Herdr space, give it what it needs, and carry on here.

The argument (if any) says which topic to spin out. If none is given, pick the topic that has most recently diverged from the chat's original purpose, and say which one you picked.

## Step 1: Write the brief

Write a short Markdown brief to `~/.claude/handoffs/<YYYY-MM-DD-HHMM>-<short-slug>.md` (expand `~` to the home folder; create the folder if it's missing). Include only what the new agent can't work out for itself:

- **Task:** what to do, in one or two sentences, and what "done" looks like.
- **Context:** the relevant findings, decisions and constraints from this chat. Specific file paths, ticket keys, links, repo names and branches.
- **Not in scope:** what this parent chat is still handling, so they don't overlap.
- **Origin:** `Spun out from tab "<parent tab name>" (terminal <terminal>)`.

Keep it to what is needed. No transcript dump. No credentials or secrets.

## Step 2: Find the parent

Run:

```
python3 ~/.claude/woa/whoami.py
```

Use `terminal`, `space` and `title` from the output. If it prints an error, this session isn't running inside Herdr: say so in one line and stop.

## Step 3: Start the child tab

Pick a short name for the new tab (3 to 6 words, plain). Run, with literal values:

```
herdr-app do tab.new '{"space":"<space id>","name":"<child name>","argv":["claude"],"task":"Read <brief path> and do what it says.","focus":false}'
```

- `focus: false` keeps the user on this tab and puts the new one last in the space.
- Don't put the brief itself in `task`. Quoting long text through the shell breaks; the file avoids that.

## Step 4: Link the child to this chat

The `tab.new` output is JSON with the new tab's `terminal`. Run, with the child's terminal and the parent `terminal` from step 2:

```
python3 ~/.claude/woa/link_child.py <child terminal> <parent terminal>
```

This is what makes the agents panel nest the child under this chat. If it fails, say so, but the child still works.

## Step 5: Confirm

Say in one or two lines what the child tab is called and what you handed over. Then carry on with the original topic.
