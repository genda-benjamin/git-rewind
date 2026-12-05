import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exists, readFileQuiet } from './util.js';

export const BEGIN = '# >>> git-rewind >>>';
export const END = '# <<< git-rewind <<<';

export function detectShell() {
  if (process.platform === 'win32') {
    if (process.env.PSModulePath) return 'powershell';
    return 'cmd';
  }
  const sh = (process.env.SHELL || '').split('/').pop();
  if (sh === 'zsh' || sh === 'bash' || sh === 'fish') return sh;
  return 'bash';
}

export function rcFileFor(shell) {
  const home = os.homedir();
  const zdot = process.env.ZDOTDIR || home;
  switch (shell) {
    case 'zsh':
      return path.join(zdot, '.zshrc');
    case 'bash': {
      const candidates = [path.join(home, '.bashrc'), path.join(home, '.bash_profile')];
      return candidates.find((p) => exists(p)) || candidates[0];
    }
    case 'fish':
      return path.join(home, '.config', 'fish', 'config.fish');
    case 'powershell':
      return path.join(home, 'Documents', 'PowerShell', 'Microsoft.PowerShell_profile.ps1');
    default:
      return null;
  }
}

function binExpr() {
  return '${GIT_REWIND_BIN:-rewind}';
}

export function blockFor(shell, { gitWrapper = true } = {}) {
  const bin = binExpr();
  const preGitSh = gitWrapper
    ? `command ${bin} tick --trigger pre-git --git-cmd "\${1:-}" --label "$*" >/dev/null 2>&1 || true`
    : '';

  if (shell === 'zsh') {
    return `${BEGIN}
if command -v ${bin} >/dev/null 2>&1; then
  __rewind_tick() { command ${bin} tick --trigger prompt >/dev/null 2>&1 || true; }
  autoload -Uz add-zsh-hook 2>/dev/null
  add-zsh-hook precmd __rewind_tick 2>/dev/null
  add-zsh-hook preexec __rewind_tick 2>/dev/null
${
  gitWrapper
    ? `  git() { ${preGitSh}; command git "$@"; }
  compdef _git git 2>/dev/null || true`
    : ''
}
fi
${END}`;
  }

  if (shell === 'bash') {
    return `${BEGIN}
if command -v ${bin} >/dev/null 2>&1; then
  __rewind_tick() { command ${bin} tick --trigger prompt >/dev/null 2>&1 || true; }
  case "$PROMPT_COMMAND" in
    *__rewind_tick*) ;;
    "") PROMPT_COMMAND="__rewind_tick" ;;
    *) PROMPT_COMMAND="__rewind_tick;$PROMPT_COMMAND" ;;
  esac
${gitWrapper ? `  git() { ${preGitSh}; command git "$@"; }` : ''}
fi
${END}`;
  }

  if (shell === 'fish') {
    return `${BEGIN}
if command -q ${bin}
  function __rewind_tick --on-event fish_prompt
    command ${bin} tick --trigger prompt >/dev/null 2>&1
  end
${
  gitWrapper
    ? `  function git --wraps git
    command ${bin} tick --trigger pre-git --git-cmd "$argv[1]" --label (string join ' ' $argv) >/dev/null 2>&1
    command git $argv
  end`
    : ''
}
end
${END}`;
  }

  if (shell === 'powershell') {
    const wrapper = gitWrapper
      ? `  if (-not $global:__rewind_git_bin) {
    $cmd = Get-Command git -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    $global:__rewind_git_bin = if ($cmd) { $cmd.Source } else { $null }
  }
  function global:git {
    & $global:__rewind_bin tick --trigger pre-git --git-cmd "$($args[0])" --label ($args -join ' ') *> $null
    if ($global:__rewind_git_bin) { & $global:__rewind_git_bin @args }
    else { Write-Error 'git executable not found' }
  }`
      : '';

    return `${BEGIN}
$global:__rewind_bin = if ($env:GIT_REWIND_BIN) { $env:GIT_REWIND_BIN } else { 'rewind' }
if (Get-Command $global:__rewind_bin -ErrorAction SilentlyContinue) {
  if (-not $global:__rewind_original_prompt) {
    $global:__rewind_original_prompt = $function:prompt
  }
  function global:prompt {
    & $global:__rewind_bin tick --trigger prompt *> $null
    & $global:__rewind_original_prompt
  }
${wrapper}
}
${END}`;
  }

  return null;
}

export function stripBlock(content) {
  const start = content.indexOf(BEGIN);
  if (start === -1) return content;
  const end = content.indexOf(END, start);
  if (end === -1) return content;
  const before = content.slice(0, start).replace(/\s+$/, '');
  const after = content.slice(end + END.length).replace(/^\s+/, '');
  const joined = [before, after].filter(Boolean).join('\n');
  return joined ? `${joined}\n` : '';
}

export function installBlock(shell, opts = {}) {
  const rc = opts.rcFile || rcFileFor(shell);
  if (!rc) return { ok: false, reason: `unsupported shell: ${shell}` };
  const block = blockFor(shell, opts);
  if (!block) return { ok: false, reason: `unsupported shell: ${shell}` };

  try {
    fs.mkdirSync(path.dirname(rc), { recursive: true });
  } catch {
    /* ignore */
  }

  const current = readFileQuiet(rc) ?? '';
  const cleaned = stripBlock(current);
  const next = `${cleaned}${cleaned && !cleaned.endsWith('\n') ? '\n' : ''}${block}\n`;
  fs.writeFileSync(rc, next);
  return { ok: true, rc, block };
}

export function uninstallBlock(shell, opts = {}) {
  const rc = opts.rcFile || rcFileFor(shell);
  if (!rc || !exists(rc)) return { ok: true, rc, removed: false };
  const current = readFileQuiet(rc) ?? '';
  if (!current.includes(BEGIN)) return { ok: true, rc, removed: false };
  fs.writeFileSync(rc, stripBlock(current));
  return { ok: true, rc, removed: true };
}

export function hookInstalled(shell, rcOverride) {
  const rc = rcOverride || rcFileFor(shell);
  if (!rc) return false;
  const content = readFileQuiet(rc);
  return Boolean(content && content.includes(BEGIN));
}
