import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { git, gitOrNull } from './git.js';
import {
  acquireLock,
  appendJournal,
  indexFileFor,
  initStore,
  nextSeq,
  readJournal,
  refFor,
  refPrefix,
  storePaths,
} from './store.js';
import { unlinkQuiet } from './util.js';

const DEFAULT_LABELS = {
  manual: 'manual checkpoint',
  auto: 'auto snapshot',
  'pre-git': 'before git',
  'pre-restore': 'before restore',
  watch: 'file watcher',
  init: 'initial snapshot',
};

function sha1(buf) {
  return crypto.createHash('sha1').update(buf).digest('hex');
}

export function indexPath(repo) {
  return path.join(repo.gitDir, 'index');
}

function indexHash(repo) {
  try {
    return sha1(fs.readFileSync(indexPath(repo)));
  } catch {
    return 'none';
  }
}

/**
 * Build a tree object that represents the full working tree:
 * tracked files, staged changes and untracked-but-not-ignored files.
 *
 * This uses a throwaway index so the real index (the user's staging area)
 * is never touched.
 */
export function computeTree(repo, { includeIgnored = false, tmp = null } = {}) {
  const p = initStore(repo);
  const tmpIndex = tmp || path.join(p.tmp, `index-${process.pid}-${Date.now()}`);
  unlinkQuiet(tmpIndex);
  const env = { GIT_INDEX_FILE: tmpIndex };
  const cleanup = () => unlinkQuiet(tmpIndex);

  try {
    const head = gitOrNull(['rev-parse', '--verify', 'HEAD'], { cwd: repo.root });
    if (head) git(['read-tree', head.trim()], { cwd: repo.root, env });
    else git(['read-tree', '--empty'], { cwd: repo.root, env });

    const addArgs = includeIgnored
      ? ['add', '-A', '-f', '--', '.']
      : ['add', '-A', '--', '.'];

    const added = git(addArgs, { cwd: repo.root, env, allowFail: true });
    if (added.code !== 0) {
      // A single unreadable file must not block the whole snapshot.
      git(['add', '-A', '--ignore-errors', '--', '.'], {
        cwd: repo.root,
        env,
        allowFail: true,
      });
    }

    const tree = git(['write-tree'], { cwd: repo.root, env }).stdout.trim();
    if (!/^[0-9a-f]{40,64}$/.test(tree)) throw new Error('git write-tree returned no tree');
    return tree;
  } finally {
    cleanup();
  }
}

export function currentTree(repo, opts) {
  return computeTree(repo, opts);
}

/** Tree of the staged (index) state, independent of stat-cache noise. */
export function stagedTreeOf(repo) {
  const r = gitOrNull(['write-tree'], { cwd: repo.root });
  return r ? r.trim() : null;
}

export function currentState(repo, { tree = null } = {}) {
  const head = repoHeadState(repo);
  return {
    tree: tree || computeTree(repo),
    stagedTree: stagedTreeOf(repo),
    head: head.head || null,
  };
}

function statFiles(repo, tree) {
  const out = gitOrNull(['ls-tree', '-r', '--name-only', tree], { cwd: repo.root });
  if (!out) return 0;
  return out.split('\n').filter(Boolean).length;
}

function diffStats(repo, fromTree, toTree) {
  if (!fromTree) return { files: statFiles(repo, toTree), add: 0, del: 0 };
  const out = gitOrNull(['diff-tree', '-r', '--numstat', '--no-renames', fromTree, toTree], {
    cwd: repo.root,
  });
  if (!out) return { files: 0, add: 0, del: 0 };
  let files = 0;
  let add = 0;
  let del = 0;
  for (const line of out.split('\n')) {
    if (!line.trim()) continue;
    const [a, d] = line.split('\t');
    files += 1;
    if (a !== '-') add += Number(a) || 0;
    if (d !== '-') del += Number(d) || 0;
  }
  return { files, add, del };
}

function repoHeadState(repo) {
  const head = gitOrNull(['rev-parse', '--verify', '-q', 'HEAD'], { cwd: repo.root });
  const branchRaw = gitOrNull(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repo.root });
  const branch = branchRaw ? branchRaw.trim() : null;
  return {
    head: head ? head.trim() : null,
    branch: branch || null,
    detached: branch === 'HEAD',
  };
}

/**
 * Cheap "has anything changed?" fingerprint. Avoids a full `git add -A`
 * scan on every prompt when the tree is untouched.
 */
export function dirtyFingerprint(repo) {
  const head = repoHeadState(repo);
  const status = git(
    ['status', '--porcelain', '-z', '--untracked-files=normal'],
    { cwd: repo.root, allowFail: true }
  ).stdout;

  const parts = [status, indexHash(repo), head.head || 'unborn'];

  // Status alone cannot see a second edit to the same modified file, so mix
  // in cheap stat data for every path git reported.
  if (status) {
    for (const record of status.split('\0')) {
      const rel = record.slice(3);
      if (!rel) continue;
      try {
        const st = fs.statSync(path.join(repo.root, rel));
        parts.push(`${rel}:${st.size}:${Math.round(st.mtimeMs)}`);
      } catch {
        parts.push(`${rel}:missing`);
      }
    }
  }

  return sha1(parts.join('\n'));
}

/**
 * Capture a snapshot. Returns { skipped, reason, entry }.
 */
export function takeSnapshot(repo, opts = {}) {
  const {
    trigger = 'manual',
    label = '',
    includeIgnored = false,
    force = false,
    skipLock = false,
  } = opts;

  const release = skipLock ? null : acquireLock(repo);
  if (!skipLock && !release) {
    return { skipped: true, reason: 'busy', entry: null };
  }

  try {
    return takeSnapshotUnlocked(repo, { trigger, label, includeIgnored, force, opts });
  } finally {
    if (release) release();
  }
}

function takeSnapshotUnlocked(repo, { trigger, label, includeIgnored, force, opts }) {
  initStore(repo);
  const entries = readJournal(repo);
  const prev = entries.length ? entries[entries.length - 1] : null;

  const fingerprint = opts.fingerprint ?? dirtyFingerprint(repo);
  if (!force && prev && prev.fingerprint === fingerprint) {
    return { skipped: true, reason: 'unchanged', entry: prev };
  }

  const tree = computeTree(repo, { includeIgnored });
  const idxHash = indexHash(repo);
  const stagedTree = stagedTreeOf(repo);

  if (!force && prev && prev.tree === tree && prev.indexHash === idxHash) {
    return { skipped: true, reason: 'unchanged', entry: prev };
  }

  const head = repoHeadState(repo);
  const stats = diffStats(repo, prev ? prev.tree : null, tree);
  const seq = nextSeq(entries);

  // Keep the exact staging area so restoring reproduces staged vs unstaged.
  const idxFile = indexFileFor(repo, seq);
  let savedIndex = false;
  try {
    fs.copyFileSync(indexPath(repo), idxFile);
    savedIndex = true;
  } catch {
    /* unreadable index: fall back to a fully staged restore */
  }

  const entry = {
    seq,
    ts: Math.floor(Date.now() / 1000),
    tree,
    head: head.head,
    branch: head.branch,
    detached: head.detached,
    trigger,
    label: (label || DEFAULT_LABELS[trigger] || trigger).slice(0, 120),
    files: stats.files,
    add: stats.add,
    del: stats.del,
    indexHash: idxHash,
    stagedTree,
    fingerprint,
    indexFile: savedIndex ? `${seq}.index` : null,
    includeIgnored,
  };

  // Store the tree in the object database and make it reachable so `git gc`
  // never destroys it.
  git(['update-ref', refFor(repo, seq), tree], { cwd: repo.root });
  git(['update-ref', `${refPrefix(repo)}/latest`, tree], {
    cwd: repo.root,
    allowFail: true,
  });

  appendJournal(repo, entry);
  return { skipped: false, entry };
}

export function markTick(repo) {
  const p = storePaths(repo);
  try {
    fs.writeFileSync(p.lastTick, String(Date.now()));
  } catch {
    /* non fatal */
  }
}

export function lastTickAge(repo) {
  try {
    const t = Number(fs.readFileSync(storePaths(repo).lastTick, 'utf8'));
    return Date.now() - t;
  } catch {
    return Infinity;
  }
}

/**
 * Newest snapshot that differs from the current state.
 * Content, index (staging) and HEAD all count, so `git add` alone is undoable.
 */
export function findUndoTarget(repo, entries = readJournal(repo), cur = null) {
  if (entries.length === 0) return null;
  const c = cur || currentState(repo);
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const e = entries[i];
    const sameTree = e.tree === c.tree;
    const sameStaged = e.stagedTree ? e.stagedTree === c.stagedTree : true;
    const sameHead = (e.head || null) === (c.head || null);
    if (!(sameTree && sameStaged && sameHead)) return e;
  }
  return null;
}

export function diffTrees(repo, fromTree, toTree, { statOnly = false } = {}) {
  const args = ['diff', '--no-color', '--no-ext-diff'];
  if (statOnly) args.push('--stat');
  args.push(fromTree, toTree);
  return git(args, { cwd: repo.root, allowFail: true });
}
