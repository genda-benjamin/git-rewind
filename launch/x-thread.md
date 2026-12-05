# X / Twitter thread

Attach the demo GIF to tweet 1. Keep each tweet under 280 characters. Do not tag influencers. Post around 18:00 ET (US evening, EU late night) so the HN crowd sees it after the thread has replies.

---

**1/**
Git has no undo.

`git reset --hard` deletes uncommitted work permanently. reflog moves the branch back, but the files are gone — they were never in a commit.

So I built one.

`rewind undo` → everything is back, including untracked files and the exact staging area.

[GIF]

---

**2/**
Why reflog can't save you:

`git reset --hard` does two things:
1. moves the branch pointer
2. overwrites the working tree

reflog is a log of refs, so it can undo #1.
Nothing recorded #2, because those bytes were never objects.

One is recoverable. The other isn't. That's the gap.

---

**3/**
How rewind closes it:

- a shell hook fires before every command
- it builds a throwaway index and `git write-tree`s your whole working tree
- the tree lives in git's own object DB behind `refs/rewind/*`, so `git gc` can't eat it
- it also copies `.git/index`, so staged vs unstaged is restored *exactly*

---

**4/**
It's fast because it does nothing most of the time.

Fingerprint = status + index hash + HEAD + mtimes.
Unchanged → exit after one `git status`.
Read-only commands (`status`, `log`, `diff`) skip it entirely.

Snapshots dedupe at the object level. 500 snapshots ≈ a few MB.

---

**5/**
Safety, because this touches your uncommitted work:

- every restore takes a safety snapshot first → undo is undoable
- `restore` never moves HEAD unless you pass `--with-head`
- `undo` only moves a branch when it's unambiguous
- no network code exists in the project
- ignored files are skipped by default

---

**6/**
Works on macOS, Linux and Windows — bash, zsh, fish, PowerShell.

Zero runtime dependencies.

```
npm install -g git-rewind-cli
rewind init
```

Then break something.

github.com/genda-benjamin/git-rewind

---

**7/**
If this saves your afternoon even once, a star helps the next person find it before theirs is ruined.

And if you know a case where it would still lose data, open an issue. I'd rather find out now.

---

## Follow-up posts (space these out)

- Screenshot of `rewind list` with a real week of snapshots: "a week of automatic snapshots, 2.1 MB".
- Short clip of `git clean -fd` then `rewind undo` — the untracked-file case is the most surprising one.
- A quote-tweet of a good HN comment with your answer.
