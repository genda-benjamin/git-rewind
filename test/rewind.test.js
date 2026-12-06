import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  cleanup,
  commitAll,
  exists,
  git,
  initRepo,
  journal,
  read,
  rewind,
  write,
} from './helpers.js';

const repos = [];
function repo() {
  const r = initRepo();
  repos.push(r);
  return r;
}

test.after(() => {
  for (const r of repos) cleanup(r);
});

test('snapshot captures tracked changes, staging and untracked files', () => {
  const r = repo();
  write(r, 'a.txt', 'one\n');
  write(r, 'b.txt', 'keep\n');
  commitAll(r);

  write(r, 'a.txt', 'two\n');
  write(r, 'new.txt', 'fresh\n');
  write(r, 'staged.txt', 'staged\n');
  git(r, 'add', 'staged.txt');

  const res = rewind(r, 'snapshot', '-m', 'checkpoint');
  assert.equal(res.code, 0, res.stderr);

  const entries = journal(r);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].label, 'checkpoint');
  assert.equal(entries[0].files, 4);

  assert.equal(git(r, 'show', `${entries[0].tree}:new.txt`).trim(), 'fresh');
  assert.equal(git(r, 'show', `${entries[0].tree}:a.txt`).trim(), 'two');
});

test('ignored files are not captured by default', () => {
  const r = repo();
  write(r, '.gitignore', 'node_modules\n');
  write(r, 'a.txt', 'a\n');
  commitAll(r);

  write(r, 'node_modules/pkg/index.js', 'huge\n');
  write(r, 'a.txt', 'b\n');
  rewind(r, 'snapshot');

  const [entry] = journal(r);
  const tree = git(r, 'ls-tree', '-r', '--name-only', entry.tree);
  assert.ok(!tree.includes('node_modules'), tree);
  assert.ok(tree.includes('a.txt'));
});

test('restore is exact: content, staging area, deletions and untracked', () => {
  const r = repo();
  write(r, 'a.txt', 'one\n');
  write(r, 'b.txt', 'keep\n');
  commitAll(r);

  write(r, 'a.txt', 'changed\n');
  write(r, 'untracked.txt', 'new\n');
  write(r, 'staged.txt', 'staged\n');
  git(r, 'add', 'staged.txt');
  fs.unlinkSync(path.join(r, 'b.txt'));

  rewind(r, 'snapshot');
  const before = git(r, 'status', '--porcelain');

  git(r, 'reset', '--hard', '-q');
  write(r, 'junk.txt', 'left behind\n');

  const res = rewind(r, 'restore', '@0');
  assert.equal(res.code, 0, res.stderr);

  assert.equal(read(r, 'a.txt'), 'changed\n');
  assert.equal(read(r, 'untracked.txt'), 'new\n');
  assert.equal(exists(r, 'b.txt'), false);
  assert.equal(exists(r, 'junk.txt'), false, 'files created after the snapshot are removed');
  assert.equal(git(r, 'status', '--porcelain'), before);
});

test('restore does not move HEAD unless asked', () => {
  const r = repo();
  write(r, 'a.txt', 'one\n');
  commitAll(r);
  rewind(r, 'snapshot');
  const head = git(r, 'rev-parse', 'HEAD');

  write(r, 'a.txt', 'two\n');
  commitAll(r, 'second');
  const head2 = git(r, 'rev-parse', 'HEAD');
  assert.notEqual(head, head2);

  rewind(r, 'restore', '@0');
  assert.equal(git(r, 'rev-parse', 'HEAD'), head2);
  assert.equal(read(r, 'a.txt'), 'one\n');
});

test('undo rolls the branch back after git reset --hard', () => {
  const r = repo();
  write(r, 'a.txt', 'v1\n');
  commitAll(r, 'one');
  write(r, 'a.txt', 'v2\n');
  commitAll(r, 'two');
  const before = git(r, 'rev-parse', 'HEAD');

  rewind(r, 'tick', '--trigger', 'pre-git', '--label', 'before reset');
  git(r, 'reset', '--hard', '-q', 'HEAD~1');
  assert.notEqual(git(r, 'rev-parse', 'HEAD'), before);

  const res = rewind(r, 'undo');
  assert.equal(res.code, 0, res.stderr);
  assert.equal(git(r, 'rev-parse', 'HEAD'), before);
  assert.equal(read(r, 'a.txt'), 'v2\n');
  assert.equal(git(r, 'status', '--porcelain'), '');
});

test('undo reverses git add without touching file contents', () => {
  const r = repo();
  write(r, 'a.txt', 'one\n');
  commitAll(r);
  rewind(r, 'snapshot', '--force');

  write(r, 'a.txt', 'two\n');
  // What the shell hook does before any mutating git command.
  rewind(r, 'tick', '--trigger', 'pre-git', '--git-cmd', 'add');
  git(r, 'add', 'a.txt');
  assert.match(git(r, 'status', '--porcelain'), /^M  a\.txt/m);

  const res = rewind(r, 'undo');
  assert.equal(res.code, 0, res.stderr);
  assert.equal(read(r, 'a.txt'), 'two\n');
  assert.match(git(r, 'status', '--porcelain'), /^ M a\.txt/m);
});

test('a restore is itself undoable through the safety snapshot', () => {
  const r = repo();
  write(r, 'a.txt', 'one\n');
  commitAll(r);
  rewind(r, 'snapshot', '-m', 'base');

  write(r, 'a.txt', 'two\n');
  rewind(r, 'snapshot', '-m', 'second');

  rewind(r, 'restore', '@1');
  assert.equal(read(r, 'a.txt'), 'one\n');

  // The safety snapshot reuses an existing identical snapshot when possible.
  const safety = journal(r).at(-1);
  assert.ok(['pre-restore', 'manual'].includes(safety.trigger));
  rewind(r, 'restore', String(safety.seq));
  assert.equal(read(r, 'a.txt'), 'two\n');
});

test('nothing changed means no new snapshot', () => {
  const r = repo();
  write(r, 'a.txt', 'one\n');
  commitAll(r);
  rewind(r, 'snapshot');
  const res = rewind(r, 'snapshot');
  assert.equal(res.code, 0);
  assert.match(res.stdout, /no changes/);
  assert.equal(journal(r).length, 1);
});

test('dry-run reports changes without mutating anything', () => {
  const r = repo();
  write(r, 'a.txt', 'one\n');
  commitAll(r);
  rewind(r, 'snapshot');
  const head = git(r, 'rev-parse', 'HEAD');

  write(r, 'a.txt', 'two\n');
  const res = rewind(r, 'restore', '@0', '--dry-run');
  assert.equal(res.code, 0);
  assert.match(res.stdout, /a\.txt/);
  assert.equal(read(r, 'a.txt'), 'two\n');
  assert.equal(git(r, 'rev-parse', 'HEAD'), head);
});

test('binary and unicode content survives a round trip', () => {
  const r = repo();
  write(r, 'a.txt', 'one\n');
  commitAll(r);

  const bytes = Buffer.from([0, 1, 2, 255, 254, 10]);
  fs.writeFileSync(path.join(r, 'blob.bin'), bytes);
  write(r, 'héllo-世界.txt', 'unicode ✓\n');
  rewind(r, 'snapshot');

  fs.rmSync(path.join(r, 'blob.bin'));
  fs.rmSync(path.join(r, 'héllo-世界.txt'));

  rewind(r, 'restore', '@0');
  assert.deepEqual(fs.readFileSync(path.join(r, 'blob.bin')), bytes);
  assert.equal(read(r, 'héllo-世界.txt'), 'unicode ✓\n');
});

test('snapshots survive an aggressive git gc', () => {
  const r = repo();
  write(r, 'a.txt', 'one\n');
  commitAll(r);
  write(r, 'a.txt', 'precious\n');
  write(r, 'notes.txt', 'keep me\n');
  rewind(r, 'snapshot');

  git(r, 'gc', '--prune=now', '--aggressive', '-q');
  git(r, 'checkout', '-q', '--', '.');
  fs.rmSync(path.join(r, 'notes.txt'), { force: true });

  const res = rewind(r, 'restore', '@0');
  assert.equal(res.code, 0, res.stderr);
  assert.equal(read(r, 'a.txt'), 'precious\n');
  assert.equal(read(r, 'notes.txt'), 'keep me\n');
});

test('prune keeps the newest N snapshots and drops their refs', () => {
  const r = repo();
  write(r, 'a.txt', '0\n');
  commitAll(r);

  for (let i = 1; i <= 5; i += 1) {
    write(r, 'a.txt', `${i}\n`);
    rewind(r, 'snapshot');
  }
  assert.equal(journal(r).length, 5);

  const res = rewind(r, 'prune', '--keep', '2');
  assert.equal(res.code, 0, res.stderr);
  const left = journal(r);
  assert.equal(left.length, 2);
  assert.deepEqual(
    left.map((e) => e.seq),
    [4, 5]
  );

  const refs = git(r, 'for-each-ref', '--format=%(refname)', 'refs/rewind/');
  assert.ok(!refs.includes('/snap/1'), refs);
  assert.ok(refs.includes('/snap/5'), refs);
});

test('outside a repository the CLI fails with a helpful message', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rewind-norepo-'));
  try {
    const res = rewind(dir, 'list');
    assert.equal(res.code, 1);
    assert.match(res.stderr, /not inside a git repository/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('--version reports the version in package.json', () => {
  const pkg = JSON.parse(
    fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );
  const r = repo();
  assert.equal(rewind(r, '--version').stdout.trim(), pkg.version);
});
