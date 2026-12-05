import fs from 'node:fs';
import path from 'node:path';

const IGNORE = [
  /[\\/]\.git[\\/](objects|logs|rewind|lfs|modules)[\\/]/,
  /[\\/]node_modules[\\/]/,
  /[\\/]\.venv[\\/]/,
  /[\\/]target[\\/]debug[\\/]/,
];

function shouldIgnore(p) {
  return IGNORE.some((re) => re.test(p));
}

/**
 * Watch the work tree and fire `onChange` after a quiet period.
 * Falls back to polling where recursive fs.watch is unavailable.
 */
export function watchRepo(repo, { debounce = 1200, onChange, onError } = {}) {
  let timer = null;
  let closed = false;
  let lastFire = 0;

  const fire = () => {
    if (closed) return;
    const now = Date.now();
    if (now - lastFire < 250) return;
    lastFire = now;
    try {
      onChange();
    } catch (err) {
      if (onError) onError(err);
    }
  };

  const schedule = () => {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(fire, debounce);
  };

  let watcher = null;
  let poller = null;

  try {
    watcher = fs.watch(repo.root, { recursive: true }, (_event, filename) => {
      if (!filename) return schedule();
      const p = String(filename);
      if (shouldIgnore(p)) return;
      schedule();
    });
    watcher.on('error', () => {
      /* keep the process alive; polling below is the backup */
    });
  } catch {
    watcher = null;
  }

  if (!watcher) {
    // Portable fallback: cheap fingerprint polling.
    let last = null;
    poller = setInterval(() => {
      let stamp;
      try {
        const st = fs.statSync(path.join(repo.gitDir, 'index'));
        stamp = `${st.mtimeMs}:${st.size}`;
      } catch {
        stamp = 'none';
      }
      if (last !== null && stamp !== last) schedule();
      last = stamp;
    }, Math.max(400, Math.floor(debounce / 2)));
    poller.unref?.();
  }

  return {
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      if (watcher) {
        try {
          watcher.close();
        } catch {
          /* ignore */
        }
      }
      if (poller) clearInterval(poller);
    },
    mode: watcher ? 'fs.watch' : 'polling',
  };
}
