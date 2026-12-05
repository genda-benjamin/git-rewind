# How `rewind` works

`rewind` answers one question: **what did my working tree look like at every moment in the last few hours?**

Git already has everything needed to answer that — object storage, trees, and refs. What it lacks is a mechanism that *automatically* records the working tree (not just commits) and makes those records reachable. `rewind` adds exactly that, and nothing else.

## The core idea

```mermaid
flowchart LR
  A[shell hook] -->|tick| B{fingerprint changed?}
  B -- no --> Z[exit in ~10ms]
  B -- yes --> C[temp index]
  C --> D["git read-tree HEAD<br/>git add -A"]
  D --> E[git write-tree]
  E --> F[(tree object<br/>in .git/objects)]
  A2[.git/index] --> G[(copy:<br/>.git/rewind/indexes/N.index)]
  F --> H[(ref: refs/rewind/&lt;wt&gt;/snap/N)]
  H --> I[.git/rewind/journal.jsonl]
  G --> I
```

A snapshot is two things:

1. **A tree object** describing every file in the working tree, including untracked-but-not-ignored files. Untracked files become part of the tree, which is what makes them recoverable.
2. **A byte-for-byte copy of `.git/index`**, which preserves the exact boundary between "staged" and "unstaged".

Everything else (metadata, ordering, UI) is a convenience layer on top.

## Capturing the tree without touching the index

The naive approach — `git add -A` then `git write-tree` — would destroy the user's staging area. Instead `rewind` uses a **temporary index**:

```bash
export GIT_INDEX_FILE=.git/rewind/tmp/index-<pid>
git read-tree HEAD        # seed with the committed state (or --empty if unborn)
git add -A -- .           # apply working tree, respecting .gitignore
git write-tree            # -> tree sha
```

The real `.git/index` is never opened. The temp index is deleted immediately.

`git add -A` is deliberate: it respects `.gitignore`, follows `.gitattributes`, and handles renames, deletions and submodule gitlinks exactly like a normal `git add` would.

## Restoring exactly

```bash
git read-tree -u --reset <tree>   # writes files, removes files that should be gone
rm <files currently untracked>    # drop files created after the snapshot
cp .git/rewind/indexes/N.index .git/index   # restore the staging split
git update-index --refresh -q     # repair stat cache
```

`read-tree -u --reset` moves the index and the working tree to the target tree **without touching `HEAD` or any branch**. That is why `restore` is safe by default.

The index copy is what makes restores *exact* rather than *approximate*. Without it, a restore would leave previously-untracked files staged as "new file", which is subtly wrong.

### Undoing an undo

Before any restore, `rewind` takes a snapshot with trigger `pre-restore`. If the current state already matches the newest snapshot, that snapshot is reused instead of duplicated. Either way, the state you left is recoverable.

## Why `reflog` cannot do this

`reflog` records where `HEAD` and branches pointed. It is a log of **commits**.

`git reset --hard` does two separate things:

1. Moves the branch pointer (reflog can undo this).
2. Overwrites the working tree with the target commit (reflog knows nothing about this).

The content of uncommitted files was never in a commit, so it was never in an object that reflog could point back to. Unless something wrote those blobs to disk beforehand, they are gone. `rewind` writes them beforehand — automatically, before the command runs.

## Why the refs survive `git gc`

Objects are only kept if they are reachable. `rewind` creates one ref per snapshot:

```
refs/rewind/<worktree-id>/snap/42
refs/rewind/<worktree-id>/latest
```

Refs are roots for reachability, so `git gc --prune=now` keeps every tree and blob underneath them. `rewind prune` removes old refs and index copies; after that, the next `git gc` reclaims the space.

A test (`snapshots survive an aggressive git gc`) runs `git gc --prune=now --aggressive` and then restores.

## Why it is fast enough to run on every prompt

Two optimizations:

1. **`findRepo` is one process**, not five `git rev-parse` calls.
2. **A fingerprint gate.** Before doing any real work, `rewind tick` hashes:
   - `git status --porcelain -z` output,
   - the index file hash,
   - `HEAD`,
   - `size + mtime` of every path git reported.

   If the fingerprint equals the newest snapshot's, the tick exits. A clean repo costs one `git status`.

Read-only git commands (`status`, `log`, `diff`, `show`, `branch`, `fetch`, …) skip the pre-command snapshot entirely.

The fingerprint gate is why "snapshot after every command" does not mean "write a snapshot after every command".

## Concurrency

The shell hook, the background watcher and a manual command can race. `rewind` uses an exclusive lock file (`.git/rewind/lock`) with a staleness timeout. Losing the race means skipping the tick, not corrupting the store. Journal appends are single `O_APPEND` writes, so a crash can at worst leave one torn line, which the reader skips.

## Deliberate non-goals

- **Not a backup system.** Same disk, same failure domain.
- **Not history rewriting.** `rewind` never rewrites commits.
- **Not a remote sync.** No network code exists in the project.
- **Ignored files are excluded by default.** Snapshotting `node_modules` on every prompt would be hostile; `--include-ignored` exists for the rare case.

## Data layout

```
.git/rewind/
├── journal.jsonl          # one line per snapshot (source of truth for listing)
├── indexes/
│   └── 42.index           # exact staging area for snapshot 42
├── tmp/                   # throwaway indexes
├── lock
└── last-tick
```

Plus objects in `.git/objects` and the refs above.

Deleting `.git/rewind` removes the metadata but leaves unreferenced objects for `git gc`. Deleting the refs alone removes history but not the journal — use `rewind prune --keep 0` for a clean slate.
