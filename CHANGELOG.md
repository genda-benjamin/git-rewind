# Changelog

All notable changes to this project are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versioning: [SemVer](https://semver.org/).

## [0.1.2] — 2026-12-06

### Fixed
- `rewind --version` and `rewind doctor` reported a hardcoded `0.1.0` regardless of the installed version. They now read `package.json`.
- Added a test that fails if the reported version drifts from `package.json`.

## [0.1.1] — 2026-12-06

Documentation and packaging only; no behaviour changes.

### Changed
- README now leads with a recorded demo GIF (`demo/demo.gif`) instead of a static banner.
- `demo/demo.tape` is self-contained and records the full `git reset --hard` → `rewind undo` story.
- Added `docs/social-preview.png` (1280×640) for the GitHub social card.

### Removed
- Hand-built SVG banner (`docs/demo.svg`) and its `files` entry.

## [0.1.0] — 2026-12-05

First public release.

### Added
- Automatic snapshots via shell hooks for **zsh, bash, fish and PowerShell**
- Pre-command snapshots through a `git` wrapper, so `git reset --hard`, `git clean -fd` and friends are recoverable
- Exact restore of working tree **and** staging area (byte-for-byte `.git/index` copy)
- Untracked file capture and removal on restore
- `rewind undo` — roll back the last change, including branch pointer moves
- `rewind restore <n>` with `--dry-run`, `--with-head`, `--no-safety`
- `rewind diff`, `rewind show`, `rewind list`, `rewind status`, `rewind doctor`
- `rewind prune --keep` / `--max-age`
- `rewind watch` — file-watcher mode for shell-less environments
- Safety snapshot before every restore, reusing an identical snapshot when possible
- Snapshots stored behind `refs/rewind/*`, surviving `git gc --prune=now`
- Cross-process lock so hooks, watcher and CLI cannot race
- `--json` output for `list`, `show` and `status`
- Zero runtime dependencies

### Known limitations
- Each git worktree has its own store
- Submodules are captured as gitlinks, not recursed into
- Ignored files are skipped unless `--include-ignored` is passed
