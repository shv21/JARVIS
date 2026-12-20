import { z } from 'zod';
import path from 'node:path';
import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { prisma } from '../db';
import { executeTool as executeJobTool } from '../tools';
import { ensureWorkspace, relativeToWorkspace, resolveInsideWorkspace, workspaceRoot } from './workspace';
import { runCommand, startBackgroundCommand } from './shell';
import { callDesktopHelper } from './desktop';
import {
  browserClick,
  browserExtract,
  browserNavigate,
  browserScreenshot,
  clickLooksSensitive,
} from './browser';
import { webSearch } from './webSearch';
import { deleteMemory, listMemories, saveMemory, searchMemories, type MemoryCategory } from './memory';
import { buildTemplateFiles, type ProjectTemplate } from './coding/templates';
import { inspectProject, searchCode } from './coding/inspector';
import { patchFile } from './coding/patcher';
import { runSelfDebug } from './coding/selfDebug';
import { runBrowserTest } from './coding/browserTest';
import { saveProjectNote, searchProjectNotes } from './coding/projectMemory';
import { completeTask, createTask, deleteTask, listTasks, updateTask } from '../proactive/tasks';
import { createReminder } from '../proactive/reminders';
import { generateBriefing } from '../proactive/briefing';
import { createMonitor, deleteMonitor, listMonitors, runMonitor, setMonitorEnabled } from '../proactive/monitors';
import { runIntegrationTool } from '../integrations';

/**
 * Agent tool registry - the ONLY way the AI can touch the outside world.
 * Every tool has a Zod input schema, a permission level and an implementation.
 */

export const agentToolArgs = {
  web_search: z.object({ query: z.string().trim().min(1).max(300) }),
  browser_navigate: z.object({ url: z.string().trim().min(3).max(2000) }),
  browser_extract: z.object({ selector: z.string().trim().max(300).optional() }),
  browser_click: z.object({ selector: z.string().trim().min(1).max(300) }),
  browser_screenshot: z.object({}),
  file_read: z.object({ path: z.string().trim().min(1).max(300) }),
  file_write: z.object({ path: z.string().trim().min(1).max(300), content: z.string().max(200000) }),
  file_list: z.object({ path: z.string().trim().max(300).optional() }),
  folder_create: z.object({ path: z.string().trim().min(1).max(300) }),
  file_rename: z.object({ from: z.string().trim().min(1).max(300), to: z.string().trim().min(1).max(300) }),
  code_execute: z.object({
    language: z.enum(['javascript', 'typescript', 'python', 'go', 'rust']),
    code: z.string().min(1).max(50000),
  }),
  project_create: z.object({
    name: z.string().trim().min(1).max(80),
    template: z.enum(['portfolio', 'static', 'node-cli', 'next-app', 'react-app', 'express-api', 'fastapi']),
  }),
  terminal_execute: z.object({
    command: z.string().trim().min(1).max(500),
    projectPath: z.string().trim().max(300).optional(),
  }),
  job_management: z.object({
    action: z.enum(['add', 'list', 'update', 'delete', 'statistics', 'followups']),
    args: z.record(z.unknown()).optional(),
  }),
  memory_save: z.object({
    key: z.string().trim().min(1).max(100),
    value: z.string().trim().min(1).max(2000),
    category: z.enum(['preference', 'project', 'decision', 'context', 'general']).optional(),
  }),
  memory_search: z.object({ query: z.string().trim().max(100).optional() }),
  memory_forget: z.object({ query: z.string().trim().min(1).max(100) }),
  app_open: z.object({ name: z.string().trim().min(1).max(120) }),
  app_close: z.object({ name: z.string().trim().max(120).optional() }),
  window_list: z.object({}),
  window_switch: z.object({ title: z.string().trim().min(1).max(160) }),
  desktop_type: z.object({ text: z.string().min(1).max(2000) }),
  desktop_keys: z.object({ keys: z.array(z.string().trim().min(1).max(30)).min(1).max(4) }),
  desktop_click: z.object({ x: z.coerce.number().int().min(0).max(10000), y: z.coerce.number().int().min(0).max(10000) }),
  desktop_scroll: z.object({ amount: z.coerce.number().int().min(-50).max(50) }),
  desktop_screenshot: z.object({}),
  desktop_ocr: z.object({ imagePath: z.string().trim().max(500).optional() }),
  open_project: z.object({ name: z.string().trim().min(1).max(120) }),
  dev_server_start: z.object({
    command: z.string().trim().min(1).max(300),
    projectPath: z.string().trim().max(300).optional(),
  }),
  project_inspect: z.object({ path: z.string().trim().max(300).optional() }),
  code_search: z.object({ query: z.string().trim().min(1).max(200), path: z.string().trim().max(300).optional() }),
  file_patch: z.object({
    path: z.string().trim().min(1).max(300),
    find: z.string().min(1).max(20000),
    replace: z.string().max(20000),
    replaceAll: z.boolean().optional(),
  }),
  self_debug: z.object({
    command: z.string().trim().min(1).max(300),
    projectPath: z.string().trim().max(300).optional(),
    maxAttempts: z.coerce.number().int().min(1).max(4).default(2),
  }),
  browser_test: z.object({ url: z.string().trim().min(3).max(2000), expectText: z.string().trim().max(200).optional() }),
  project_memory_save: z.object({
    project: z.string().trim().min(1).max(120),
    note: z.string().trim().min(1).max(4000),
    category: z.enum(['purpose', 'stack', 'decision', 'issue', 'change', 'command', 'general']).optional(),
  }),
  project_memory_search: z.object({
    project: z.string().trim().max(120).optional(),
    query: z.string().trim().max(200).optional(),
  }),
  task_management: z.object({
    action: z.enum(['create', 'list', 'update', 'complete', 'delete']),
    args: z.record(z.unknown()).optional(),
  }),
  reminder_create: z.object({
    message: z.string().trim().min(1).max(500),
    when: z.string().trim().min(1).max(200),
    recurrence: z.enum(['daily', 'weekly', 'weekdays', 'monthly']).nullable().optional(),
  }),
  briefing_get: z.object({}),
  monitor_management: z.object({
    action: z.enum(['create', 'list', 'toggle', 'delete', 'run']),
    args: z.record(z.unknown()).optional(),
  }),
  gmail: z.object({
    action: z.enum(['search', 'list', 'read', 'draft', 'send']),
    query: z.string().trim().max(300).optional(),
    id: z.string().trim().max(300).optional(),
    to: z.string().trim().max(300).optional(),
    subject: z.string().trim().max(300).optional(),
    body: z.string().max(8000).optional(),
    limit: z.coerce.number().int().min(1).max(20).optional(),
  }),
  calendar: z.object({
    action: z.enum(['list', 'create', 'update', 'cancel']),
    id: z.string().trim().max(300).optional(),
    summary: z.string().trim().max(300).optional(),
    start: z.string().trim().max(60).optional(),
    end: z.string().trim().max(60).optional(),
    from: z.string().trim().max(60).optional(),
    to: z.string().trim().max(60).optional(),
    description: z.string().max(2000).optional(),
    location: z.string().trim().max(200).optional(),
    force: z.boolean().optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  }),
  drive: z.object({
    action: z.enum(['search', 'read', 'upload']),
    query: z.string().trim().max(200).optional(),
    id: z.string().trim().max(300).optional(),
    name: z.string().trim().max(200).optional(),
    content: z.string().max(50000).optional(),
    mimeType: z.string().trim().max(100).optional(),
  }),
  github: z.object({
    action: z.enum(['repos', 'repo', 'issues', 'pulls', 'commits', 'create_issue', 'activity']),
    owner: z.string().trim().max(100).optional(),
    repo: z.string().trim().max(200).optional(),
    state: z.enum(['open', 'closed', 'all']).optional(),
    title: z.string().trim().max(300).optional(),
    body: z.string().max(5000).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  }),
  telegram: z.object({
    action: z.enum(['send', 'updates', 'me', 'set_webhook']),
    chatId: z.string().trim().max(100).optional(),
    text: z.string().max(4000).optional(),
    url: z.string().trim().max(500).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  }),
  notion: z.object({
    action: z.enum(['search', 'read', 'create_page']),
    query: z.string().trim().max(200).optional(),
    pageId: z.string().trim().max(200).optional(),
    title: z.string().trim().max(200).optional(),
    content: z.string().max(5000).optional(),
    parentPageId: z.string().trim().max(200).optional(),
  }),
  task_engine: z.object({
    action: z.enum(['create', 'list', 'status', 'run', 'pause', 'resume', 'cancel']),
    goal: z.string().trim().max(500).optional(),
    taskId: z.string().trim().max(40).optional(),
  }),
};

export type AgentToolName = keyof typeof agentToolArgs;
export type PermissionLevel = 'safe' | 'confirm';

export const TOOL_DESCRIPTIONS: Record<AgentToolName, string> = {
  web_search: 'Search the web and return titles, URLs and snippets. Args: query.',
  browser_navigate: 'Open a URL in the agent browser. Args: url (full https URL).',
  browser_extract: 'Read the visible text of the open page (or a CSS selector). Args: selector?.',
  browser_click: 'Click an element by CSS selector on the open page. Args: selector.',
  browser_screenshot: 'Capture a screenshot of the open page. Args: none.',
  file_read: 'Read a text file from the workspace. Args: path (relative).',
  file_write: 'Create or overwrite a file in the workspace. Args: path, content.',
  file_list: 'List files in the workspace (or a subfolder). Args: path?.',
  folder_create: 'Create a folder (recursively) in the workspace. Args: path.',
  file_rename: 'Rename/move a file inside the workspace. Args: from, to.',
  code_execute: 'Run a code snippet in the workspace and return its output. Args: language (javascript|typescript|python|go|rust), code.',
  project_create: 'Scaffold a starter project. Args: name, template (portfolio|node-cli|static).',
  terminal_execute: 'Run an allowlisted terminal command (e.g. npm install, node script.js), optionally inside a project folder. Args: command, projectPath?.',
  job_management: 'Manage tracked jobs. Args: action (add|list|update|delete|statistics|followups), args.',
  memory_save: 'Remember a durable fact about the user or a project. Args: key, value, category?.',
  memory_search: 'Look up remembered facts. Args: query?.',
  memory_forget: 'Delete memories matching a query (requires approval). Args: query.',
  app_open: 'Open a desktop application by name (e.g. "Visual Studio Code", "Google Chrome"). Args: name.',
  app_close: 'Close a running application window by name (closes the focused window when name is omitted). Args: name?.',
  window_list: 'List visible windows on the desktop. Args: none.',
  window_switch: 'Bring a window to the front by (partial) title. Args: title.',
  desktop_type: 'Type text into the focused window using real keyboard input. Args: text.',
  desktop_keys: 'Press a key or shortcut in the focused window, e.g. ["ctrl","s"] or ["enter"]. Args: keys.',
  desktop_click: 'Click at screen coordinates (left click). Args: x, y.',
  desktop_scroll: 'Scroll the mouse wheel in the focused window (positive = up). Args: amount.',
  desktop_screenshot: 'Capture the whole screen to a PNG in the workspace. Args: none.',
  desktop_ocr: 'Read text from a screenshot using Windows OCR (not full visual understanding). Args: imagePath?.',
  open_project: 'Open a project folder from the workspace in VS Code (or Explorer). Args: name.',
  dev_server_start: 'Start a long-running process such as a dev server in the background and return its PID and log path. Args: command, projectPath?.',
  project_inspect: 'Inspect a project folder: stack, dependencies, scripts, config files, entry points, git status and file tree. Args: path?.',
  code_search: 'Search source files by text or regex inside a project. Args: query, path?.',
  file_patch: 'Safely modify a file with an exact find/replace (validated, backed up). Args: path, find, replace, replaceAll?.',
  self_debug: 'Run a command and, if it fails, let the local model diagnose and patch the errors, then rerun (bounded). Args: command, projectPath?, maxAttempts?.',
  browser_test: 'Open a running project in the browser, check for console errors and structure, verify expected text, and capture a screenshot. Args: url, expectText?.',
  project_memory_save: 'Remember a durable note about a project (purpose, stack, decision, known issue...). Args: project, note, category?.',
  project_memory_search: 'Look up project notes. Args: project?, query?.',
  task_management: 'Manage personal tasks. Args: action (create|list|update|complete|delete), args (title, priority, dueAt, recurrence, status, id...).',
  reminder_create: 'Schedule a one-time or recurring reminder in natural language. Args: message, when (e.g. "tomorrow 9am", "in 2 hours", "every Monday"), recurrence?.',
  briefing_get: 'Generate today\u2019s briefing (tasks, deadlines, follow-ups, monitors, alerts). Args: none.',
  monitor_management: 'Manage monitoring rules. Args: action (create|list|toggle|delete|run), args (type research|project|job_followups, name, query, projectPath, schedule, id, enabled).',
  gmail: 'Read, search, draft and send email via Gmail. Args: action (search|list|read|draft|send), query, id, to, subject, body, limit?. Sending needs approval.',
  calendar: 'View and manage Google Calendar. Args: action (list|create|update|cancel), summary, start, end, from, to, id, description, location, force?, limit?. Changes need approval and check conflicts.',
  drive: 'Google Drive files. Args: action (search|read|upload), query, id, name, content, mimeType?. Uploads need approval.',
  github: 'GitHub data and actions. Args: action (repos|repo|issues|pulls|commits|create_issue|activity), owner, repo (owner/name), state, title, body, limit?. Creating issues needs approval.',
  telegram: 'Telegram bot: send notifications or read updates. Args: action (send|updates|me|set_webhook), chatId, text, url, limit?. Sending needs approval.',
  notion: 'Notion pages. Args: action (search|read|create_page), query, pageId, title, content, parentPageId?. Creating pages needs approval.',
  task_engine: 'Plan and execute complex multi-step tasks persistently (survives restarts, supports approvals). Args: action (create|list|status|run|pause|resume|cancel), goal (for create), taskId?.',
};

export const AGENT_TOOL_CATALOG = (Object.keys(agentToolArgs) as AgentToolName[])
  .map((name) => `- ${name}: ${TOOL_DESCRIPTIONS[name]}`)
  .join('\n');

export function permissionFor(name: AgentToolName, args: Record<string, unknown>): PermissionLevel {
  if (name === 'terminal_execute' || name === 'code_execute' || name === 'dev_server_start' || name === 'self_debug') return 'confirm';
  if (name === 'app_close') return 'confirm';
  if (name === 'desktop_type' || name === 'desktop_keys' || name === 'desktop_click') return 'confirm';
  if (name === 'browser_click' && clickLooksSensitive(String(args.selector || ''))) return 'confirm';
  if (name === 'job_management' && args.action === 'delete') return 'confirm';
  if (name === 'memory_forget') return 'confirm';
  if (name === 'gmail' && args.action === 'send') return 'confirm';
  if (name === 'calendar' && ['create', 'update', 'cancel'].includes(String(args.action))) return 'confirm';
  if (name === 'drive' && args.action === 'upload') return 'confirm';
  if (name === 'github' && args.action === 'create_issue') return 'confirm';
  if (name === 'telegram' && args.action === 'send') return 'confirm';
  if (name === 'notion' && args.action === 'create_page') return 'confirm';
  return 'safe';
}

export type ToolExecution = { ok: boolean; output: string; data?: unknown };

const PORTFOLIO_HTML = (name: string) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${name} - Portfolio</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <header class="nav">
    <span class="logo">${name}</span>
    <nav>
      <a href="#about">About</a>
      <a href="#projects">Projects</a>
      <a href="#contact">Contact</a>
    </nav>
  </header>
  <main>
    <section class="hero">
      <h1>Hi, I'm ${name}</h1>
      <p>Full-stack developer building thoughtful web experiences.</p>
      <a class="cta" href="#contact">Get in touch</a>
    </section>
    <section id="about">
      <h2>About</h2>
      <p>Short intro about you, your stack and what you love building.</p>
    </section>
    <section id="projects">
      <h2>Projects</h2>
      <div class="grid">
        <article class="card"><h3>Project One</h3><p>What it does and the stack used.</p><a href="#">View</a></article>
        <article class="card"><h3>Project Two</h3><p>What it does and the stack used.</p><a href="#">View</a></article>
        <article class="card"><h3>Project Three</h3><p>What it does and the stack used.</p><a href="#">View</a></article>
      </div>
    </section>
    <section id="contact">
      <h2>Contact</h2>
      <p>Email: you@example.com</p>
    </section>
  </main>
  <footer><p>© <span id="year"></span> ${name}</p></footer>
  <script src="script.js"></script>
</body>
</html>
`;

const PORTFOLIO_CSS = `:root { --bg: #0b1120; --panel: #111a2e; --text: #e2e8f0; --muted: #94a3b8; --accent: #38bdf8; }
* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--bg); color: var(--text); line-height: 1.6; }
.nav { display: flex; justify-content: space-between; align-items: center; padding: 18px 24px; position: sticky; top: 0; background: rgba(11,17,32,0.85); backdrop-filter: blur(8px); }
.logo { font-weight: 700; color: var(--accent); }
.nav a { color: var(--muted); margin-left: 18px; text-decoration: none; }
.nav a:hover { color: var(--text); }
main { max-width: 960px; margin: 0 auto; padding: 0 24px; }
.hero { padding: 80px 0 60px; }
.hero h1 { font-size: clamp(2rem, 5vw, 3.2rem); margin: 0 0 12px; }
.hero p { color: var(--muted); max-width: 520px; }
.cta { display: inline-block; margin-top: 20px; padding: 10px 22px; border-radius: 999px; background: var(--accent); color: #082f49; font-weight: 600; text-decoration: none; }
section { padding: 40px 0; }
h2 { font-size: 1.5rem; margin-bottom: 16px; }
.grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
.card { background: var(--panel); border: 1px solid rgba(148,163,184,0.15); border-radius: 14px; padding: 18px; }
.card h3 { margin: 0 0 6px; }
.card p { color: var(--muted); margin: 0 0 12px; font-size: 0.92rem; }
.card a { color: var(--accent); text-decoration: none; font-size: 0.9rem; }
footer { text-align: center; color: var(--muted); padding: 30px; font-size: 0.85rem; }
`;

const PORTFOLIO_JS = `document.getElementById("year").textContent = new Date().getFullYear();

for (const link of document.querySelectorAll('a[href^="#"]')) {
  link.addEventListener("click", (event) => {
    const target = document.querySelector(link.getAttribute("href"));
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: "smooth" });
  });
}
`;

function sanitizeProjectName(name: string): string {
  return String(name || 'project')
    .toLowerCase()
    .replace(/[^a-z0-9-_ ]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60) || 'project';
}

async function executeCode(language: string, code: string): Promise<ToolExecution> {
  const root = await ensureWorkspace();
  const tmpDir = path.join(root, '.jarvis', 'tmp');
  await fs.mkdir(tmpDir, { recursive: true });
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const specs: Record<string, { ext: string; run: (rel: string) => string | null }> = {
    javascript: { ext: 'js', run: (rel) => `node ${rel}` },
    typescript: { ext: 'ts', run: (rel) => `node ${rel}` },
    python: { ext: 'py', run: (rel) => `python ${rel}` },
    go: { ext: 'go', run: (rel) => `go run ${rel}` },
    rust: { ext: 'rs', run: () => null },
  };
  const spec = specs[language];
  const rel = `.jarvis/tmp/snippet-${stamp}.${spec.ext}`;
  const abs = path.join(root, rel.split('/').join(path.sep));
  await fs.writeFile(abs, code, 'utf8');

  if (language === 'rust') {
    const compile = await runCommand(`rustc ${rel} -o .jarvis/tmp/rust-${stamp}.exe`, { timeoutMs: 120000 });
    if (!compile.ok) {
      return { ok: false, output: `Compilation failed:\n${compile.stderr || compile.stdout}` };
    }
    const exe = path.join(tmpDir, `rust-${stamp}.exe`);
    const run = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
      let stdout = '';
      let stderr = '';
      const child = spawn(exe, [], { cwd: root, shell: false, windowsHide: true });
      const timer = setTimeout(() => child.kill('SIGKILL'), 30000);
      child.stdout.on('data', (c: Buffer) => (stdout += c.toString()));
      child.stderr.on('data', (c: Buffer) => (stderr += c.toString()));
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code, stdout, stderr });
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        resolve({ code: null, stdout, stderr: stderr + err.message });
      });
    });
    return {
      ok: run.code === 0,
      output: `[rustc compiled OK, exit ${run.code}]\n${run.stdout}${run.stderr ? '\n[stderr]\n' + run.stderr : ''}`,
    };
  }

  const command = spec.run(rel) as string;
  const result = await runCommand(command, { timeoutMs: 60000 });
  return {
    ok: result.ok,
    output: `$ ${command}\n${result.stdout}${result.stderr ? `\n[stderr]\n${result.stderr}` : ''}\n[exit ${result.exitCode}${result.timedOut ? ', timed out' : ''}]`,
  };
}

async function createProject(name: string, template: string): Promise<ToolExecution> {
  const slug = sanitizeProjectName(name);
  const dir = resolveInsideWorkspace(slug);
  await fs.mkdir(dir, { recursive: true });
  const written: string[] = [];

  const templated = buildTemplateFiles(template as ProjectTemplate, slug);
  if (templated) {
    for (const [rel, content] of Object.entries(templated)) {
      const fileAbs = path.join(dir, rel.split('/').join(path.sep));
      await fs.mkdir(path.dirname(fileAbs), { recursive: true });
      await fs.writeFile(fileAbs, content, 'utf8');
      written.push(rel);
    }
    // Git gives the coding agent rollback support for later changes.
    const gitInit = await runCommand('git init', { cwdRel: slug });
    return {
      ok: true,
      output: `Project created at ${slug}/ (${written.join(', ')}).${gitInit.ok ? ' Git initialized for rollback.' : ''}`,
      data: { path: slug, files: written, git: gitInit.ok },
    };
  }

  if (template === 'portfolio') {
    await fs.writeFile(path.join(dir, 'index.html'), PORTFOLIO_HTML(slug), 'utf8');
    await fs.writeFile(path.join(dir, 'styles.css'), PORTFOLIO_CSS, 'utf8');
    await fs.writeFile(path.join(dir, 'script.js'), PORTFOLIO_JS, 'utf8');
    written.push('index.html', 'styles.css', 'script.js');
  } else if (template === 'static') {
    await fs.writeFile(path.join(dir, 'index.html'), `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1" />\n  <title>${slug}</title>\n  <link rel="stylesheet" href="styles.css" />\n</head>\n<body>\n  <h1>${slug}</h1>\n  <p>Edit index.html to get started.</p>\n</body>\n</html>\n`, 'utf8');
    await fs.writeFile(path.join(dir, 'styles.css'), 'body { font-family: system-ui, sans-serif; margin: 40px auto; max-width: 720px; }\n', 'utf8');
    written.push('index.html', 'styles.css');
  } else {
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: slug, version: '0.1.0', private: true, type: 'module', scripts: { start: 'node index.js' } }, null, 2), 'utf8');
    await fs.writeFile(path.join(dir, 'index.js'), `console.log("Hello from ${slug}!");\n`, 'utf8');
    await fs.writeFile(path.join(dir, 'README.md'), `# ${slug}\n\nRun with:\n\n\`\`\`bash\nnode index.js\n\`\`\`\n`, 'utf8');
    written.push('package.json', 'index.js', 'README.md');
  }

  return { ok: true, output: `Project created at ${slug}/ (${written.join(', ')}).`, data: { path: slug, files: written } };
}

const JOB_ACTION_MAP: Record<string, string> = {
  add: 'add_job',
  list: 'list_jobs',
  update: 'update_job',
  delete: 'delete_job',
  statistics: 'get_job_statistics',
  followups: 'get_pending_followups',
};

async function executeAgentToolImpl(name: AgentToolName, args: Record<string, unknown>): Promise<ToolExecution> {
  switch (name) {
    case 'web_search': {
      const res = await webSearch(String(args.query));
      if (res.results.length === 0) throw new Error(res.error || 'No search results.');
      return {
        ok: true,
        output: res.results.map((r, i) => `${i + 1}. ${r.title} - ${r.url}${r.snippet ? `\n   ${r.snippet}` : ''}`).join('\n'),
        data: res.results,
      };
    }
    case 'browser_navigate': {
      const res = await browserNavigate(String(args.url));
      return { ok: true, output: `Opened ${res.url}${res.title ? ` ("${res.title}")` : ''} [HTTP ${res.status}]`, data: res };
    }
    case 'browser_extract': {
      const res = await browserExtract(args.selector ? String(args.selector) : undefined);
      return { ok: true, output: `${res.title ? res.title + ' - ' : ''}${res.url}\n\n${res.text}${res.truncated ? '\n\n[truncated]' : ''}`, data: res };
    }
    case 'browser_click': {
      const res = await browserClick(String(args.selector));
      return { ok: true, output: `Clicked "${args.selector}". Now at ${res.url}${res.title ? ` ("${res.title}")` : ''}`, data: res };
    }
    case 'browser_screenshot': {
      const res = await browserScreenshot();
      return { ok: true, output: `Screenshot saved: ${res.path}`, data: res };
    }
    case 'file_read': {
      const abs = resolveInsideWorkspace(String(args.path));
      const content = await fs.readFile(abs, 'utf8');
      return { ok: true, output: content.slice(0, 20000), data: { path: relativeToWorkspace(abs), chars: content.length } };
    }
    case 'file_write': {
      const abs = resolveInsideWorkspace(String(args.path));
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, String(args.content), 'utf8');
      return { ok: true, output: `Wrote ${String(args.content).length} characters to ${relativeToWorkspace(abs)}.`, data: { path: relativeToWorkspace(abs) } };
    }
    case 'file_list': {
      const abs = args.path ? resolveInsideWorkspace(String(args.path)) : await ensureWorkspace();
      const entries = await fs.readdir(abs, { withFileTypes: true });
      const rows = entries.slice(0, 200).map((e) => `${e.isDirectory() ? '[dir] ' : '      '}${e.name}`);
      return {
        ok: true,
        output: `Workspace root: ${workspaceRoot()}\nContents of ${abs}:\n${rows.join('\n') || '(empty)'}`,
        data: { absolutePath: abs, entries: entries.map((e) => ({ name: e.name, dir: e.isDirectory() })) },
      };
    }
    case 'folder_create': {
      const abs = resolveInsideWorkspace(String(args.path));
      await fs.mkdir(abs, { recursive: true });
      return { ok: true, output: `Folder ready: ${abs}`, data: { path: relativeToWorkspace(abs), absolutePath: abs } };
    }
    case 'file_rename': {
      const absFrom = resolveInsideWorkspace(String(args.from));
      const absTo = resolveInsideWorkspace(String(args.to));
      await fs.rename(absFrom, absTo);
      return { ok: true, output: `Renamed ${relativeToWorkspace(absFrom)} -> ${relativeToWorkspace(absTo)}` };
    }
    case 'code_execute': {
      return executeCode(String(args.language), String(args.code));
    }
    case 'project_create': {
      return createProject(String(args.name), String(args.template));
    }
    case 'terminal_execute': {
      const result = await runCommand(String(args.command), {
        cwdRel: args.projectPath ? String(args.projectPath) : undefined,
        timeoutMs: 300000,
      });
      return {
        ok: result.ok,
        output: `$ ${args.command}${args.projectPath ? ` (in ${args.projectPath})` : ''}\n${result.stdout}${result.stderr ? `\n[stderr]\n${result.stderr}` : ''}\n[exit ${result.exitCode}${result.timedOut ? ', timed out' : ''}]`,
        data: { exitCode: result.exitCode },
      };
    }
    case 'job_management': {
      const action = String(args.action);
      const toolName = JOB_ACTION_MAP[action];
      const result = await executeJobTool(toolName, args.args || {});
      if (!result.ok) throw new Error(result.error || 'Job operation failed.');
      const data = result.data;
      let output: string;
      if (Array.isArray(data)) {
        output = data.length
          ? data.map((j: { title?: string; company?: string; status?: string }) => `- ${j.title || ''} at ${j.company || ''} (${j.status || ''})`).join('\n')
          : 'No matching jobs.';
      } else {
        output = JSON.stringify(data, null, 2).slice(0, 4000);
      }
      return { ok: true, output, data };
    }
    case 'memory_save': {
      const result = await saveMemory({
        key: String(args.key),
        value: String(args.value),
        category: (args.category as MemoryCategory) || 'general',
      });
      const conflictNote = result.conflict
        ? result.conflict.resolved === 'kept_existing'
          ? ` I kept the existing value ("${result.conflict.previousValue.slice(0, 80)}") because it is more important.`
          : ` I updated it from "${result.conflict.previousValue.slice(0, 80)}".`
        : '';
      return {
        ok: true,
        output: `Remembered "${result.memory.key}" (${result.action}).${conflictNote}`,
        data: result,
      };
    }
    case 'memory_search': {
      const list = await searchMemories(args.query ? String(args.query) : '');
      return {
        ok: true,
        output: list.length ? list.map((m) => `- ${m.key}: ${m.value}`).join('\n') : 'No memories found.',
        data: list,
      };
    }
    case 'memory_forget': {
      const matches = await searchMemories(String(args.query));
      if (matches.length === 0) return { ok: true, output: `Nothing in memory matches "${args.query}".` };
      const removed: string[] = [];
      for (const memory of matches.slice(0, 5)) {
        await deleteMemory(memory.id);
        removed.push(memory.key);
      }
      return { ok: true, output: `Forgot: ${removed.join(', ')}.`, data: removed };
    }
    case 'app_open': {
      const res = await callDesktopHelper('open_app', { name: String(args.name) });
      if (!res.ok) throw new Error(String(res.error || 'Could not open that app.'));
      return { ok: true, output: `Opened ${res.opened}.`, data: res };
    }
    case 'app_close': {
      const res = args.name
        ? await callDesktopHelper('close_window', { title: String(args.name) })
        : await callDesktopHelper('close_active');
      if (!res.ok) throw new Error(String(res.error || 'Could not close that app.'));
      return { ok: true, output: `Closed window: ${res.closed}.`, data: res };
    }
    case 'window_list': {
      const res = await callDesktopHelper('list_windows');
      if (!res.ok) throw new Error(String(res.error || 'Could not list windows.'));
      const windows = (res.windows as Array<{ title: string }>) || [];
      return { ok: true, output: windows.map((w) => `- ${w.title}`).join('\n') || 'No visible windows.', data: res };
    }
    case 'window_switch': {
      const res = await callDesktopHelper('switch_window', { title: String(args.title) });
      if (!res.ok) throw new Error(String(res.error || 'Could not switch windows.'));
      return { ok: true, output: `Switched to: ${res.switchedTo}.`, data: res };
    }
    case 'desktop_type': {
      const res = await callDesktopHelper('type_text', { text: String(args.text) });
      if (!res.ok) throw new Error(String(res.error || 'Could not type.'));
      return { ok: true, output: `Typed ${res.typed} characters into the focused window.`, data: res };
    }
    case 'desktop_keys': {
      const res = await callDesktopHelper('press_keys', { keys: args.keys });
      if (!res.ok) throw new Error(String(res.error || 'Could not press keys.'));
      return { ok: true, output: `Pressed ${(args.keys as string[]).join('+')}.`, data: res };
    }
    case 'desktop_click': {
      const res = await callDesktopHelper('click', { x: args.x, y: args.y });
      if (!res.ok) throw new Error(String(res.error || 'Could not click.'));
      return { ok: true, output: `Clicked at (${args.x}, ${args.y}).`, data: res };
    }
    case 'desktop_scroll': {
      const res = await callDesktopHelper('scroll', { amount: args.amount });
      if (!res.ok) throw new Error(String(res.error || 'Could not scroll.'));
      return { ok: true, output: `Scrolled by ${args.amount}.`, data: res };
    }
    case 'desktop_screenshot': {
      await ensureWorkspace();
      const rel = `.jarvis/screenshots/screen-${Date.now()}.png`;
      const abs = resolveInsideWorkspace(rel);
      const res = await callDesktopHelper('screenshot', { out_path: abs.split(path.sep).join('/') });
      if (!res.ok) throw new Error(String(res.error || 'Could not capture the screen.'));
      return {
        ok: true,
        output: `Screenshot saved: ${rel} (${res.width}x${res.height}). Use desktop_ocr to read its text.`,
        data: { ...res, path: rel },
      };
    }
    case 'desktop_ocr': {
      let imagePath = args.imagePath ? resolveInsideWorkspace(String(args.imagePath)) : '';
      if (!imagePath) {
        const dir = resolveInsideWorkspace('.jarvis/screenshots');
        let latest = '';
        try {
          const entries = await fs.readdir(dir);
          const pngs = entries.filter((e) => e.endsWith('.png')).sort();
          if (pngs.length) latest = path.join(dir, pngs[pngs.length - 1]);
        } catch {
          /* no screenshots yet */
        }
        if (!latest) throw new Error('No screenshot found. Run desktop_screenshot first.');
        imagePath = latest;
      }
      const res = await callDesktopHelper('ocr', { image_path: imagePath.split(path.sep).join('/') }, { timeoutMs: 45000 });
      if (!res.ok) throw new Error(String(res.error || 'OCR failed.'));
      return { ok: true, output: String(res.text || res.note || '(no text found)'), data: res };
    }
    case 'open_project': {
      const root = await ensureWorkspace();
      const hint = String(args.name).toLowerCase();
      const entries = await fs.readdir(root, { withFileTypes: true });
      const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name);
      const match = dirs.find((d) => d.toLowerCase() === hint) || dirs.find((d) => d.toLowerCase().includes(hint));
      if (!match) {
        throw new Error(`No project folder matching "${args.name}" in the workspace. Available: ${dirs.join(', ') || '(none)'}.`);
      }
      const abs = resolveInsideWorkspace(match);
      const res = await callDesktopHelper('open_path', { path: abs });
      if (!res.ok) throw new Error(String(res.error || 'Could not open the project.'));
      return { ok: true, output: `Opened ${match} in ${res.openedIn}.`, data: res };
    }
    case 'dev_server_start': {
      const res = await startBackgroundCommand(String(args.command), {
        projectPath: args.projectPath ? String(args.projectPath) : '.',
      });
      if (!res.ok) throw new Error(res.error);
      return {
        ok: true,
        output: `Started "${args.command}" (PID ${res.pid}). Output is logged to ${res.logPath} - read it with file_read.`,
        data: res,
      };
    }
    case 'project_inspect': {
      const info = await inspectProject(args.path ? String(args.path) : '.');
      const lines = [
        `Project: ${info.path} (${info.absolutePath})`,
        `Stack: ${info.stack.join(', ') || 'unknown'}`,
        `Files: ${info.fileCount}`,
        Object.keys(info.scripts).length
          ? `Scripts: ${Object.entries(info.scripts).map(([k, v]) => `${k}="${v}"`).join(', ')}`
          : null,
        info.entryPoints.length ? `Entry points: ${info.entryPoints.join(', ')}` : null,
        info.configFiles.length ? `Config: ${info.configFiles.join(', ')}` : null,
        info.gitStatus !== null ? `Git: ${info.gitStatus || 'clean'}` : null,
        `Tree:\n${info.tree.slice(0, 60).join('\n')}`,
      ].filter(Boolean);
      return { ok: true, output: lines.join('\n').slice(0, 8000), data: info };
    }
    case 'code_search': {
      const res = await searchCode({ query: String(args.query), relPath: args.path ? String(args.path) : '.' });
      return {
        ok: true,
        output: res.matches.length
          ? res.matches.map((m) => `${m.file}:${m.line}: ${m.text}`).join('\n')
          : `No matches in ${res.scannedFiles} files.`,
        data: res,
      };
    }
    case 'file_patch': {
      const res = await patchFile({
        path: String(args.path),
        find: String(args.find),
        replace: String(args.replace ?? ''),
        replaceAll: Boolean(args.replaceAll),
      });
      return {
        ok: true,
        output: `Patched ${res.path} (${res.replaced} replacement${res.replaced === 1 ? '' : 's'}, backup: ${res.backup}).`,
        data: res,
      };
    }
    case 'self_debug': {
      const res = await runSelfDebug({
        command: String(args.command),
        projectPath: args.projectPath ? String(args.projectPath) : '.',
        maxAttempts: Number(args.maxAttempts) || 2,
      });
      const summary = res.attempts
        .map((a) => `attempt ${a.attempt}: ${a.ok ? 'PASS' : 'FAIL'}${a.fixes.length ? ` (${a.fixes.filter((f) => f.applied).length} fix(es) applied)` : ''}`)
        .join('\n');
      return {
        ok: res.ok,
        output: `${res.ok ? 'Command passes now.' : 'Command still failing.'}\n${summary}${res.note ? `\nNote: ${res.note}` : ''}\n\n${res.finalOutput.slice(0, 2500)}`,
        data: res,
      };
    }
    case 'browser_test': {
      const res = await runBrowserTest({
        url: String(args.url),
        expectText: args.expectText ? String(args.expectText) : undefined,
      });
      return {
        ok: res.ok,
        output: [
          `${res.ok ? 'Browser test passed' : 'Browser test found problems'}: ${res.url} "${res.title}" [HTTP ${res.status}]`,
          `Links ${res.counts.links}, buttons ${res.counts.buttons}, forms ${res.counts.forms}, inputs ${res.counts.inputs}`,
          res.expectTextFound !== null ? `Expected text ${res.expectTextFound ? 'found' : 'NOT found'}` : null,
          `Console errors: ${res.consoleErrors.length ? res.consoleErrors.join(' | ') : 'none'}`,
          `Screenshot: ${res.screenshot}`,
        ]
          .filter(Boolean)
          .join('\n'),
        data: res,
      };
    }
    case 'project_memory_save': {
      const note = await saveProjectNote({
        project: String(args.project),
        note: String(args.note),
        category: (args.category as never) || 'general',
      });
      return { ok: true, output: `Noted for ${note.project}: ${note.note.slice(0, 120)}`, data: note };
    }
    case 'project_memory_search': {
      const notes = await searchProjectNotes({
        project: args.project ? String(args.project) : undefined,
        query: args.query ? String(args.query) : undefined,
      });
      return {
        ok: true,
        output: notes.length
          ? notes.map((n) => `- [${n.project}/${n.category}] ${n.note}`).join('\n')
          : 'No project notes found.',
        data: notes,
      };
    }
    case 'task_management': {
      const action = String(args.action);
      const a = (args.args || {}) as Record<string, unknown>;
      const resolveTaskId = async (): Promise<string> => {
        const directId = String(a.id || '');
        if (directId) return directId;
        const hint = String(a.title || a.hint || '').trim();
        if (!hint) throw new Error('Tell me which task (title or id).');
        const found = await prisma.task.findMany({ where: { title: { contains: hint }, status: { not: 'completed' } }, take: 2 });
        if (found.length === 0) throw new Error(`No open task matches "${hint}".`);
        if (found.length > 1) throw new Error(`Multiple tasks match "${hint}": ${found.map((t) => t.title).join('; ')}. Be more specific.`);
        return found[0].id;
      };
      if (action === 'create') {
        const task = await createTask({
          title: String(a.title || ''),
          description: a.description ? String(a.description) : undefined,
          priority: (a.priority as 'low' | 'medium' | 'high') || 'medium',
          dueAt: a.dueAt ? new Date(String(a.dueAt)) : null,
          recurrence: a.recurrence ? String(a.recurrence) : null,
          project: a.project ? String(a.project) : null,
        });
        return { ok: true, output: `Task created: ${task.title}${task.dueAt ? ` (due ${task.dueAt.toLocaleString()})` : ''}.`, data: task };
      }
      if (action === 'list') {
        const tasks = await listTasks({ status: a.status ? String(a.status) : undefined });
        const open = tasks.filter((t) => t.status !== 'completed');
        return {
          ok: true,
          output: open.length
            ? open.map((t) => `- [${t.status}/${t.priority}] ${t.title}${t.dueAt ? ` (due ${t.dueAt.toLocaleDateString()})` : ''}`).join('\n')
            : 'No tasks found.',
          data: tasks,
        };
      }
      if (action === 'update') {
        const id = await resolveTaskId();
        const task = await updateTask(id, {
          ...(a.title ? { title: String(a.title) } : {}),
          ...(a.priority ? { priority: a.priority as 'low' | 'medium' | 'high' } : {}),
          ...(a.status ? { status: String(a.status) } : {}),
          ...(a.dueAt ? { dueAt: new Date(String(a.dueAt)) } : {}),
          ...(a.progress !== undefined ? { progress: Number(a.progress) } : {}),
        });
        return { ok: true, output: `Updated "${task.title}" (${task.status}).`, data: task };
      }
      if (action === 'complete') {
        const id = await resolveTaskId();
        const result = await completeTask(id);
        return {
          ok: true,
          output: `Completed "${result.task.title}".${result.next ? ` Next occurrence: ${result.next.dueAt?.toLocaleDateString()}.` : ''}`,
          data: result,
        };
      }
      if (action === 'delete') {
        const id = await resolveTaskId();
        await deleteTask(id);
        return { ok: true, output: 'Task deleted.' };
      }
      throw new Error(`Unknown task action "${action}".`);
    }
    case 'reminder_create': {
      const reminder = await createReminder({
        message: String(args.message),
        when: String(args.when),
        recurrence: (args.recurrence as string) || null,
      });
      return {
        ok: true,
        output: `Reminder scheduled for ${reminder.remindAt.toLocaleString()}: ${reminder.message}${reminder.recurrence ? ` (repeats ${reminder.recurrence})` : ''}.`,
        data: reminder,
      };
    }
    case 'briefing_get': {
      const result = await generateBriefing();
      return { ok: true, output: result.content, data: result };
    }
    case 'monitor_management': {
      const action = String(args.action);
      const a = (args.args || {}) as Record<string, unknown>;
      const resolveRuleId = async (): Promise<string> => {
        const directId = String(a.id || '');
        if (directId) return directId;
        const hint = String(a.name || a.query || '').trim();
        if (!hint) throw new Error('Tell me which monitoring rule (name or id).');
        const found = await prisma.monitorRule.findMany({ where: { name: { contains: hint } }, take: 2 });
        if (found.length === 0) throw new Error(`No monitoring rule matches "${hint}".`);
        if (found.length > 1) throw new Error(`Multiple rules match: ${found.map((m) => m.name).join('; ')}.`);
        return found[0].id;
      };
      if (action === 'create') {
        const monitor = await createMonitor({
          type: (a.type as 'research' | 'project' | 'job_followups') || 'research',
          name: String(a.name || a.query || 'Monitor'),
          config: { query: a.query, projectPath: a.projectPath },
          schedule: a.schedule ? String(a.schedule) : undefined,
        });
        return { ok: true, output: `Monitoring enabled: ${monitor.name} (${monitor.type}, ${monitor.schedule}).`, data: monitor };
      }
      if (action === 'list') {
        const monitors = await listMonitors();
        return {
          ok: true,
          output: monitors.length
            ? monitors
                .map((m) => `- ${m.enabled ? '🟢' : '⚪'} [${m.type}] ${m.name} (${m.schedule})${m.lastResult ? ` - last: ${m.lastResult.slice(0, 80)}` : ''}`)
                .join('\n')
            : 'No monitoring rules yet.',
          data: monitors,
        };
      }
      if (action === 'toggle') {
        const id = await resolveRuleId();
        const monitor = await setMonitorEnabled(id, a.enabled === undefined ? false : Boolean(a.enabled));
        return { ok: true, output: `${monitor.enabled ? 'Resumed' : 'Paused'} monitoring: ${monitor.name}.`, data: monitor };
      }
      if (action === 'delete') {
        const id = await resolveRuleId();
        await deleteMonitor(id);
        return { ok: true, output: 'Monitoring rule deleted.' };
      }
      if (action === 'run') {
        const id = await resolveRuleId();
        const summary = await runMonitor(id);
        return { ok: true, output: summary };
      }
      throw new Error(`Unknown monitor action "${action}".`);
    }
    case 'notion':
    case 'gmail':
    case 'calendar':
    case 'drive':
    case 'github':
    case 'telegram': {
      const result = await runIntegrationTool(name, args as Record<string, unknown>);
      if (!result.ok) throw new Error(result.output);
      return { ok: true, output: result.output, data: result.data };
    }
    case 'task_engine': {
      // Lazy import keeps the tool registry free of circular dependencies.
      const service = await import('./taskEngine/service');
      const { runTask } = await import('./taskEngine/runner');
      const action = String(args.action);

      const resolveTaskId = async (): Promise<string> => {
        if (args.taskId) return String(args.taskId);
        const wanted =
          action === 'pause'
            ? ['running']
            : action === 'resume' || action === 'run'
              ? ['paused', 'awaiting_approval', 'pending']
              : ['running', 'awaiting_approval', 'paused'];
        const latest = await prisma.agentTask.findFirst({
          where: { status: { in: wanted } },
          orderBy: { updatedAt: 'desc' },
        });
        if (!latest) throw new Error(`No ${wanted.join('/')} task found.`);
        return latest.id;
      };

      if (action === 'create') {
        if (!args.goal) throw new Error('Tell me what the task should do.');
        const created = await service.createTaskFromGoal(String(args.goal), 'assistant');
        if (!created.task) {
          return {
            ok: false,
            output: 'I could not turn that into executable steps - try phrasing it as an action.',
          };
        }
        const lines = [`Created task ${created.task.id} (${created.task.status}) with ${created.task.counts.total} steps.`];
        if (created.task.status === 'pending') {
          const report = await runTask(created.task.id);
          lines.push(`Ran it: ${report.status} (${report.executed} steps done${report.failed ? `, ${report.failed} failed` : ''}).`);
        } else {
          lines.push('It needs approval before running - open the Task Engine panel to approve and run it.');
        }
        return { ok: true, output: lines.join('\n'), data: { task: created.task } };
      }
      if (action === 'list') {
        const items = await service.listTasks({});
        return {
          ok: true,
          output: items.length
            ? items.map((t) => `- [${t.status}] ${t.goal.slice(0, 80)} (${t.progress}%, ${t.counts.done}/${t.counts.total})`).join('\n')
            : 'No tasks yet.',
          data: items,
        };
      }
      if (action === 'status') {
        const detail = await service.getTaskDetail(await resolveTaskId());
        if (!detail) throw new Error('Task not found.');
        return {
          ok: true,
          output: `Task "${detail.task.goal}" - ${detail.task.status}, ${detail.task.progress}%\n${detail.steps
            .map((s) => `- [${s.status}] ${s.description}${s.error ? ` (${s.error.slice(0, 80)})` : ''}`)
            .join('\n')}`,
          data: detail,
        };
      }
      if (action === 'run' || action === 'resume') {
        const id = await resolveTaskId();
        const report = await runTask(id);
        return {
          ok: report.status !== 'failed',
          output: `Task ${id}: ${report.status} (${report.executed} steps done${report.failed ? `, ${report.failed} failed` : ''})${report.pendingApproval ? ` - waiting for approval on step ${report.pendingApproval.stepIndex}` : ''}.`,
          data: report,
        };
      }
      if (action === 'pause') {
        const detail = await service.pauseTask(await resolveTaskId());
        return { ok: true, output: `Paused task ${detail?.task.id}.`, data: detail };
      }
      if (action === 'cancel') {
        const detail = await service.cancelTask(await resolveTaskId());
        return { ok: true, output: `Cancelled task ${detail?.task.id}.`, data: detail };
      }
      throw new Error(`Unknown task engine action "${action}".`);
    }
    default:
      throw new Error(`Tool "${name}" is not implemented.`);
  }
}

export type AgentToolContext = { approved?: boolean };

export type ToolOutcome =
  | { ok: true; output: string; data?: unknown }
  | { ok: false; output: string; needsApproval?: { description: string } };

export async function executeAgentTool(name: string, rawArgs: unknown, ctx: AgentToolContext = {}): Promise<ToolOutcome> {
  if (!(name in agentToolArgs)) {
    return { ok: false, output: `Unknown tool "${name}".` };
  }
  const toolName = name as AgentToolName;
  const parsed = agentToolArgs[toolName].safeParse(rawArgs ?? {});
  if (!parsed.success) {
    return { ok: false, output: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
  }
  const args = parsed.data as Record<string, unknown>;

  const permission = permissionFor(toolName, args);
  if (permission === 'confirm' && !ctx.approved) {
    const argsPreview = JSON.stringify(args).slice(0, 160);
    return { ok: false, output: 'Waiting for approval.', needsApproval: { description: `${toolName}(${argsPreview})` } };
  }

  const startedAt = Date.now();
  try {
    const result = await executeAgentToolImpl(toolName, args);
    await prisma.actionLog
      .create({
        data: {
          tool: toolName,
          argsSummary: JSON.stringify(args).slice(0, 300),
          status: result.ok ? 'ok' : 'error',
          outputSummary: String(result.output).slice(0, 300),
          durationMs: Date.now() - startedAt,
        },
      })
      .catch(() => {});
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Tool execution failed.';
    await prisma.actionLog
      .create({
        data: {
          tool: toolName,
          argsSummary: JSON.stringify(args).slice(0, 300),
          status: 'error',
          outputSummary: message.slice(0, 300),
          durationMs: Date.now() - startedAt,
        },
      })
      .catch(() => {});
    return { ok: false, output: message };
  }
}

export { listMemories, deleteMemory };
export { workspaceRoot };
