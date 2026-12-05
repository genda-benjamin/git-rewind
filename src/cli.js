import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { findRepo, git, gitVersion } from './git.js';
import {
  currentTree,
  dirtyFingerprint,
  findUndoTarget,
  lastTickAge,
  markTick,
  takeSnapshot,
} from './snapshot.js';
import { restoreSnapshot } from './restore.js';
import {
  acquireLock,
  indexFileFor,
  readJournal,
  refFor,
  refPrefix,
  removeSnapshotData,
  resolveSnapshot,
  rewriteJournal,
  storePaths,
  storeSize,
} from './store.js';
import { detectShell, hookInstalled, installBlock, rcFileFor, uninstallBlock, blockFor } from './shell.js';
import { watchRepo } from './watch.js';
import {
  bold,
  cyan,
  dim,
  green,
  header,
  isoTime,
  red,
  renderList,
  renderShow,
  repoName,
  yellow,
} from './ui.js';
import { VERSION, durationToMs, humanBytes, pad, relativeTime } from './util.js';

const BOOL_FLAGS = new Set([
  'json',
  'stat',
  'dry-run',
  'force',
  'all',
  'print',
  'quiet',
  'yes',
  'no-head',
  'with-head',
  'include-ignored',
  'no-git-wrapper',
  'uninstall',
  'verbose',
  'help',
  'version',
]);

function parseArgs(argv) {
  const flags = {};
  const pos = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--') {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const [rawKey, inline] = a.slice(2).split('=');
      if (inline !== undefined) {
        flags[rawKey] = inline;
      } else if (BOOL_FLAGS.has(rawKey)) {
        flags[rawKey] = true;
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) {
          flags[rawKey] = next;
          i += 1;
        } else {
          flags[rawKey] = true;
        }
      }
      continue;
    }
    if (a.startsWith('-') && a.length > 1 && a !== '-') {
      const key = a.slice(1);
      if (key === 'h') flags.help = true;
      else if (key === 'v') flags.version = true;
      else if (key === 'n' || key === 'm') {
        flags[key] = argv[i + 1];
        i += 1;
      } else flags[key] = true;
      continue;
    }
    pos.push(a);
  }
  return { flags, pos };
}

function out(s = '') {
  process.stdout.write(`${s}\n`);
}

function fail(msg, code = 1) {
  process.stderr.write(`${red('rewind:')} ${msg}\n`);
  return code;
}

function requireRepo(flags) {
  let repo;
  try {
    repo = findRepo();
  } catch (err) {
    if (flags && flags.json) return { error: err };
    return { error: err };
  }
  if (!repo) return { error: null };
  return { repo };
}

function inRepoOrExplain(flags) {
  const { repo, error } = requireRepo(flags);
  if (error) {
    fail(error.message);
    return null;
  }
  if (!repo) {
    fail('not inside a git repository (run this from a project folder)');
    return null;
  }
  return repo;
}

/* ------------------------------------------------------------------ list */

function cmdList(flags) {
  const repo = inRepoOrExplain(flags);
  if (!repo) return 1;
  const entries = readJournal(repo);

  if (flags.json) {
    out(JSON.stringify(entries, null, 2));
    return 0;
  }

  const limit = Number(flags.limit ?? flags.n ?? 20);
  out(
    renderList(entries, {
      root: repo.root,
      limit: Number.isFinite(limit) ? limit : 20,
      showAll: Boolean(flags.all),
    })
  );
  if (entries.length === 0) {
    out(dim('\n  tip: `rewind init` turns on automatic snapshots in every shell.'));
  }
  return 0;
}

/* ------------------------------------------------------------------ show */

function fileStatsFor(repo, entry, entries) {
  const idx = entries.findIndex((e) => e.seq === entry.seq);
  const prev = idx > 0 ? entries[idx - 1] : null;
  const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
  const args = [
    'diff-tree',
    '-r',
    '--numstat',
    '--no-renames',
    prev ? prev.tree : EMPTY_TREE,
    entry.tree,
  ];

  const r = git(args, { cwd: repo.root, allowFail: true });
  const rows = [];
  for (const line of r.stdout.split('\n')) {
    if (!line.trim()) continue;
    const [a, d, p] = line.split('\t');
    if (!p) continue;
    rows.push({
      path: p,
      add: a === '-' ? 0 : Number(a) || 0,
      del: d === '-' ? 0 : Number(d) || 0,
    });
  }
  rows.sort((x, y) => y.add + y.del - (x.add + x.del));
  return rows;
}

function cmdShow(flags, pos) {
  const repo = inRepoOrExplain(flags);
  if (!repo) return 1;
  const entries = readJournal(repo);
  const entry = resolveSnapshot(repo, pos[0] ?? '@0', entries);
  if (!entry) {
    out(`no snapshot matches ${bold(String(pos[0] ?? '@0'))}`);
    return 1;
  }
  if (flags.json) {
    out(JSON.stringify(entry, null, 2));
    return 0;
  }
  out(renderShow(entry, { root: repo.root, fileStats: fileStatsFor(repo, entry, entries) }));
  return 0;
}

/* ------------------------------------------------------------------ diff */

function cmdDiff(flags, pos) {
  const repo = inRepoOrExplain(flags);
  if (!repo) return 1;
  const entries = readJournal(repo);
  if (!entries.length) {
    out(dim('no snapshots yet — nothing to diff'));
    return 1;
  }

  let fromTree;
  let toTree;
  let fromLabel;
  let toLabel;

  if (pos.length === 0) {
    if (entries.length < 2) {
      out(dim('only one snapshot so far — nothing to compare'));
      return 1;
    }
    const a = entries[entries.length - 2];
    const b = entries[entries.length - 1];
    fromTree = a.tree;
    toTree = b.tree;
    fromLabel = `#${a.seq}`;
    toLabel = `#${b.seq}`;
  } else {
    const a = resolveSnapshot(repo, pos[0], entries);
    if (!a) {
      out(`no snapshot matches ${bold(pos[0])}`);
      return 1;
    }
    fromTree = a.tree;
    fromLabel = `#${a.seq}`;
    if (pos[1]) {
      const b = resolveSnapshot(repo, pos[1], entries);
      if (!b) {
        out(`no snapshot matches ${bold(pos[1])}`);
        return 1;
      }
      toTree = b.tree;
      toLabel = `#${b.seq}`;
    } else {
      toTree = currentTree(repo);
      toLabel = 'working tree';
    }
  }

  if (fromTree === toTree) {
    out(dim(`${fromLabel} and ${toLabel} are identical`));
    return 0;
  }

  out(dim(`# ${fromLabel} → ${toLabel}`));
  const args = ['diff', '--no-color', '--no-ext-diff', '--no-renames'];
  if (flags.stat) args.push('--stat');
  args.push(fromTree, toTree);
  const r = git(args, { cwd: repo.root, allowFail: true });
  process.stdout.write(r.stdout);
  return 0;
}

/* --------------------------------------------------------------- restore */

function describeRemoved(res) {
  const n = res.removedUntracked?.length || 0;
  return n ? `${n} untracked file${n === 1 ? '' : 's'} removed` : '';
}

function printRestore(res, fromUndo) {
  const e = res.entry;
  out(
    `${fromUndo ? '↩' : '✓'} ${bold(`snapshot #${e.seq}`)} ${dim(
      `(${relativeTime(e.ts)}, ${e.label})`
    )}`
  );
  const bits = [];
  if (e.files) bits.push(`${e.files} file${e.files === 1 ? '' : 's'}`);
  if (res.indexMode === 'exact') bits.push('staging area restored');
  if (res.removedUntracked?.length) bits.push(describeRemoved(res));
  if (bits.length) out(`  ${bits.join(dim(' · '))}`);

  if (res.head?.moved) {
    const where = res.head.detached ? 'detached HEAD' : res.head.branch;
    out(`  ${green('branch')} ${where} ← ${res.head.to.slice(0, 7)}`);
  } else if (
    res.head?.reason &&
    !['not requested', 'HEAD unchanged'].includes(res.head.reason)
  ) {
    out(`  ${yellow('head')} not moved: ${res.head.reason}`);
  }

  if (res.safetyEntry) {
    out(
      dim(
        `  safety   your pre-restore state is snapshot #${res.safetyEntry.seq} (rewind restore ${res.safetyEntry.seq} to go back)`
      )
    );
  }
}

function cmdRestore(flags, pos) {
  const repo = inRepoOrExplain(flags);
  if (!repo) return 1;
  const entries = readJournal(repo);
  if (!entries.length) {
    out(dim('no snapshots to restore'));
    return 1;
  }
  const entry = resolveSnapshot(repo, pos[0] ?? '@0', entries);
  if (!entry) {
    out(`no snapshot matches ${bold(String(pos[0] ?? '@0'))}`);
    return 1;
  }

  const withHead = Boolean(flags['with-head']) && !flags['no-head'];

  if (flags['dry-run']) {
    const res = restoreSnapshot(repo, entry, { dryRun: true, withHead });
    if (!res.patch) {
      out(dim('working tree already matches this snapshot'));
      return 0;
    }
    out(dim(`# would apply these changes to reach #${entry.seq}`));
    process.stdout.write(res.patch);
    return 0;
  }

  const res = restoreSnapshot(repo, entry, {
    dryRun: false,
    withHead,
    safety: !flags['no-safety'],
  });
  printRestore(res, false);
  return 0;
}

function cmdUndo(flags) {
  const repo = inRepoOrExplain(flags);
  if (!repo) return 1;
  const entries = readJournal(repo);
  if (!entries.length) {
    out(dim('nothing to undo — no snapshots yet (run `rewind init`)'));
    return 1;
  }

  const target = findUndoTarget(repo, entries);
  if (!target) {
    out(dim('nothing to undo — the working tree already matches every snapshot'));
    return 0;
  }

  const withHead = !flags['no-head'];

  if (flags['dry-run']) {
    const res = restoreSnapshot(repo, target, { dryRun: true });
    out(dim(`# undo would restore #${target.seq} (${relativeTime(target.ts)})`));
    process.stdout.write(res.patch || '');
    return 0;
  }

  const res = restoreSnapshot(repo, target, { withHead, safety: true });
  printRestore(res, true);
  return 0;
}

/* ------------------------------------------------------------------ tick */

const TICK_THROTTLE_MS = 200;

// Snapshotting before a read-only command is pure overhead.
const READ_ONLY_GIT = new Set([
  'status',
  'log',
  'diff',
  'show',
  'branch',
  'remote',
  'fetch',
  'rev-parse',
  'blame',
  'grep',
  'describe',
  'ls-files',
  'shortlog',
  'whatchanged',
  'help',
  'version',
]);

function cmdTick(flags) {
  const repo = findRepo(process.cwd());
  if (!repo) return 0;

  const trigger = flags.trigger || 'prompt';
  const label = flags.label || '';
  const gitCmd = String(flags['git-cmd'] || '').trim();

  if (trigger === 'pre-git' && READ_ONLY_GIT.has(gitCmd)) return 0;
  if (trigger !== 'pre-git' && lastTickAge(repo) < TICK_THROTTLE_MS) return 0;

  const fp = dirtyFingerprint(repo);
  const entries = readJournal(repo);
  const prev = entries.length ? entries[entries.length - 1] : null;
  if (prev && prev.fingerprint === fp && !flags.force) {
    markTick(repo);
    return 0;
  }

  const res = takeSnapshot(repo, {
    trigger,
    label,
    includeIgnored: Boolean(flags['include-ignored']),
    fingerprint: fp,
  });
  markTick(repo);

  if (flags.verbose) {
    if (res.skipped) out(dim(`rewind: unchanged (${res.reason})`));
    else out(dim(`rewind: snapshot #${res.entry.seq} (${trigger})`));
  }
  return 0;
}

/* ----------------------------------------------------------------- watch */

function cmdWatch(flags) {
  const repo = inRepoOrExplain(flags);
  if (!repo) return 1;

  const debounce = Number(flags.debounce || flags.d) || 1200;
  const quiet = Boolean(flags.quiet);

  const snap = () => {
    const res = takeSnapshot(repo, { trigger: 'watch' });
    if (!res.skipped && !quiet) {
      out(
        dim(
          `  ${isoTime(res.entry.ts).slice(11)}  snapshot #${res.entry.seq}  ${
            res.entry.files
          } file${res.entry.files === 1 ? '' : 's'}`
        )
      );
    }
  };

  out(
    header('rewind watch', repoName(repo.root)) +
      '\n' +
      dim(`  watching for changes · debounce ${debounce}ms · ctrl-c to stop`)
  );
  snap();

  const handle = watchRepo(repo, {
    debounce,
    onChange: snap,
    onError: (err) => {
      if (!quiet) process.stderr.write(`${red('rewind:')} ${err.message}\n`);
    },
  });

  if (!quiet) out(dim(`  mode: ${handle.mode}`));

  const stop = () => {
    handle.close();
    out(dim('\n  stopped.'));
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  return null; // keeps the process alive
}

/* ----------------------------------------------------------------- prune */

function cmdPrune(flags) {
  const repo = inRepoOrExplain(flags);
  if (!repo) return 1;
  const entries = readJournal(repo);
  if (!entries.length) {
    out(dim('no snapshots to prune'));
    return 0;
  }

  const keep = Number(flags.keep ?? 500);
  const maxAgeMs = flags['max-age'] ? durationToMs(flags['max-age']) : null;
  if (flags['max-age'] && maxAgeMs === null) {
    return fail(`invalid --max-age value: ${flags['max-age']}`);
  }
  const cutoff = maxAgeMs === null ? null : Date.now() - maxAgeMs;

  const keepSet = new Set(
    entries.slice(Math.max(0, entries.length - (Number.isFinite(keep) ? keep : 500))).map((e) => e.seq)
  );

  const removed = [];
  const kept = [];
  for (const e of entries) {
    const tooOld = cutoff !== null && e.ts * 1000 < cutoff;
    if (tooOld || !keepSet.has(e.seq)) removed.push(e);
    else kept.push(e);
  }

  if (!removed.length) {
    out(dim(`nothing to prune (${entries.length} snapshots, keep=${keep})`));
    return 0;
  }

  for (const e of removed) {
    git(['update-ref', '-d', refFor(repo, e.seq)], { cwd: repo.root, allowFail: true });
    removeSnapshotData(repo, e);
  }

  rewriteJournal(repo, kept);
  if (kept.length) {
    git(['update-ref', `${refPrefix(repo)}/latest`, kept[kept.length - 1].tree], {
      cwd: repo.root,
      allowFail: true,
    });
  } else {
    git(['update-ref', '-d', `${refPrefix(repo)}/latest`], {
      cwd: repo.root,
      allowFail: true,
    });
  }

  out(
    `${green('✓')} pruned ${bold(String(removed.length))} snapshot${
      removed.length === 1 ? '' : 's'
    }, kept ${bold(String(kept.length))} ${dim(`(${humanBytes(storeSize(repo))} on disk)`)}`
  );
  return 0;
}

/* ---------------------------------------------------------------- status */

function cmdStatus(flags) {
  const repo = inRepoOrExplain(flags);
  if (!repo) return 1;
  const entries = readJournal(repo);
  const newest = entries.length ? entries[entries.length - 1] : null;
  const oldest = entries.length ? entries[0] : null;
  const shell = detectShell();
  const installed = hookInstalled(shell, flags.rc);

  if (flags.json) {
    out(
      JSON.stringify(
        {
          repo: repo.root,
          snapshots: entries.length,
          newest: newest || null,
          oldest: oldest || null,
          storageBytes: storeSize(repo),
          shell,
          hookInstalled: installed,
        },
        null,
        2
      )
    );
    return 0;
  }

  out(header('rewind', `v${VERSION}`));
  out('');
  const row = (k, v) => out(`  ${dim(pad(k, 11))}  ${v}`);
  row('repo', repo.root);
  row(
    'snapshots',
    entries.length
      ? `${bold(String(entries.length))} ${dim(
          `(newest ${relativeTime(newest.ts)}, oldest ${relativeTime(oldest.ts)})`
        )}`
      : dim('none yet'))
  ;
  row('storage', humanBytes(storeSize(repo)));
  row(
    'hooks',
    installed ? `${shell} ${green('installed')} ${dim(rcFileFor(shell))}` : dim(`${shell} — not installed`)
  );
  if (!installed) out(dim('\n  run `rewind init` to enable automatic snapshots'));
  return 0;
}

/* ------------------------------------------------------------------ init */

function cmdInit(flags) {
  const repo = findRepo(process.cwd());
  const shell = flags.shell || detectShell();
  const rcFile = flags.rc ? path.resolve(String(flags.rc)) : undefined;

  if (flags.uninstall) {
    const res = uninstallBlock(shell, { rcFile });
    if (!res.ok) return fail(res.reason || 'could not uninstall hooks');
    out(
      res.removed
        ? `${green('✓')} removed git-rewind hooks from ${bold(res.rc)}`
        : `${dim('no git-rewind hooks found in')} ${res.rc}`
    );
    return 0;
  }

  if (flags.print) {
    const block = blockFor(shell, { gitWrapper: !flags['no-git-wrapper'] });
    if (!block) return fail(`unsupported shell: ${shell} (try --shell bash|zsh|fish|powershell)`);
    out(block);
    return 0;
  }

  const res = installBlock(shell, { gitWrapper: !flags['no-git-wrapper'], rcFile });
  if (!res.ok) return fail(res.reason || 'could not install hooks');

  out(`${green('✓')} hooks installed for ${bold(shell)} → ${dim(res.rc)}`);

  if (repo) {
    const snap = takeSnapshot(repo, { trigger: 'init', label: 'initial snapshot' });
    if (!snap.skipped) {
      out(`${green('✓')} baseline snapshot #${snap.entry.seq} in ${repoName(repo.root)}`);
    }
  } else {
    out(dim('  (not in a git repo right now — hooks apply to any repo you enter)'));
  }

  out('');
  const reload = shell === 'powershell' ? `. ${res.rc}` : `source ${res.rc}`;
  out(`  Restart your shell, or run:  ${bold(reload)}`);
  out(`  Then: ${bold('rewind')} lists snapshots, ${bold('rewind undo')} rolls back the last change.`);
  out(dim(`\n  If \`rewind\` is not on your PATH yet: npm install -g git-rewind-cli`));
  return 0;
}

/* ---------------------------------------------------------------- doctor */

function cmdDoctor(flags) {
  const checks = [];
  const add = (ok, label, detail = '') => checks.push({ ok, label, detail });

  const gv = gitVersion();
  add(Boolean(gv), 'git', gv || 'not found');
  add(true, 'node', `v${process.versions.node}`);

  let repo = null;
  try {
    repo = findRepo(process.cwd());
  } catch (err) {
    add(false, 'repository', err.message);
  }
  if (repo) {
    add(true, 'repository', `${repo.root} (git dir ${repo.gitDir})`);
    try {
      fs.mkdirSync(storePaths(repo).dir, { recursive: true });
      add(true, 'store', storePaths(repo).dir);
    } catch (err) {
      add(false, 'store', `not writable: ${err.message}`);
    }
    const entries = readJournal(repo);
    add(true, 'snapshots', `${entries.length}`);
    const refs = git(['for-each-ref', '--format=%(refname)', 'refs/rewind/'], {
      cwd: repo.root,
      allowFail: true,
    });
    add(true, 'refs', `${refs.stdout.split('\n').filter(Boolean).length}`);
  } else if (!checks.some((c) => c.label === 'repository')) {
    add(false, 'repository', 'not inside a git repository');
  }

  const shell = detectShell();
  const hooked = hookInstalled(shell, flags.rc);
  add(hooked, `hook (${shell})`, hooked ? rcFileFor(shell) : 'run `rewind init`');

  const okCount = checks.filter((c) => c.ok).length;
  if (flags.json) {
    out(JSON.stringify({ ok: okCount === checks.length, checks }, null, 2));
  } else {
    out(header('rewind doctor', `${okCount}/${checks.length} checks ok`));
    out('');
    for (const c of checks) {
      const mark = c.ok ? green('✓') : yellow('!');
      out(`  ${mark} ${pad(c.label, 14)} ${dim(c.detail)}`);
    }
  }
  return okCount === checks.length ? 0 : 0;
}

/* ---------------------------------------------------------------- status */

const HELP = `
${bold('rewind')} ${dim('— automatic undo for git')}

${bold('USAGE')}
  rewind <command> [options]

${bold('COMMANDS')}
  ${cyan('init')}                 install shell hooks (snapshots before every command)
  ${cyan('list')}                 list snapshots                    ${dim('ls')}
  ${cyan('show')} <n>             show details for one snapshot
  ${cyan('diff')} [a] [b]         diff snapshots (default: previous → current)
  ${cyan('restore')} <n>          restore a snapshot
  ${cyan('undo')}                  roll back the last change
  ${cyan('snapshot')}              take a snapshot now                ${dim('snap')}
  ${cyan('watch')}                 snapshot continuously while it runs
  ${cyan('prune')}                 delete old snapshots
  ${cyan('status')}                repository + hook status
  ${cyan('doctor')}                diagnose the setup

${bold('OPTIONS')}
  -n, --limit <n>     how many snapshots to list ${dim('(default 20)')}
      --all           show every snapshot
      --json          machine readable output
      --stat          diffstat instead of a full patch
      --dry-run       show what a restore would change
      --with-head     also move the branch back ${dim('(restore only)')}
      --no-head       never move the branch back ${dim('(undo only)')}
      --keep <n>      snapshots to keep when pruning ${dim('(default 500)')}
      --max-age <age> prune snapshots older than 30d / 12h / 90m
      --shell <name>  bash | zsh | fish | powershell
      --print         print the shell hook instead of installing it
      --uninstall     remove the shell hooks
  -h, --help          show this help
  -v, --version       print the version

${bold('EXAMPLES')}
  ${dim('$')} rewind init                 ${dim('# one-time setup')}
  ${dim('$')} git reset --hard HEAD~3     ${dim('# oh no')}
  ${dim('$')} rewind undo                 ${dim('# everything is back')}
  ${dim('$')} rewind diff @1              ${dim('# what changed since the last snapshot?')}
  ${dim('$')} rewind restore 12 --with-head

${dim('Every snapshot also stores the staging area and untracked files.')}
${dim('Restoring takes a safety snapshot first, so undo is itself undoable.')}
`;

/* ------------------------------------------------------------------ main */

export function main(argv) {
  const { flags, pos } = parseArgs(argv);
  const cmd = pos.shift();

  if (flags.version || cmd === 'version') {
    out(VERSION);
    return 0;
  }
  if (flags.help && !cmd) {
    out(HELP.replace(/^\n/, ''));
    return 0;
  }

  try {
    switch (cmd) {
      case undefined:
        return cmdList(flags);
      case 'list':
      case 'ls':
        return cmdList(flags);
      case 'show':
        return cmdShow(flags, pos);
      case 'diff':
        return cmdDiff(flags, pos);
      case 'restore':
        return cmdRestore(flags, pos);
      case 'undo':
        return cmdUndo(flags);
      case 'snapshot':
      case 'snap': {
        const repo = inRepoOrExplain(flags);
        if (!repo) return 1;
        const res = takeSnapshot(repo, {
          trigger: 'manual',
          label: flags.label || flags.m || '',
          includeIgnored: Boolean(flags['include-ignored']),
          force: Boolean(flags.force),
        });
        if (res.skipped) {
          if (flags.json) out(JSON.stringify({ skipped: true, reason: res.reason }, null, 2));
          else
            out(
              dim(
                `no changes since #${res.entry ? res.entry.seq : '—'} ${dim(
                  '(use --force to snapshot anyway)'
                )}`
              )
            );
          return 0;
        }
        if (flags.json) out(JSON.stringify(res.entry, null, 2));
        else
          out(
            `${green('✓')} snapshot ${bold(`#${res.entry.seq}`)} ${dim(
              `· ${res.entry.files} file${res.entry.files === 1 ? '' : 's'}`
            )}`
          );
        return 0;
      }
      case 'tick':
        return cmdTick(flags);
      case 'watch':
        return cmdWatch(flags);
      case 'prune':
        return cmdPrune(flags);
      case 'status':
        return cmdStatus(flags);
      case 'init':
        return cmdInit(flags);
      case 'uninstall': {
        const rcFile = flags.rc ? path.resolve(String(flags.rc)) : undefined;
        const res = uninstallBlock(flags.shell || detectShell(), { rcFile });
        out(res.removed ? `${green('✓')} hooks removed` : dim('no hooks found'));
        return 0;
      }
      case 'doctor':
        return cmdDoctor(flags);
      case 'help':
      case '--help':
        out(HELP.replace(/^\n/, ''));
        return 0;
      default:
        out(`${red('rewind:')} unknown command ${bold(cmd)}\n`);
        out(HELP.replace(/^\n/, ''));
        return 2;
    }
  } catch (err) {
    if (err && err.code === 'ENOGIT') {
      return fail('git is not installed or not on your PATH');
    }
    return fail(err && err.message ? err.message : String(err));
  }
}
