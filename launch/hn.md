# Show HN draft

## Title options (pick one, do not A/B in the same day)

1. **Show HN: Rewind – automatic undo for Git**
2. **Show HN: Git has no undo. Now it does**
3. **Show HN: I built an undo button for `git reset --hard`**

Recommended: **#2**. It states the pain in six words and creates a small "wait, really?" reaction, which is what earns the click. #1 is safer but generic; #3 is clear but narrows you to one command.

Do not put "open source" or "free" in the title. HN readers assume it and the characters are better spent on the hook.

## Body

```
Hi HN,

`git reset --hard` has two effects: it moves the branch pointer, and it overwrites
your working tree. reflog can undo the first one. Nothing can undo the second,
because the bytes of your uncommitted files were never in a commit.

rewind fixes that. It snapshots your entire working tree — uncommitted edits,
staged changes, untracked files, deleted files, and the branch pointer — before
every command you run. Then:

    $ git reset --hard HEAD~3
    $ rewind undo

...puts back the files, the exact staged/unstaged split, and the branch.

How it works, briefly:

  - A shell hook calls `rewind tick` on each prompt and before each git command.
  - It builds a throwaway index (GIT_INDEX_FILE), runs `git add -A` into it,
    and `write-tree`. Your real index is never touched.
  - The tree is stored in git's own object DB behind `refs/rewind/*`, so it
    survives `git gc`.
  - It also copies `.git/index`, which is what makes the restore exact instead
    of "close enough".
  - A fingerprint gate (status + index hash + HEAD + mtimes) means a no-op tick
    is one `git status` and nothing is written unless something changed.

Every restore takes a safety snapshot first, so undo is itself undoable.

Install: `npm install -g git-rewind-cli && rewind init`
Zero runtime dependencies. Works on macOS, Linux and Windows (bash, zsh, fish,
PowerShell). No network code at all.

Demo GIF and the design write-up are in the README:
https://github.com/genda-benjamin/git-rewind

I'd especially like feedback on two things:
  1. Is the shell hook intrusive enough to annoy you? Read-only commands are
     skipped, but I'm curious where the latency becomes perceptible.
  2. What should happen when you `undo` after switching branches? Right now it
     refuses to move the branch and tells you why.

Happy to answer anything about the git plumbing.
```

## Rules for the thread

- Post from a personal account with history. New accounts get auto-filtered.
- Do **not** ask anyone to upvote. Ask 3–5 friends to *try it and leave a real comment* if they have something to say.
- Reply to the first 20 comments within the first hour. HN ranks on early activity.
- Never edit the title after submission. It resets ranking.
- If it doesn't take off, wait at least two weeks before trying a different angle.

## Likely objections, and real answers

| Comment | Answer |
| --- | --- |
| "Just commit more." | Agree. This is for the times you didn't. |
| "Reflog already does this." | Reflog points at commits; uncommitted bytes were never objects. |
| "Why not stash automatically?" | Stash is a single stash stack and it mutates the index; snapshots are cheap, indexed and non-destructive. |
| "This is a wrapper around git add, why not just run that?" | Because nobody runs it *before* the mistake. |
| "Node in 2026?" | Zero deps, one command install, and all the heavy lifting is git subprocesses. |
| "What if it corrupts my repo?" | It only writes objects, refs under `refs/rewind/`, and `.git/rewind`. Restores use `read-tree`, never history rewrites. |
| "Does it upload anything?" | There is no HTTP client in the codebase. |
