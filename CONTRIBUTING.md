# Contributing to rewind

Thanks for being here. This project is intentionally small: no runtime dependencies, no build step, no framework.

## Setup

```bash
git clone https://github.com/genda-benjamin/git-rewind
cd git-rewind
npm link          # makes the `rewind` command point at your checkout
npm test
```

Requirements: Node.js 20+ and git 2.20+.

## Layout

| Path | Purpose |
| --- | --- |
| `bin/rewind.js` | Entry point |
| `src/cli.js` | Argument parsing, commands, output |
| `src/snapshot.js` | Capturing trees and journal entries |
| `src/restore.js` | Restoring trees, index and HEAD |
| `src/store.js` | On-disk layout, journal, locking, refs |
| `src/git.js` | `git` process wrapper and repo detection |
| `src/shell.js` | Shell hook templates and rc-file editing |
| `src/watch.js` | File watcher / polling fallback |
| `src/ui.js` | Terminal formatting |
| `test/` | `node:test` suite against real temporary repos |

## Design rules

1. **Never surprise the user with data loss.** New destructive behavior needs a safety snapshot and a test that proves recovery.
2. **Never touch the real index except during a restore.** Use the temp-index trick.
3. **Never move `HEAD` implicitly.** `restore` is files-only unless `--with-head`; `undo` may move a branch only when it is unambiguous.
4. **No runtime dependencies.** `node:` built-ins only.
5. **Every behavior gets a test** that runs against a real git repo, on Windows and Unix.

## Tests

```bash
npm test                          # full suite
node --test --test-name-pattern "restore" test/rewind.test.js
```

The suite creates throwaway repos in the OS temp directory. If a test fails on Windows with `EBUSY`, a git process is still holding a file — rerun.

## Commit style

Conventional-ish and scoped:

```
feat(restore): keep index on --dry-run
fix(shell): quote GIT_REWIND_BIN in fish hook
docs: explain fingerprint gate
test: cover unborn HEAD snapshots
```

## Pull requests

- Keep them focused; one behavior per PR.
- Include a test and a one-line rationale.
- If output changes, paste before/after in the description.
- Update `README.md` if the user-visible surface changes.

## Good first issues

- Shell completions for bash/zsh/fish
- `--json` for `doctor` (already partially done) and `prune`
- Snapshot size accounting per entry
- `rewind log` TUI prototype
- Packaging: Homebrew formula, Scoop manifest, winget
