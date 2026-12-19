import path from 'node:path';
import fs from 'node:fs/promises';

/** All agent file operations are confined to this directory. */
export function workspaceRoot(): string {
  const configured = process.env.JARVIS_WORKSPACE;
  if (configured && configured.trim()) return path.resolve(configured.trim());
  return path.resolve(process.env.USERPROFILE || process.cwd(), 'JARVIS-Workspace');
}

export async function ensureWorkspace(): Promise<string> {
  const root = workspaceRoot();
  await fs.mkdir(root, { recursive: true });
  return root;
}

/**
 * Resolve a user/model supplied path inside the workspace.
 * Absolute-looking paths are treated as relative to the workspace root -
 * they can never escape it.
 */
export function resolveInsideWorkspace(inputPath: string): string {
  const root = workspaceRoot();
  const raw = String(inputPath || '.').trim();
  const cleaned = raw.replace(/^([a-zA-Z]:)?[\\/]+/, '');
  const target = path.resolve(root, cleaned || '.');
  const rel = path.relative(root, target);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('That path is outside the JARVIS workspace.');
  }
  return target;
}

export function relativeToWorkspace(absPath: string): string {
  const rel = path.relative(workspaceRoot(), absPath);
  return rel ? rel.split(path.sep).join('/') : '.';
}
