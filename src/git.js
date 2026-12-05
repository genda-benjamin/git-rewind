import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * Run git. Throws on failure unless `allowFail` is true, in which case the
 * result object is returned with a non-zero `code`.
 */
export function git(args, opts = {}) {
  const { cwd, input, env, allowFail = false } = opts;
  const baseEnv = { ...process.env };
  // An outer GIT_INDEX_FILE (git hooks, scripts) must not leak into our
  // plumbing calls unless we set one deliberately.
  if (!env || !Object.hasOwn(env, 'GIT_INDEX_FILE')) delete baseEnv.GIT_INDEX_FILE;

  const res = spawnSync('git', args, {
    cwd,
    input,
    encoding: 'utf8',
    env: { ...baseEnv, ...env },
    maxBuffer: 1024 * 1024 * 256,
    windowsHide: true,
  });

  if (res.error) {
    const err = new Error(`failed to run git: ${res.error.message}`);
    err.code = 'ENOGIT';
    throw err;
  }

  const out = (res.stdout || '').replace(/\r\n/g, '\n');
  const err = (res.stderr || '').replace(/\r\n/g, '\n');

  if (res.status !== 0 && !allowFail) {
    const e = new Error(
      `git ${args.join(' ')} failed (exit ${res.status})\n${err.trim()}`
    );
    e.code = 'EGIT';
    e.gitArgs = args;
    e.stderr = err;
    e.stdout = out;
    throw e;
  }

  return { code: res.status ?? 0, stdout: out, stderr: err, signal: res.signal };
}

export function gitOrNull(args, opts = {}) {
  const r = git(args, { ...opts, allowFail: true });
  return r.code === 0 ? r.stdout : null;
}

export function gitVersion() {
  const out = gitOrNull(['--version']);
  return out ? out.trim() : null;
}

/**
 * Locate the repository containing `cwd`.
 * Returns null when not inside a git work tree.
 */
export function findRepo(cwd = process.cwd()) {
  // One git process instead of five: this runs on every prompt.
  const multi = git(
    [
      'rev-parse',
      '--is-inside-work-tree',
      '--show-toplevel',
      '--absolute-git-dir',
      '--git-common-dir',
      '--is-bare-repository',
    ],
    { cwd, allowFail: true }
  );

  if (multi.code === 0) {
    const lines = multi.stdout
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines[0] === 'true') {
      const [, root, gitDirRaw, commonRaw, bareRaw] = lines;
      if (root && gitDirRaw) {
        return {
          root: path.resolve(root),
          gitDir: path.resolve(gitDirRaw),
          commonDir: commonRaw ? path.resolve(cwd, commonRaw) : path.resolve(gitDirRaw),
          bare: bareRaw === 'true',
        };
      }
    }
    return null;
  }

  // Fallback for older git versions.
  const inside = git(['rev-parse', '--is-inside-work-tree'], {
    cwd,
    allowFail: true,
  });
  if (inside.code !== 0 || inside.stdout.trim() !== 'true') return null;

  const root = git(['rev-parse', '--show-toplevel'], { cwd }).stdout.trim();
  const gitDirRaw = git(['rev-parse', '--absolute-git-dir'], { cwd }).stdout.trim();
  const commonRaw = gitOrNull(['rev-parse', '--git-common-dir'], { cwd });

  return {
    root: path.resolve(root),
    gitDir: path.resolve(gitDirRaw),
    commonDir: commonRaw ? path.resolve(cwd, commonRaw.trim()) : path.resolve(gitDirRaw),
    bare: false,
  };
}

export function gitConfig(repo, key) {
  return gitOrNull(['config', '--get', key], { cwd: repo.root });
}

export function objectExists(repo, sha) {
  if (!sha) return false;
  return gitOrNull(['cat-file', '-e', `${sha}^{tree}`], { cwd: repo.root }) !== null;
}
