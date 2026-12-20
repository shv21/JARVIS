import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ensureWorkspace, resolveInsideWorkspace, relativeToWorkspace, workspaceRoot } from './workspace';

/**
 * Restricted command runner.
 * - No shell: commands are tokenized and executed with shell:false.
 * - Binary allowlist only.
 * - Shell operators / metacharacters are rejected outright.
 * - Output and runtime are capped.
 */

const ALLOWED_BINARIES = new Set([
  'node',
  'npm',
  'npx',
  'python',
  'python3',
  'py',
  'pip',
  'pip3',
  'go',
  'cargo',
  'rustc',
  'git',
]);

const READ_ONLY_GIT = new Set(['status', 'log', 'diff', 'show', 'branch', 'init']);

const WINDOWS_SHIMS: Record<string, string> = { npm: 'npm.cmd', npx: 'npx.cmd', pip: 'pip.exe', pip3: 'pip.exe' };

const FORBIDDEN = /[|&;<>`$"%^!()\r\n]/;

export type CommandValidation =
  | { ok: true; bin: string; args: string[] }
  | { ok: false; reason: string };

export function tokenize(command: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (const ch of String(command || '')) {
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return tokens;
}

export function validateCommand(command: string): CommandValidation {
  const raw = String(command || '').trim();
  if (!raw) return { ok: false, reason: 'Empty command.' };
  if (FORBIDDEN.test(raw)) {
    return { ok: false, reason: 'Shell operators and special characters are not allowed.' };
  }
  const tokens = tokenize(raw);
  if (tokens.length === 0) return { ok: false, reason: 'Empty command.' };

  const bin = tokens[0].toLowerCase().replace(/\.(exe|cmd|bat)$/, '');
  if (!ALLOWED_BINARIES.has(bin)) {
    return {
      ok: false,
      reason: `"${tokens[0]}" is not an allowed command. Allowed: ${[...ALLOWED_BINARIES].join(', ')}.`,
    };
  }
  if (bin === 'git' && !READ_ONLY_GIT.has((tokens[1] || 'status').toLowerCase())) {
    return { ok: false, reason: 'Only read-only git commands are allowed (status, log, diff, show, branch, init).' };
  }
  return { ok: true, bin, args: tokens.slice(1) };
}

export type CommandResult = {
  ok: boolean;
  command: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
};

function resolveSpawn(bin: string, args: string[]): [string, string[]] {
  const isWin = process.platform === 'win32';
  const shim = isWin ? WINDOWS_SHIMS[bin] : undefined;
  if (shim) {
    return [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', [shim, ...args].join(' ')]];
  }
  return [bin, args];
}

export async function runCommand(
  command: string,
  { timeoutMs = 60000, maxOutput = 20000, cwdRel }: { timeoutMs?: number; maxOutput?: number; cwdRel?: string } = {}
): Promise<CommandResult> {
  const validation = validateCommand(command);
  if (!validation.ok) {
    return { ok: false, command, exitCode: null, stdout: '', stderr: validation.reason, timedOut: false };
  }

  await ensureWorkspace();
  const cwd = cwdRel ? resolveInsideWorkspace(cwdRel) : workspaceRoot();
  await fs.promises.mkdir(cwd, { recursive: true });
  const [exe, args] = resolveSpawn(validation.bin, validation.args);

  return new Promise<CommandResult>((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const child = spawn(exe, args, { cwd, shell: false, windowsHide: true });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < maxOutput) stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < maxOutput) stderr += chunk.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, command, exitCode: null, stdout, stderr: stderr + '\n' + err.message, timedOut });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        ok: code === 0 && !timedOut,
        command,
        exitCode: code,
        stdout: stdout.slice(0, maxOutput),
        stderr: stderr.slice(0, maxOutput),
        timedOut,
      });
    });
  });
}

export type BackgroundStart =
  | { ok: true; pid: number; logPath: string; command: string }
  | { ok: false; error: string };

/**
 * Start a long-running process (e.g. a dev server) detached, with its output
 * captured to a log inside the workspace. Returns immediately with the PID.
 */
export async function startBackgroundCommand(
  command: string,
  { projectPath = '.' }: { projectPath?: string } = {}
): Promise<BackgroundStart> {
  const validation = validateCommand(command);
  if (!validation.ok) return { ok: false, error: validation.reason };

  const cwd = resolveInsideWorkspace(projectPath);
  await fs.promises.mkdir(cwd, { recursive: true });
  const logDir = path.join(workspaceRoot(), '.jarvis', 'logs');
  await fs.promises.mkdir(logDir, { recursive: true });
  const logFile = path.join(logDir, `dev-${Date.now()}.log`);

  try {
    const fd = fs.openSync(logFile, 'a');
    const [exe, args] = resolveSpawn(validation.bin, validation.args);
    const child = spawn(exe, args, {
      cwd,
      shell: false,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', fd, fd],
    });
    child.unref();
    fs.closeSync(fd);
    return { ok: true, pid: child.pid ?? -1, logPath: relativeToWorkspace(logFile), command };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not start the process.' };
  }
}
