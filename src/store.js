import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, exists, readFileQuiet, writeFileAtomic } from './util.js';

export const MAX_JOURNAL = 5000;

export function storePaths(repo) {
  const dir = path.join(repo.gitDir, 'rewind');
  return {
    dir,
    journal: path.join(dir, 'journal.jsonl'),
    indexes: path.join(dir, 'indexes'),
    tmp: path.join(dir, 'tmp'),
    lock: path.join(dir, 'lock'),
    lastTick: path.join(dir, 'last-tick'),
  };
}

export function worktreeId(repo) {
  return crypto
    .createHash('sha1')
    .update(repo.gitDir.replace(/\\/g, '/').toLowerCase())
    .digest('hex')
    .slice(0, 10);
}

export function refPrefix(repo) {
  return `refs/rewind/${worktreeId(repo)}`;
}

export function refFor(repo, seq) {
  return `${refPrefix(repo)}/snap/${seq}`;
}

export function indexFileFor(repo, seq) {
  return path.join(storePaths(repo).indexes, `${seq}.index`);
}

export function initStore(repo) {
  const p = storePaths(repo);
  ensureDir(p.dir);
  ensureDir(p.indexes);
  ensureDir(p.tmp);
  return p;
}

export function readJournal(repo) {
  const p = storePaths(repo);
  const raw = readFileQuiet(p.journal);
  if (!raw) return [];
  const out = [];
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try {
      const entry = JSON.parse(t);
      if (entry && Number.isInteger(entry.seq) && entry.tree) out.push(entry);
    } catch {
      // A torn trailing line must never break recovery; skip and continue.
    }
  }
  out.sort((a, b) => a.seq - b.seq);
  return out;
}

export function appendJournal(repo, entry) {
  const p = initStore(repo);
  fs.appendFileSync(p.journal, `${JSON.stringify(entry)}\n`);
}

export function rewriteJournal(repo, entries) {
  const p = initStore(repo);
  const body = entries.map((e) => JSON.stringify(e)).join('\n');
  writeFileAtomic(p.journal, body ? `${body}\n` : '');
}

export function nextSeq(entries) {
  let max = 0;
  for (const e of entries) if (e.seq > max) max = e.seq;
  return max + 1;
}

/**
 * Resolve a user supplied snapshot reference.
 * Accepts a number ("42"), "@0" (latest), "@1" (second latest) or a tree prefix.
 */
export function resolveSnapshot(repo, ref, entries = readJournal(repo)) {
  if (entries.length === 0) return null;
  const text = String(ref ?? '@0').trim();

  if (/^@\d+$/.test(text)) {
    const idx = entries.length - 1 - Number(text.slice(1));
    return entries[idx] || null;
  }
  if (/^\d+$/.test(text)) {
    const seq = Number(text);
    return entries.find((e) => e.seq === seq) || null;
  }
  const matches = entries.filter((e) => e.tree.startsWith(text) || String(e.seq) === text);
  return matches.length === 1 ? matches[0] : null;
}

export function removeSnapshotData(repo, entry) {
  const idx = indexFileFor(repo, entry.seq);
  try {
    fs.unlinkSync(idx);
  } catch {
    /* already gone */
  }
}

export function storeSize(repo) {
  const p = storePaths(repo);
  let total = 0;
  const walk = (dir) => {
    let items;
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const it of items) {
      const full = path.join(dir, it.name);
      if (it.isDirectory()) walk(full);
      else {
        try {
          total += fs.statSync(full).size;
        } catch {
          /* ignore */
        }
      }
    }
  };
  walk(p.dir);
  return total;
}

export function storeExists(repo) {
  return exists(storePaths(repo).dir);
}

/**
 * Cross-process guard. The shell hook, the watcher and a manual command can
 * all try to snapshot at once; only one should win.
 */
export function acquireLock(repo, { staleMs = 15_000 } = {}) {
  const p = initStore(repo);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const fd = fs.openSync(p.lock, 'wx');
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        try {
          fs.unlinkSync(p.lock);
        } catch {
          /* already gone */
        }
      };
    } catch (err) {
      if (err.code !== 'EEXIST') return null;
      let stat;
      try {
        stat = fs.statSync(p.lock);
      } catch {
        continue;
      }
      if (Date.now() - stat.mtimeMs > staleMs) {
        try {
          fs.unlinkSync(p.lock);
        } catch {
          /* someone else cleaned it */
        }
        continue;
      }
      return null;
    }
  }
  return null;
}
