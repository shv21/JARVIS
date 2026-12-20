import path from 'node:path';
import fs from 'node:fs/promises';
import { relativeToWorkspace, resolveInsideWorkspace } from '../workspace';

/**
 * Safe file patching: find/replace with strict validation.
 * - Refuses when the target text is missing (never blind-writes)
 * - Refuses ambiguous matches unless replaceAll is set
 * - Always keeps a backup under .jarvis/backups before writing
 */
export async function patchFile({
  path: relPath,
  find,
  replace,
  replaceAll = false,
}: {
  path: string;
  find: string;
  replace: string;
  replaceAll?: boolean;
}): Promise<{ path: string; replaced: number; backup: string }> {
  const abs = resolveInsideWorkspace(relPath);
  const original = await fs.readFile(abs, 'utf8');

  if (!find) throw new Error('The "find" text is empty - refusing to patch.');
  const occurrences = original.split(find).length - 1;
  if (occurrences === 0) {
    throw new Error(`Could not find that text in ${relPath}. Nothing was changed.`);
  }
  if (occurrences > 1 && !replaceAll) {
    throw new Error(
      `That text appears ${occurrences} times in ${relPath}. Add more context or set replaceAll. Nothing was changed.`
    );
  }

  const updated = replaceAll ? original.split(find).join(replace) : original.replace(find, replace);

  const backupDir = resolveInsideWorkspace('.jarvis/backups');
  await fs.mkdir(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, `${Date.now()}-${path.basename(abs)}`);
  await fs.writeFile(backupPath, original, 'utf8');
  await fs.writeFile(abs, updated, 'utf8');

  return {
    path: relativeToWorkspace(abs),
    replaced: replaceAll ? occurrences : 1,
    backup: relativeToWorkspace(backupPath),
  };
}
