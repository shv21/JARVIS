import path from 'node:path';
import fs from 'node:fs/promises';
import { resolveInsideWorkspace, relativeToWorkspace } from '../workspace';
import { runCommand } from '../shell';

/**
 * Codebase intelligence: inspect a project's structure, stack and config,
 * and search its source code - without modifying anything.
 */

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  'dist',
  'build',
  'out',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  '.pytest_cache',
  'target',
  '.turbo',
  '.cache',
]);

const TEXT_EXTENSIONS = new Set([
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.json', '.md', '.css', '.scss',
  '.html', '.py', '.go', '.rs', '.toml', '.yml', '.yaml', '.env.example', '.txt',
  '.java', '.kt', '.rb', '.php', '.vue', '.svelte', '.prisma', '.sql', '.sh',
]);

const MAX_FILES = 800;
const MAX_FILE_BYTES = 300 * 1024;

type WalkEntry = { rel: string; abs: string; isDir: boolean; size: number };

async function walk(rootAbs: string, rootRel: string, depth = 0): Promise<WalkEntry[]> {
  if (depth > 5) return [];
  const out: WalkEntry[] = [];
  let entries;
  try {
    entries = await fs.readdir(rootAbs, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (out.length > MAX_FILES) break;
    if (IGNORED_DIRS.has(entry.name)) continue;
    const rel = rootRel ? `${rootRel}/${entry.name}` : entry.name;
    const abs = path.join(rootAbs, entry.name);
    if (entry.isDirectory()) {
      out.push({ rel, abs, isDir: true, size: 0 });
      out.push(...(await walk(abs, rel, depth + 1)));
    } else if (entry.isFile()) {
      let size = 0;
      try {
        size = (await fs.stat(abs)).size;
      } catch {
        /* race with the filesystem */
      }
      out.push({ rel, abs, isDir: false, size });
    }
  }
  return out;
}

export type ProjectInspection = {
  path: string;
  absolutePath: string;
  stack: string[];
  scripts: Record<string, string>;
  dependencies: string[];
  fileCount: number;
  tree: string[];
  configFiles: string[];
  entryPoints: string[];
  gitStatus: string | null;
  readme: string | null;
};

export async function inspectProject(relPath = '.'): Promise<ProjectInspection> {
  const abs = resolveInsideWorkspace(relPath);
  const stat = await fs.stat(abs).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    throw new Error(`"${relPath}" is not a folder in the workspace.`);
  }

  const entries = await walk(abs, '');
  const files = entries.filter((e) => !e.isDir);
  const stack = new Set<string>();
  const scripts: Record<string, string> = {};
  const dependencies: string[] = [];
  const configFiles: string[] = [];
  const entryPoints: string[] = [];
  let readme: string | null = null;

  const packageEntry = files.find((f) => f.rel === 'package.json');
  if (packageEntry) {
    try {
      const pkg = JSON.parse(await fs.readFile(packageEntry.abs, 'utf8'));
      Object.entries(pkg.dependencies || {}).forEach(([name]) => dependencies.push(name));
      Object.entries(pkg.devDependencies || {}).forEach(([name]) => dependencies.push(name));
      Object.assign(scripts, pkg.scripts || {});
      if (pkg.dependencies?.next) stack.add('Next.js');
      if (pkg.dependencies?.react) stack.add('React');
      if (pkg.dependencies?.vue) stack.add('Vue');
      if (pkg.dependencies?.express) stack.add('Express');
      stack.add('Node.js');
      configFiles.push('package.json');
    } catch {
      /* invalid package.json */
    }
  }
  if (files.some((f) => f.rel === 'requirements.txt' || f.rel === 'pyproject.toml')) {
    stack.add('Python');
    configFiles.push(files.some((f) => f.rel === 'requirements.txt') ? 'requirements.txt' : 'pyproject.toml');
    if (files.some((f) => f.rel.endsWith('main.py'))) stack.add('FastAPI/Flask (main.py)');
  }
  if (files.some((f) => f.rel === 'go.mod')) {
    stack.add('Go');
    configFiles.push('go.mod');
  }
  if (files.some((f) => f.rel === 'Cargo.toml')) {
    stack.add('Rust');
    configFiles.push('Cargo.toml');
  }
  if (files.some((f) => f.rel.endsWith('.tsx') || f.rel.endsWith('.ts'))) stack.add('TypeScript');
  if (files.some((f) => f.rel === 'index.html')) stack.add('HTML/CSS');

  for (const f of files) {
    if (/^(tsconfig|next\.config|vite\.config|tailwind\.config|postcss|dockerfile|docker-compose|\.env)/i.test(path.basename(f.rel)) && configFiles.length < 20) {
      configFiles.push(f.rel);
    }
    if (/^(app\/(page|layout)\.(t|j)sx?|src\/(main|index|App)\.(t|j)sx?|index\.(js|html)|main\.py|server\.js|src\/index\.(js|ts))$/.test(f.rel) && entryPoints.length < 12) {
      entryPoints.push(f.rel);
    }
    if (/^readme\.md$/i.test(f.rel)) {
      readme = (await fs.readFile(f.abs, 'utf8')).slice(0, 1200);
    }
  }

  let gitStatus: string | null = null;
  if (await fs.stat(path.join(abs, '.git')).catch(() => null)) {
    const res = await runCommand(`git -C "${relativeToWorkspace(abs)}" status --short`);
    gitStatus = res.ok ? res.stdout.trim() || 'clean' : res.stderr.slice(0, 300);
  }

  return {
    path: relativeToWorkspace(abs),
    absolutePath: abs,
    stack: [...stack],
    scripts,
    dependencies: dependencies.slice(0, 40),
    fileCount: files.length,
    tree: entries.slice(0, 120).map((e) => `${e.isDir ? '[dir]' : '     '} ${e.rel}`),
    configFiles,
    entryPoints,
    gitStatus,
    readme,
  };
}

export type CodeMatch = { file: string; line: number; text: string };

export async function searchCode({ query, relPath = '.' }: { query: string; relPath?: string }): Promise<{ matches: CodeMatch[]; scannedFiles: number }> {
  const needle = String(query || '').trim();
  if (!needle) throw new Error('Nothing to search for.');
  const abs = resolveInsideWorkspace(relPath);
  const entries = await walk(abs, '');
  const matches: CodeMatch[] = [];
  let scannedFiles = 0;

  let regex: RegExp;
  try {
    regex = new RegExp(needle, 'i');
  } catch {
    regex = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }

  for (const file of entries) {
    if (file.isDir || file.size > MAX_FILE_BYTES) continue;
    if (!TEXT_EXTENSIONS.has(path.extname(file.rel).toLowerCase()) && !/next\.config|vite\.config|dockerfile/i.test(file.rel)) continue;
    scannedFiles += 1;
    let content = '';
    try {
      content = await fs.readFile(file.abs, 'utf8');
    } catch {
      continue;
    }
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (regex.test(lines[i])) {
        matches.push({ file: file.rel, line: i + 1, text: lines[i].trim().slice(0, 160) });
        if (matches.length >= 50) return { matches, scannedFiles };
      }
    }
  }
  return { matches, scannedFiles };
}
