import { spawn } from 'node:child_process';
import { ensureWorkspace, workspaceRoot } from './workspace';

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

export async function runCommand(
  command: string,
  { timeoutMs = 60000, maxOutput = 20000 }: { timeoutMs?: number; maxOutput?: number } = {}
): Promise<CommandResult> {
  const validation = validateCommand(command);
  if (!validation.ok) {
    return { ok: false, command, exitCode: null, stdout: '', stderr: validation.reason, timedOut: false };
  }

  await ensureWorkspace();
  const cwd = workspaceRoot();
  const isWin = process.platform === 'win32';
  const shim = isWin ? WINDOWS_SHIMS[validation.bin] : undefined;

  const [exe, args]: [string, string[]] = shim
    ? [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', [shim, ...validation.args].join(' ')]]
    : [validation.bin, validation.args];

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
