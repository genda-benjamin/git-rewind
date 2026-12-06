<div align="center">

<img src="https://raw.githubusercontent.com/genda-benjamin/git-rewind/main/demo/demo.gif" alt="git reset --hard HEAD~3 then rewind undo restores the commits" width="880">

# rewind

**Git has no undo. Now it does.**

[![CI](https://github.com/genda-benjamin/git-rewind/actions/workflows/ci.yml/badge.svg)](https://github.com/genda-benjamin/git-rewind/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/git-rewind-cli.svg)](https://www.npmjs.com/package/git-rewind-cli)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)

Works on **macOS, Linux and Windows** · bash, zsh, fish and PowerShell

</div>

---

`rewind` snapshots your **entire working tree** — uncommitted edits, staged changes, untracked files, deleted files and even the branch pointer — at every shell prompt and before every git command. Then one command puts it all back.

```console
$ git reset --hard HEAD~3        # oh no
$ rewind undo                    # ok
```

No commits. No stashing. No "you should have committed first".

## The problem

Git is excellent at protecting history. It is terrible at protecting **work**:

- `git reset --hard` silently deletes uncommitted edits — `reflog` can move `HEAD` back, but the files are gone.
- `git checkout .` / `git restore .` throws away unstaged changes with no record at all.
- `git clean -fd` deletes untracked files that were never in git, so nothing can find them again.
- A bad rebase, a wrong branch, a `git stash pop` conflict — the work is still there, just not where you left it.
- `git stash` only saves you if you remembered to run it *before* the mistake.

Every one of these is a "there is no undo" moment. `rewind` makes them all undoable.

## Install

```bash
npm install -g git-rewind-cli
rewind init
```

`rewind init` adds a hook to your shell. From then on, snapshots happen automatically — before every command, including the destructive ones.

<details>
<summary>Other install methods</summary>

```bash
# try it without installing (hooks need a global install to work)
npx git-rewind-cli list

# from source
git clone https://github.com/genda-benjamin/git-rewind
cd git-rewind && npm link
```
</details>

> **Make sure `rewind` is on your `PATH`.** If you use a version manager, run `rewind init` from a shell where `which rewind` (or `Get-Command rewind`) succeeds. Set `GIT_REWIND_BIN` to an absolute path if your shell hook can't find it.

## Quick start

```bash
# 1. one-time setup
rewind init

# 2. work normally. break things.
git reset --hard HEAD~5

# 3. get everything back
rewind undo
```

Because the package also installs a `git-rewind` binary, `git rewind undo` works too — whichever your fingers type first.

## What actually gets restored

A snapshot is not a copy of the repo. It is a git tree plus the exact staging index, which means:

| You lost | `git reflog` | `git stash` | `rewind` |
| --- | :---: | :---: | :---: |
| Commits / branch position | ✅ | ❌ | ✅ |
| Uncommitted edits to tracked files | ❌ | only if stashed | ✅ |
| Staged vs. unstaged split | ❌ | partial | ✅ exact |
| Untracked files | ❌ | only if stashed | ✅ |
| Files deleted with `git clean -fd` | ❌ | ❌ | ✅ |
| Nothing was stashed in advance | — | ❌ | ✅ |

Restores are **file-exact**: the same bytes, the same staging area, the same untracked files. Not "roughly where you were".

## Commands

| Command | What it does |
| --- | --- |
| `rewind` | List snapshots, newest first |
| `rewind undo` | Roll back the last change (files, staging and branch) |
| `rewind restore <n>` | Restore snapshot `n` exactly |
| `rewind diff [a] [b]` | See what changed between snapshots |
| `rewind show <n>` | Details and per-file stats for a snapshot |
| `rewind snapshot` | Take a snapshot right now |
| `rewind watch` | Snapshot continuously while it runs (no shell hook needed) |
| `rewind prune` | Delete old snapshots (`--keep`, `--max-age`) |
| `rewind status` | Repo, storage and hook status |
| `rewind init` | Install shell hooks (`--print` to preview) |
| `rewind doctor` | Diagnose your setup |

Snapshot references accept a number (`12`), a tree prefix, or relative form: `@0` is the newest, `@1` the one before it.

```bash
rewind diff @1              # what changed since the previous snapshot
rewind restore @1 --with-head   # also move the branch back
rewind restore 12 --dry-run     # preview the restore
rewind list --json              # scriptable
```

## Safety

`rewind` is built to be hard to misuse:

- **Restores take a safety snapshot first.** Undoing an undo always works. If the pre-restore state already matches an existing snapshot, that snapshot is reused instead of duplicating it.
- **`restore` never moves `HEAD` unless you pass `--with-head`.** It edits files and the index only.
- **`undo` only moves the branch when it is safe to** — same branch as the snapshot, no ambiguity. If you moved to another branch, it refuses and tells you why.
- **Snapshots survive `git gc --prune=now`.** They live behind `refs/rewind/*`, so git treats them as reachable objects.
- **Nothing leaves your machine.** No network calls, no telemetry, no accounts.
- **Ignored files are skipped by default** (`node_modules`, build output). Opt in per snapshot with `--include-ignored`.
- **It never rewrites history.** No force-pushes, no index surgery on your behalf.

## How it works

```
your shell hook ──► rewind tick
                      │  cheap fingerprint: git status + index + HEAD
                      ▼
              temp index ──► git add -A ──► git write-tree
                      │                          │
                      │                          ▼
                      │               tree object shared with normal git
                      ▼
             .git/rewind/indexes/N.index   (exact staging area)
```

Because snapshots reuse git's own object database, unchanged files and duplicate blobs cost nothing. A 500-snapshot store is usually a few megabytes.

See [docs/how-it-works.md](docs/how-it-works.md) for the full design, including why `reflog` can't do this and how restore stays exact.

## Shell support

| Shell | Hook | Notes |
| --- | :---: | --- |
| zsh | ✅ | `precmd` + `preexec`, plus a `git` wrapper |
| bash | ✅ | `PROMPT_COMMAND`, plus a `git` wrapper |
| fish | ✅ | `fish_prompt` event, plus a `git` wrapper |
| PowerShell | ✅ | prompt function, plus a `git` wrapper |
| Windows cmd | ⚠️ | run `rewind watch` in a terminal |

The `git` wrapper snapshots *before* the command runs, which is what makes `git reset --hard` recoverable. Read-only commands (`status`, `log`, `diff`, …) are skipped entirely, so there is no perceptible lag.

## Performance

- A no-op tick costs one `git status` + one `rev-parse` (~40–80 ms on a typical repo).
- Read-only git commands skip the check entirely.
- Nothing after the first keystroke is throttled in a way that can lose data; the pre-command snapshot is never skipped.
- Big repos: snapshots are incremental at the object level. Use `rewind prune --keep 200` or set a size budget.

## FAQ

**Does this replace commits or backups?**
No. It protects your working tree between commits. Commit your work, and back up your disk.

**Does it work with merge conflicts?**
Yes. The files (including conflict markers) and the unmerged index entries are captured and restored.

**Multiple worktrees or submodules?**
Each worktree gets its own store. Submodules are recorded as gitlinks, not recursed into.

**Why not just commit more often?**
You should! But real work is messy, and `git reset --hard` should not be able to delete an afternoon.

**Can I disable it for one command?**
`command git …` bypasses the shell wrapper. Or `rewind init --no-git-wrapper`.

## Roadmap

- [ ] `rewind log` — interactive TUI browser
- [ ] Retention policies in `.rewindrc`
- [ ] Editor integrations (VS Code, JetBrains)
- [ ] Encrypted, opt-in snapshot sync across machines
- [ ] Homebrew / Scoop / winget packages

Ideas and PRs are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Star history

If `rewind` saves your afternoon once, a star helps someone else find it before theirs is ruined.

```bash
gh repo star genda-benjamin/git-rewind
```

## License

[MIT](LICENSE)
