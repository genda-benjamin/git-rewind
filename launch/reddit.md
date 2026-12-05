# Reddit drafts

Reddit punishes copy-paste self-promotion. Each subreddit gets a different frame. Post the GIF as the post image where allowed; put the link in a comment or the body, not the title.

---

## r/git — frame as recovery discussion, tool in the body

**Title:** `git reset --hard` deletes uncommitted work and reflog can't get it back. Here's exactly why.

**Body:**

```
Every few weeks there's a "I lost my work to git reset --hard" post, and the
answers are usually "reflog" or "you should have stashed".

reflog doesn't help here, and it's worth being precise about why:

  git reset --hard <target> does two independent things:
    1. moves the branch ref to <target>
    2. overwrites the index and working tree with <target>'s content

  reflog is a log of ref movements. It can undo (1). It has no record of (2),
  because the content of your uncommitted files was never written as a blob.
  Once the working tree is overwritten, those bytes are gone.

Same story for `git checkout -- .`, `git restore .`, and `git clean -fd`
(the last one deletes files git never knew about at all).

I got tired of explaining this, so I built the thing that should exist:
a background snapshot of the *working tree* (not just commits), taken before
each command, stored in git's own object DB so it survives gc.

    $ git reset --hard HEAD~3
    $ rewind undo

It restores files, the exact staged/unstaged split, untracked files, and the
branch pointer. Every restore takes a safety snapshot first, so undo is
undoable.

It's local-only, no network, zero dependencies: github.com/genda-benjamin/git-rewind

Happy to go into the plumbing (temp index + write-tree, index copies, refs
under refs/rewind/*) if anyone's interested. And if you know of a case where
this approach still loses data, I want to hear it.
```

Why this works: it leads with a technical explanation the subreddit already cares about. The tool is the conclusion, not the pitch.

---

## r/commandline — frame as a CLI

**Title:** `rewind: automatic snapshots of your git working tree, so `git reset --hard` is undoable`

**Body:**

```
A CLI that sits in your shell prompt, snapshots the working tree when it
changes, and lets you roll back.

  rewind undo                  # undo the last change
  rewind restore 42 --dry-run  # preview an older snapshot
  rewind list                  # what's available
  rewind diff @1               # what changed since the last snapshot

What makes it different from reflog/stash: it captures untracked files, the
exact staging area, and the branch pointer. Restores are byte-exact, not
approximate.

A no-op tick is one `git status`; read-only git commands are skipped. Storage
is git objects behind refs, so it dedupes and survives gc. Prune with
`rewind --keep N`.

Zero dependencies, Node 20+, bash/zsh/fish/PowerShell.

github.com/genda-benjamin/git-rewind
```

---

## r/programming — frame as a war story

**Title:** `What git reset --hard actually deletes, and why reflog can't bring it back`

**Body:** Lead with the two-effects explanation above, then one short paragraph on the design, then the link. No marketing adjectives. r/programming will remove posts that read like an ad.

---

## r/webdev / r/node — frame as "built with zero deps"

**Title:** `I built a git undo tool with zero runtime dependencies (Node 20, ~1,500 LOC)`

**Body:** Focus on the constraint: no dependencies, one `npx`-able package, how the temp-index trick avoids touching the user's staging area. Link at the end.

---

## Posting rules that matter

- **One subreddit per day per account**, ideally. Cross-posting the same link within minutes gets filtered.
- **Flair it** as "Show and Tell" / "Project" where required.
- **Answer every technical question** in the first 3 hours.
- If a mod removes it, ask why politely and fix it — don't repost.
- Never use a title with "I made" + an emoji + three hashtags. That's LinkedIn, not Reddit.
