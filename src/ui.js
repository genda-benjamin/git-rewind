import path from 'node:path';
import { humanBytes, pad, padStart, relativeTime, truncate } from './util.js';

const useColor =
  Boolean(process.stdout.isTTY) && !Object.hasOwn(process.env, 'NO_COLOR');

const sgr = (code) => (s) =>
  useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s);

export const bold = sgr('1');
export const dim = sgr('2');
export const red = sgr('31');
export const green = sgr('32');
export const yellow = sgr('33');
export const blue = sgr('34');
export const magenta = sgr('35');
export const cyan = sgr('36');
export const gray = sgr('90');
export const inverse = sgr('7');

export function stripAnsi(s) {
  return String(s).replace(/\x1b\[[0-9;]*m/g, '');
}

export function header(title, subtitle = '') {
  const left = `${bold(cyan(title))}`;
  return subtitle ? `${left}  ${dim(subtitle)}` : left;
}

export function repoName(root) {
  return path.basename(root) || root;
}

function changesText(entry) {
  if (!entry.files) return dim('clean');
  const files = `${entry.files} file${entry.files === 1 ? '' : 's'}`;
  const add = entry.add ? green(`+${entry.add}`) : '';
  const del = entry.del ? red(`−${entry.del}`) : '';
  const delta = [add, del].filter(Boolean).join(' ');
  return delta ? `${files} ${dim('·')} ${delta}` : files;
}

export function renderList(entries, { root, limit = 20, showAll = false } = {}) {
  const sorted = [...entries].sort((a, b) => b.seq - a.seq);
  const shown = showAll ? sorted : sorted.slice(0, limit);
  const total = entries.length;

  const lines = [];
  lines.push(
    header('rewind', `${repoName(root)} · ${total} snapshot${total === 1 ? '' : 's'}`)
  );
  lines.push('');

  if (shown.length === 0) {
    lines.push(dim('  no snapshots yet. run `rewind snapshot` or `rewind init`.'));
    return lines.join('\n');
  }

  const seqW = Math.max(3, ...shown.map((e) => String(e.seq).length));
  const whenW = 10;

  lines.push(
    dim(
      `  ${pad('#', seqW)}  ${pad('when', whenW)}  ${pad('trigger', 10)}  ${pad(
        'changes',
        22
      )}  what`
    )
  );

  shown.forEach((e, i) => {
    const marker = i === 0 ? cyan('*') : ' ';
    const when = pad(relativeTime(e.ts), whenW);
    const trig = pad(e.trigger, 10);
    const changes = pad(changesText(e), 22);
    const what = truncate(e.label || '', 44);
    lines.push(
      `${marker} ${padStart(e.seq, seqW)}  ${when}  ${dim(trig)}  ${changes}  ${what}`
    );
  });

  if (!showAll && total > shown.length) {
    lines.push(dim(`\n  … ${total - shown.length} older (--all to show, --limit N)`));
  }
  return lines.join('\n');
}

export function renderShow(entry, { root, fileStats = [] } = {}) {
  const lines = [];
  lines.push(header(`snapshot #${entry.seq}`, repoName(root)));
  lines.push('');
  const row = (k, v) => lines.push(`  ${dim(pad(k, 9))}  ${v}`);

  row('when', `${relativeTime(entry.ts)} ${dim(`(${isoTime(entry.ts)})`)}`);
  row('trigger', entry.trigger);
  row('label', entry.label || dim('—'));
  const where = entry.branch && entry.branch !== 'HEAD' ? entry.branch : 'detached HEAD';
  row('branch', `${where} ${entry.head ? dim(entry.head.slice(0, 7)) : dim('unborn')}`);
  row('changes', changesText(entry));
  row('tree', dim(entry.tree));
  row('storage', entry.indexFile ? dim(`indexes/${entry.indexFile}`) : dim('tree only'));

  if (fileStats.length) {
    lines.push('');
    const w = Math.max(...fileStats.map((f) => f.path.length), 8);
    for (const f of fileStats.slice(0, 40)) {
      const add = f.add ? green(`+${f.add}`) : '';
      const del = f.del ? red(`−${f.del}`) : '';
      lines.push(`  ${pad(f.path, Math.min(w, 60))}  ${[add, del].filter(Boolean).join(' ')}`);
    }
    if (fileStats.length > 40) lines.push(dim(`  … ${fileStats.length - 40} more`));
  }
  return lines.join('\n');
}

export function isoTime(epochSeconds) {
  const d = new Date(epochSeconds * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(
    d.getHours()
  )}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function humanAge(epochSeconds) {
  return relativeTime(epochSeconds);
}

export { humanBytes };
