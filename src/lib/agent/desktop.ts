import { spawn } from 'node:child_process';
import path from 'node:path';

/**
 * Bridge to the Windows desktop automation helper (scripts/desktop_helper.py).
 * The helper is the entire OS surface: only its named actions can run.
 */

export type DesktopResult = { ok: boolean; [key: string]: unknown };

const ALLOWED_ACTIONS = new Set([
  'list_apps',
  'open_app',
  'open_path',
  'list_windows',
  'switch_window',
  'close_window',
  'active_window',
  'close_active',
  'type_text',
  'press_keys',
  'click',
  'scroll',
  'screenshot',
  'screen_info',
  'ocr',
]);

export async function callDesktopHelper(
  action: string,
  args: Record<string, unknown> = {},
  { timeoutMs = 30000 }: { timeoutMs?: number } = {}
): Promise<DesktopResult> {
  if (!ALLOWED_ACTIONS.has(action)) {
    return { ok: false, error: `Unknown desktop action "${action}".` };
  }

  const script = path.join(process.cwd(), 'scripts', 'desktop_helper.py');

  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    const child = spawn('python', [script, action, '--args', JSON.stringify(args)], {
      cwd: process.cwd(),
      shell: false,
      windowsHide: true,
    });

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, error: `Could not start Python: ${err.message}` });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const lastLine = stdout.trim().split('\n').pop() || '';
      try {
        const parsed = JSON.parse(lastLine);
        resolve({ ...parsed, exitCode: code });
      } catch {
        resolve({
          ok: false,
          error: (stderr || stdout || 'The desktop helper returned no output.').slice(0, 800),
          exitCode: code,
        });
      }
    });
  });
}
