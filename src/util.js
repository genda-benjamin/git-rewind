import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
export const VERSION = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function exists(p) {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

export function unlinkQuiet(p) {
  try {
    fs.unlinkSync(p);
    return true;
  } catch {
    return false;
  }
}

export function readFileQuiet(p, enc = 'utf8') {
  try {
    return fs.readFileSync(p, enc);
  } catch {
    return null;
  }
}

export function writeFileAtomic(p, data) {
  const tmp = `${p}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, p);
}

/** Walk up from `from` and delete empty directories until `stopAt` (exclusive). */
export function pruneEmptyDirs(from, stopAt) {
  let cur = path.resolve(from);
  const root = path.resolve(stopAt);
  while (cur.startsWith(root) && cur !== root) {
    let entries;
    try {
      entries = fs.readdirSync(cur);
    } catch {
      return;
    }
    if (entries.length > 0) return;
    try {
      fs.rmdirSync(cur);
    } catch {
      return;
    }
    cur = path.dirname(cur);
  }
}

export function humanBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

const AGO = [
  [60, 's'],
  [3600, 'm'],
  [86400, 'h'],
  [86400 * 30, 'd'],
  [86400 * 365, 'mo'],
  [Infinity, 'y'],
];

export function relativeTime(epochSeconds) {
  const delta = Math.max(0, Date.now() / 1000 - epochSeconds);
  if (delta < 5) return 'just now';
  let prev = 1;
  for (const [limit, unit] of AGO) {
    if (delta < limit) {
      const v = Math.round(delta / prev);
      return `${v}${unit} ago`;
    }
    prev = limit;
  }
  return 'a while ago';
}

export function durationToMs(text) {
  const m = /^(\d+(?:\.\d+)?)\s*(s|m|h|d|w)?$/i.exec(String(text).trim());
  if (!m) return null;
  const n = Number(m[1]);
  const unit = (m[2] || 's').toLowerCase();
  const mult = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 }[unit];
  return Math.round(n * mult);
}

export function pad(s, width) {
  s = String(s);
  return s.length >= width ? s : s + ' '.repeat(width - s.length);
}

export function padStart(s, width) {
  s = String(s);
  return s.length >= width ? s : ' '.repeat(width - s.length) + s;
}

export function truncate(s, width) {
  s = String(s);
  return s.length <= width ? s : `${s.slice(0, Math.max(0, width - 1))}…`;
}

export function shellQuote(s) {
  if (process.platform === 'win32') return `"${String(s).replace(/"/g, '""')}"`;
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}
