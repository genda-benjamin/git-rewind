import fs from 'node:fs';
import path from 'node:path';
import { git, gitOrNull } from './git.js';
import { currentTree, takeSnapshot } from './snapshot.js';
import { indexFileFor, acquireLock } from './store.js';
import { exists, pruneEmptyDirs } from './util.js';

function headState(repo) {
  const head = gitOrNull(['rev-parse', '--verify', '-q', 'HEAD'], { cwd: repo.root });
  const branch = gitOrNull(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repo.root });
  return {
    head: head ? head.trim() : null,
    branch: branch ? branch.trim() : null,
  };
}

function treeExists(repo, tree) {
  return gitOrNull(['cat-file', '-e', `${tree}^{tree}`], { cwd: repo.root }) !== null;
}

/** Remove files that are untracked and not ignored by .gitignore. */
function removeExtras(repo) {
  const out = gitOrNull(['ls-files', '-o', '--exclude-standard', '-z'], {
    cwd: repo.root,
  });
  if (!out) return [];
  const removed = [];
  const dirs = new Set();
  for (const rel of out.split('\0')) {
    if (!rel) continue;
    const full = path.join(repo.root, rel);
    try {
      fs.unlinkSync(full);
      removed.push(rel);
      dirs.add(path.dirname(full));
    } catch {
      /* a locked file should not abort the restore */
    }
  }
  for (const d of dirs) pruneEmptyDirs(d, repo.root);
  return removed;
}

function restoreIndex(repo, entry) {
  const saved = indexFileFor(repo, entry.seq);
  if (exists(saved)) {
    try {
      fs.copyFileSync(saved, path.join(repo.gitDir, 'index'));
      return 'exact';
    } catch {
      /* fall through */
    }
  }
  git(['read-tree', entry.tree], { cwd: repo.root, allowFail: true });
  return 'tree';
}

function restoreHead(repo, entry) {
  const cur = headState(repo);
  if (!entry.head) return { moved: false, reason: 'snapshot has no HEAD' };
  if (entry.head === cur.head) return { moved: false, reason: 'HEAD unchanged' };

  if (entry.branch && entry.branch !== 'HEAD') {
    if (cur.branch !== entry.branch) {
      return {
        moved: false,
        reason: `on branch '${cur.branch}', snapshot was on '${entry.branch}'`,
      };
    }
    const ok = git(['update-ref', `refs/heads/${entry.branch}`, entry.head], {
      cwd: repo.root,
      allowFail: true,
    });
    if (ok.code !== 0) return { moved: false, reason: ok.stderr.trim() };
    return { moved: true, branch: entry.branch, from: cur.head, to: entry.head };
  }

  // Detached HEAD at snapshot time.
  if (cur.branch && cur.branch !== 'HEAD') {
    return {
      moved: false,
      reason: `snapshot had a detached HEAD, you are on '${cur.branch}'`,
    };
  }
  const ok = git(['update-ref', '--no-deref', 'HEAD', entry.head], {
    cwd: repo.root,
    allowFail: true,
  });
  if (ok.code !== 0) return { moved: false, reason: ok.stderr.trim() };
  return { moved: true, detached: true, from: cur.head, to: entry.head };
}

/**
 * Restore the working tree, the staging area and (optionally) HEAD from a
 * snapshot. A safety snapshot is taken first so a restore is itself undoable.
 */
export function restoreSnapshot(repo, entry, opts = {}) {
  const { dryRun = false, withHead = false, safety = true } = opts;

  if (!treeExists(repo, entry.tree)) {
    const err = new Error(
      `snapshot #${entry.seq} has been pruned from the object database`
    );
    err.code = 'EGONE';
    throw err;
  }

  if (dryRun) {
    const curTree = currentTree(repo);
    let patch = '';
    if (curTree !== entry.tree) {
      const r = git(['diff', '--no-color', '--stat', curTree, entry.tree], {
        cwd: repo.root,
        allowFail: true,
      });
      patch = r.stdout;
    }
    return { dryRun: true, patch, entry };
  }

  const release = acquireLock(repo);
  if (!release) {
    const err = new Error('another rewind operation is in progress, try again');
    err.code = 'EBUSY';
    throw err;
  }

  try {
    return restoreUnlocked(repo, entry, { withHead, safety });
  } finally {
    release();
  }
}

function restoreUnlocked(repo, entry, { withHead, safety }) {
  let safetyEntry = null;
  if (safety) {
    const res = takeSnapshot(repo, {
      trigger: 'pre-restore',
      label: `before restoring #${entry.seq}`,
      skipLock: true,
    });
    safetyEntry = res.entry;
  }

  const applied = git(['read-tree', '-u', '--reset', entry.tree], {
    cwd: repo.root,
    allowFail: true,
  });
  if (applied.code !== 0) {
    // Conflict-heavy trees occasionally need the merge form.
    git(['read-tree', '-m', '-u', '--reset', entry.tree], {
      cwd: repo.root,
      allowFail: true,
    });
  }

  const removed = removeExtras(repo);
  const indexMode = restoreIndex(repo, entry);
  git(['update-index', '--refresh', '-q'], { cwd: repo.root, allowFail: true });

  let head = { moved: false, reason: 'not requested' };
  if (withHead) head = restoreHead(repo, entry);
  if (head.moved) git(['update-index', '--refresh', '-q'], { cwd: repo.root, allowFail: true });

  return {
    dryRun: false,
    entry,
    safetyEntry,
    removedUntracked: removed,
    indexMode,
    head,
  };
}
