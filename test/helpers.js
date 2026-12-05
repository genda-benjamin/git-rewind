import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const BIN = path.join(here, '..', 'bin', 'rewind.js');

export function tmpRoot(name = 'rewind-test') {
  return fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));
}

export function git(repo, ...args) {
  const res = spawnSync('git', args, {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' },
  });
  if (res.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed:\n${res.stderr}`);
  }
  return res.stdout.replace(/\r\n/g, '\n');
}

export function initRepo() {
  const repo = tmpRoot();
  git(repo, 'init', '-q', '.');
  git(repo, 'config', 'user.email', 'test@example.com');
  git(repo, 'config', 'user.name', 'Test');
  git(repo, 'config', 'core.autocrlf', 'false');
  return repo;
}

export function commitAll(repo, message = 'init') {
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', message);
}

export function write(repo, rel, content) {
  const full = path.join(repo, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

export function read(repo, rel) {
  try {
    return fs.readFileSync(path.join(repo, rel), 'utf8');
  } catch {
    return null;
  }
}

export function exists(repo, rel) {
  return fs.existsSync(path.join(repo, rel));
}

export function rewind(repo, ...args) {
  const res = spawnSync(process.execPath, [BIN, ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1', GIT_CONFIG_NOSYSTEM: '1' },
  });
  return {
    code: res.status,
    stdout: (res.stdout || '').replace(/\r\n/g, '\n'),
    stderr: (res.stderr || '').replace(/\r\n/g, '\n'),
  };
}

export function journal(repo) {
  const out = rewind(repo, 'list', '--json', '--all');
  return JSON.parse(out.stdout || '[]');
}

export function cleanup(repo) {
  try {
    fs.rmSync(repo, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    /* Windows file locks are best-effort */
  }
}
