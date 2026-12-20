import { chatJson, isOllamaAvailable } from '../../ollama';
import { runCommand } from '../shell';
import { patchFile } from './patcher';

/**
 * Controlled self-debugging loop:
 *   run -> collect errors -> model diagnosis (structured fixes) -> patch -> rerun
 * Bounded by maxAttempts and never reports success unless the command passes.
 */

export type DebugFix = { path: string; applied: boolean; note?: string };
export type DebugAttempt = {
  attempt: number;
  command: string;
  ok: boolean;
  exitCode: number | null;
  output: string;
  fixes: DebugFix[];
};
export type DebugResult = {
  ok: boolean;
  attempts: DebugAttempt[];
  finalOutput: string;
  note?: string;
};

const DEBUG_SYSTEM = `You are the debugging brain of JARVIS, a coding agent on Windows.
You get a failing command and its output. Diagnose the root cause and propose minimal fixes.

Return JSON only:
{"analysis":"one short paragraph","fixes":[{"path":"relative/file.js","find":"EXACT existing text","replace":"new text"}]}

Rules:
- At most 3 fixes. "find" must be an exact substring of the current file content.
- Only touch files inside the workspace. Never invent paths.
- Prefer the smallest change that makes the command pass.
- If you are not confident, return an empty fixes array.`;

export async function runSelfDebug({
  command,
  projectPath = '.',
  maxAttempts = 2,
}: {
  command: string;
  projectPath?: string;
  maxAttempts?: number;
}): Promise<DebugResult> {
  const attempts: DebugAttempt[] = [];
  let finalOutput = '';

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const run = await runCommand(command, { timeoutMs: 600000, cwdRel: projectPath });
    finalOutput = `$ ${command}\n${run.stdout}${run.stderr ? `\n[stderr]\n${run.stderr}` : ''}\n[exit ${run.exitCode}${run.timedOut ? ', timed out' : ''}]`;

    if (run.ok) {
      attempts.push({ attempt, command, ok: true, exitCode: run.exitCode, output: finalOutput.slice(0, 4000), fixes: [] });
      return { ok: true, attempts, finalOutput };
    }

    // A timeout is not a code error - retrying with model patches would be wrong.
    if (run.timedOut) {
      attempts.push({ attempt, command, ok: false, exitCode: run.exitCode, output: finalOutput.slice(0, 4000), fixes: [] });
      return { ok: false, attempts, finalOutput, note: 'The command timed out (10 min limit). It may still be a slow build rather than a bug.' };
    }

    const fixes: DebugFix[] = [];
    const aiUp = await isOllamaAvailable();
    if (aiUp) {
      const diagnosis = await chatJson(DEBUG_SYSTEM, [
        {
          role: 'user',
          content: `Command: ${command}\nProject: ${projectPath}\n\nOutput:\n${finalOutput.slice(0, 6000)}`,
        },
      ]);
      const rawFixes = Array.isArray(diagnosis?.fixes) ? diagnosis.fixes : [];
      for (const raw of rawFixes.slice(0, 3)) {
        const fix = raw as { path?: unknown; find?: unknown; replace?: unknown };
        try {
          const result = await patchFile({
            path: String(fix.path || ''),
            find: String(fix.find || ''),
            replace: String(fix.replace || ''),
          });
          fixes.push({ path: result.path, applied: true });
        } catch (err) {
          fixes.push({
            path: String(fix.path || '?'),
            applied: false,
            note: err instanceof Error ? err.message.slice(0, 200) : 'Could not apply the fix.',
          });
        }
      }
    }

    attempts.push({ attempt, command, ok: false, exitCode: run.exitCode, output: finalOutput.slice(0, 4000), fixes });

    if (fixes.every((f) => !f.applied)) {
      return {
        ok: false,
        attempts,
        finalOutput,
        note: aiUp
          ? 'No safe fix could be applied automatically.'
          : 'The local model is offline, so I could not analyze the error. Output above.',
      };
    }
  }

  return { ok: false, attempts, finalOutput, note: `Stopped after ${maxAttempts} attempts without a passing run.` };
}
