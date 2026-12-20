import { chatJson, type ChatMessage } from '../ollama';
import { AGENT_TOOL_CATALOG, agentToolArgs, type AgentToolName } from './tools';
import { memoryContext } from './memory';
import { workspaceRoot } from './workspace';

export type PlanStep = {
  tool: AgentToolName;
  args: Record<string, unknown>;
  description: string;
};

export type Plan = {
  goal: string;
  steps: PlanStep[];
  needsChat: boolean;
};

const PLANNER_SYSTEM = `You are the planner inside JARVIS, a personal AI agent on a Windows machine.
Decide whether the user's instruction needs tools or just an answer.
Available tools:
${AGENT_TOOL_CATALOG}

Return JSON only:
{"goal":"short goal","steps":[{"tool":"tool_name","args":{...},"description":"what this step does"}],"chat":false}

Rules:
- At most 4 steps. Only use the tools above with valid arguments.
- If the user asks a question or wants an explanation, return {"goal":"...","steps":[],"chat":true}.
- File paths are relative to the JARVIS workspace (never absolute).
- browser_navigate needs a full https URL.
- Prefer browser_* tools for websites; use desktop tools (app_open, desktop_*) only for GUI apps or when browser automation cannot do the task.
- Typing, clicking and closing windows need the user's approval, so only plan them when the task truly needs them.
- Prefer the simplest plan that accomplishes the instruction.`;

const CHAT_SYSTEM = `You are JARVIS, a concise, professional personal AI assistant.
Answer the user helpfully in 2-4 sentences unless they ask for detail.
You have no live internet access in this reply; if the answer needs fresh data, say what you would search for.
Never claim to have executed something you did not.`;

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function validatePlan(raw: Record<string, unknown> | null): Plan | null {
  if (!raw) return null;
  const goal = String(raw.goal || '').slice(0, 200);
  const wantsChat = raw.chat === true;
  const rawSteps = Array.isArray(raw.steps) ? raw.steps : [];

  const steps: PlanStep[] = [];
  for (const candidate of rawSteps.slice(0, 4)) {
    const step = candidate as { tool?: unknown; args?: unknown; description?: unknown };
    const tool = String(step?.tool || '');
    if (!(tool in agentToolArgs)) continue;
    const parsed = agentToolArgs[tool as AgentToolName].safeParse(step?.args ?? {});
    if (!parsed.success) continue;
    steps.push({
      tool: tool as AgentToolName,
      args: parsed.data as Record<string, unknown>,
      description: String(step?.description || tool).slice(0, 160),
    });
  }

  if (steps.length === 0 && !wantsChat) return null;
  return { goal, steps, needsChat: wantsChat };
}

/** Deterministic router used when the model is unavailable or returns junk. */
export function fallbackPlan(text: string): Plan {
  const input = String(text || '').trim();
  const goal = input.slice(0, 200);

  // Desktop app launching (before the website route so "open chrome" is an app).
  const APP_ALIASES =
    /(vs ?code|visual studio code|chrome|google chrome|terminal|cmd|command prompt|powershell|notepad|file explorer|explorer|calculator|word|excel|spotify|whatsapp|telegram|steam|vlc|edge|firefox|brave|opencode|slack|discord)/i;
  const appMatch = input.match(/\b(?:open|launch|start)\s+(?:the\s+|my\s+)?(.+)/i);
  if (appMatch && APP_ALIASES.test(appMatch[1]) && !/\bproject\b/i.test(input)) {
    const alias = appMatch[1].match(APP_ALIASES)?.[0] || appMatch[1];
    return {
      goal,
      steps: [{ tool: 'app_open', args: { name: alias }, description: `Open ${alias}` }],
      needsChat: false,
    };
  }

  // "Open my portfolio project" -> open the workspace project folder.
  const projectMatch = input.match(/\bopen\s+(?:my\s+)?([\w-]+)\s+project\b/i);
  if (projectMatch) {
    return {
      goal,
      steps: [{ tool: 'open_project', args: { name: projectMatch[1] }, description: `Open the ${projectMatch[1]} project` }],
      needsChat: false,
    };
  }

  // Window switching.
  const switchMatch = input.match(/\bswitch\s+to\s+(?:the\s+)?(.+?)(?:\s+window)?$/i);
  if (switchMatch) {
    return {
      goal,
      steps: [{ tool: 'window_switch', args: { title: switchMatch[1].trim() }, description: `Switch to ${switchMatch[1].trim()}` }],
      needsChat: false,
    };
  }

  if (/\b(list|show|what)\b.*\bwindows?\b/i.test(input)) {
    return { goal, steps: [{ tool: 'window_list', args: {}, description: 'List open windows' }], needsChat: false };
  }

  // Close an app / the current application.
  const closeMatch = input.match(/\bclose\s+(?:the\s+)?(current\s+)?(?:app(?:lication)?|window)?\s*(.*)$/i);
  if (closeMatch && /\bclose\b/i.test(input)) {
    const target = (closeMatch[2] || '').trim();
    const isCurrent = Boolean(closeMatch[1]) || /current|this/i.test(input) || !target;
    return {
      goal,
      steps: [
        {
          tool: 'app_close',
          args: isCurrent ? {} : { name: target },
          description: isCurrent ? 'Close the focused window' : `Close ${target}`,
        },
      ],
      needsChat: false,
    };
  }

  // Keyboard input.
  const typeMatch = input.match(/^type\s+["']?(.+?)["']?$/i);
  if (typeMatch) {
    return { goal, steps: [{ tool: 'desktop_type', args: { text: typeMatch[1] }, description: `Type "${typeMatch[1].slice(0, 40)}"` }], needsChat: false };
  }
  const keysMatch = input.match(/\bpress\s+([\w+]+)/i);
  if (keysMatch) {
    return {
      goal,
      steps: [{ tool: 'desktop_keys', args: { keys: keysMatch[1].split('+') }, description: `Press ${keysMatch[1]}` }],
      needsChat: false,
    };
  }
  if (/\bnew (browser )?tab\b/i.test(input)) {
    return { goal, steps: [{ tool: 'desktop_keys', args: { keys: ['ctrl', 't'] }, description: 'Open a new browser tab' }], needsChat: false };
  }

  // Start a dev server in the background.
  const serverMatch = input.match(/\bstart\s+(?:the\s+)?(?:dev(?:elopment)?\s+)?server\b/i);
  if (serverMatch) {
    const portMatch = input.match(/\bport\s+(\d{2,5})\b/i);
    const projectMatch = input.match(/\b(?:for|in|of)\s+([\w.-]+)\b/i);
    return {
      goal,
      steps: [
        {
          tool: 'dev_server_start',
          args: {
            command: `npm run dev${portMatch ? ` -- -p ${portMatch[1]}` : ''}`,
            ...(projectMatch ? { projectPath: projectMatch[1] } : {}),
          },
          description: `Start the development server${portMatch ? ` on port ${portMatch[1]}` : ''}`,
        },
      ],
      needsChat: false,
    };
  }

  // "search youtube for X" / "search youtube" -> the site's own search page.
  const SEARCH_SITES: Record<string, (q: string) => string> = {
    youtube: (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
    google: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
    github: (q) => `https://github.com/search?q=${encodeURIComponent(q)}&type=repositories`,
    amazon: (q) => `https://www.amazon.in/s?k=${encodeURIComponent(q)}`,
    linkedin: (q) => `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(q)}`,
    stackoverflow: (q) => `https://stackoverflow.com/search?q=${encodeURIComponent(q)}`,
  };
  const siteSearch =
    input.match(/\bsearch\s+(?:on\s+)?(youtube|google|github|amazon|linkedin|stackoverflow)\b(?:\s+for\s+(.+))?/i) ||
    input.match(/\bsearch\s+(?:for\s+)?(.+?)\s+(?:on|in)\s+(youtube|google|github|amazon|linkedin|stackoverflow)\b/i);
  if (siteSearch) {
    // "search X on google" puts the query first, the site second - normalize both orders.
    const firstIsSite = /^(youtube|google|github|amazon|linkedin|stackoverflow)$/i.test(siteSearch[1].trim());
    const site = (firstIsSite ? siteSearch[1] : siteSearch[2]).toLowerCase();
    const query = (firstIsSite ? siteSearch[2] : siteSearch[1])?.trim() || site;
    const url = SEARCH_SITES[site](query);
    return {
      goal,
      steps: [
        { tool: 'browser_navigate', args: { url }, description: `Search ${site} for "${query}"` },
        { tool: 'browser_screenshot', args: {}, description: 'Capture the result page' },
      ],
      needsChat: false,
    };
  }

  const siteMatch = input.match(/\b(?:open|go to|visit|launch)\s+(https?:\/\/\S+|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?|[a-z0-9-]+\b)/i);
  if (siteMatch) {
    const raw = siteMatch[1].toLowerCase();
    const url = /^https?:\/\//.test(raw) ? raw : `https://${raw.includes('.') ? raw : `${raw}.com`}`;
    return {
      goal,
      steps: [
        { tool: 'browser_navigate', args: { url }, description: `Open ${url}` },
        { tool: 'browser_screenshot', args: {}, description: 'Capture the page' },
      ],
      needsChat: false,
    };
  }

  const folderMatch = input.match(/(?:create|make|new)\s+(?:a\s+)?folder\s+(?:called\s+|named\s+)?["']?([^"']+?)["']?(?:\s*$|\s+(?:and|with)\b)/i);
  if (folderMatch) {
    const folder = folderMatch[1].trim();
    return {
      goal,
      steps: [{ tool: 'folder_create', args: { path: folder }, description: `Create folder "${folder}"` }],
      needsChat: false,
    };
  }

  // Project scaffolding with a stack inferred from the request.
  if (/\b(create|build|make|generate|scaffold)\b/i.test(input) && /\b(app|application|website|web page|site|api|project|portfolio)\b/i.test(input)) {
    const template = /\bnext(\.js|js)?\b/i.test(input)
      ? 'next-app'
      : /\breact\b/i.test(input)
        ? 'react-app'
        : /\bexpress\b/i.test(input)
          ? 'express-api'
          : /\bfastapi\b/i.test(input)
            ? 'fastapi'
            : /\bportfolio\b/i.test(input)
              ? 'portfolio'
              : null;
    if (template) {
      const nameMatch = input.match(/(?:called|named)\s+["']?([\w -]+)["']?/i);
      const name = nameMatch ? nameMatch[1].trim() : template === 'portfolio' ? 'portfolio-site' : `${template.replace(/-/g, '-')}`;
      return {
        goal,
        steps: [
          {
            tool: 'project_create',
            args: { name, template },
            description: `Scaffold a ${template} project "${name}"`,
          },
        ],
        needsChat: false,
      };
    }
  }

  // Inspect / analyse an existing project.
  if (/\b(inspect|analy[sz]e|review)\b.*\bproject\b/i.test(input)) {
    const projectMatch = input.match(/\bproject\s+["']?([\w.-]+)["']?/i);
    return {
      goal,
      steps: [
        {
          tool: 'project_inspect',
          args: projectMatch ? { path: projectMatch[1] } : {},
          description: projectMatch ? `Inspect project "${projectMatch[1]}"` : 'Inspect the workspace project',
        },
      ],
      needsChat: false,
    };
  }

  // Browser-test a running site.
  const testSite = input.match(/\btest\s+(?:the\s+)?(?:website|site|page|url|app)\s+(https?:\/\/\S+)/i);
  if (testSite) {
    return {
      goal,
      steps: [{ tool: 'browser_test', args: { url: testSite[1] }, description: `Browser-test ${testSite[1]}` }],
      needsChat: false,
    };
  }

  // External integrations (V8).
  if (/\b(check|show|read)\b.*\b(emails?|gmail|inbox)\b/i.test(input)) {
    return {
      goal,
      steps: [{ tool: 'gmail', args: { action: 'search', query: 'is:unread' }, description: 'Check unread email' }],
      needsChat: false,
    };
  }
  if (/\b(meetings?|calendar|schedule|availability)\b/i.test(input) && /\b(show|what|check|my|tomorrow|today|upcoming)\b/i.test(input)) {
    const tomorrow = /\btomorrow\b/i.test(input);
    const now = new Date();
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (tomorrow ? 1 : 0));
    const dayEnd = new Date(dayStart.getTime() + 86400000);
    return {
      goal,
      steps: [
        {
          tool: 'calendar',
          args: tomorrow ? { action: 'list', from: dayStart.toISOString(), to: dayEnd.toISOString() } : { action: 'list' },
          description: tomorrow ? 'Check tomorrow\u2019s schedule' : 'Check your calendar',
        },
      ],
      needsChat: false,
    };
  }
  if (/\bgithub\b/i.test(input) && /\b(activity|recent|latest|check|show)\b/i.test(input)) {
    const owner =
      input.match(/github\.com\/([\w-]+)/i)?.[1] || input.match(/\bgithub\b.*?\b(?:for|of)\s+([\w-]+)/i)?.[1];
    return {
      goal,
      steps: [{ tool: 'github', args: { action: 'activity', ...(owner ? { owner } : {}) }, description: 'Check GitHub activity' }],
      needsChat: false,
    };
  }

  const searchMatch = input.match(/\b(?:search(?:\s+for)?|find(?:\s+information\s+about)?|research|look\s+up)\s+(.+)/i);
  if (searchMatch) {
    return {
      goal,
      steps: [{ tool: 'web_search', args: { query: searchMatch[1].slice(0, 290) }, description: `Search the web for "${searchMatch[1].slice(0, 80)}"` }],
      needsChat: false,
    };
  }

  // Screen capture and reading (after web intents so "search X and show a screenshot" browses).
  if (/\bscreenshot\b/i.test(input)) {
    return { goal, steps: [{ tool: 'desktop_screenshot', args: {}, description: 'Capture the screen' }], needsChat: false };
  }
  if (/\b(read|ocr|what.s on)\b.*\b(screen|page)\b/i.test(input) || /\bocr\b/i.test(input)) {
    return { goal, steps: [{ tool: 'desktop_ocr', args: {}, description: 'Read the screen text' }], needsChat: false };
  }

  const readMatch = input.match(/\bread\s+(?:the\s+)?file\s+["']?([^"']+)["']?/i);
  if (readMatch) {
    return {
      goal,
      steps: [{ tool: 'file_read', args: { path: readMatch[1].trim() }, description: `Read ${readMatch[1].trim()}` }],
      needsChat: false,
    };
  }

  // Persistent task engine commands (V10).
  const taskCreate = input.match(/\b(?:create|run|make)\s+(?:a\s+)?task\s+(?:to\s+|for\s+)?(.+)/i);
  if (taskCreate) {
    return {
      goal,
      steps: [
        {
          tool: 'task_engine',
          args: { action: 'create', goal: taskCreate[1].trim() },
          description: `Create and run task: ${taskCreate[1].trim().slice(0, 80)}`,
        },
      ],
      needsChat: false,
    };
  }
  if (/\b(agent\s+tasks?|running tasks?|task engine|planned tasks?)\b/i.test(input)) {
    return { goal, steps: [{ tool: 'task_engine', args: { action: 'list' }, description: 'List agent tasks' }], needsChat: false };
  }
  const taskControl = input.match(/\b(pause|resume|cancel)\s+(?:my\s+|the\s+)?task\b/i);
  if (taskControl) {
    const action = taskControl[1].toLowerCase() === 'cancel' ? 'cancel' : taskControl[1].toLowerCase() === 'pause' ? 'pause' : 'resume';
    return {
      goal,
      steps: [{ tool: 'task_engine', args: { action }, description: `${taskControl[1]} the latest task` }],
      needsChat: false,
    };
  }

  // Proactive assistant commands (V7).
  const remindMatch = input.match(/\bremind me (?:to|about)\s+(.+)/i);
  if (remindMatch) {
    const rest = remindMatch[1].trim();
    const timeMatch = rest.match(
      /\b(tomorrow.*|today.*|tonight.*|in\s+\d+\s+(?:minutes?|mins?|hours?|hrs?|days?|weeks?).*|every\s+(?:day|week|weekday|monday|tuesday|wednesday|thursday|friday|saturday|sunday).*|at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?.*|next\s+week.*)$/i
    );
    const message = (timeMatch ? rest.slice(0, timeMatch.index) : rest).trim().replace(/[.,;]$/, '');
    const when = (timeMatch ? timeMatch[1] : 'tomorrow').trim();
    return {
      goal,
      steps: [
        {
          tool: 'reminder_create',
          args: { message: message || rest, when },
          description: `Remind you: ${message || rest} (${when})`,
        },
      ],
      needsChat: false,
    };
  }

  if (/\b(briefing|what should i focus on|what to do today)\b/i.test(input)) {
    return { goal, steps: [{ tool: 'briefing_get', args: {}, description: 'Prepare your briefing' }], needsChat: false };
  }

  const completeMatch = input.match(/\bmark\s+(?:my\s+)?(.+?)\s+(?:task\s+)?as\s+(?:completed|complete|done)\b/i);
  if (completeMatch) {
    return {
      goal,
      steps: [
        {
          tool: 'task_management',
          args: { action: 'complete', args: { title: completeMatch[1].trim() } },
          description: `Complete task "${completeMatch[1].trim()}"`,
        },
      ],
      needsChat: false,
    };
  }

  if (/\b(pending\s+tasks?|tasks?\s+pending|what tasks|my tasks)\b/i.test(input)) {
    return {
      goal,
      steps: [{ tool: 'task_management', args: { action: 'list', args: { status: 'pending' } }, description: 'List pending tasks' }],
      needsChat: false,
    };
  }

  const stopMonitor = input.match(/\bstop\s+(?:monitoring|watching)\s+(.+)/i);
  if (stopMonitor) {
    return {
      goal,
      steps: [
        {
          tool: 'monitor_management',
          args: { action: 'toggle', args: { name: stopMonitor[1].trim(), enabled: false } },
          description: `Stop monitoring ${stopMonitor[1].trim()}`,
        },
      ],
      needsChat: false,
    };
  }

  const monitorMatch = input.match(/\b(?:keep\s+checking|monitor|watch)\b\s*(?:for\s+)?(.+)/i);
  if (monitorMatch) {
    const schedule = /\bweek(ly)?\b/i.test(input) ? 'weekly@mon@9' : 'daily@9';
    const query = monitorMatch[1]
      .replace(/\b(every|daily|each)\b.*$/i, '')
      .replace(/\b(and|then)\b.*$/i, '')
      .trim()
      .slice(0, 120);
    if (query) {
      return {
        goal,
        steps: [
          {
            tool: 'monitor_management',
            args: { action: 'create', args: { type: 'research', name: query.slice(0, 80), query, schedule } },
            description: `Monitor: ${query}`,
          },
        ],
        needsChat: false,
      };
    }
  }

  // Memory commands (before the "remember X" save route, which they would otherwise match).
  if (/\b(what.?s|do you know) my name\b/i.test(input)) {
    return { goal, steps: [{ tool: 'memory_search', args: { query: 'user-name' }, description: 'Look up your name' }], needsChat: false };
  }
  if (/\bwhat do you remember\b|\bmy memories\b/i.test(input)) {
    return { goal, steps: [{ tool: 'memory_search', args: {}, description: 'List what I remember' }], needsChat: false };
  }
  if (/\bwhat projects? am i working on\b|\bmy projects\b/i.test(input)) {
    return { goal, steps: [{ tool: 'project_memory_search', args: {}, description: 'List project memories' }], needsChat: false };
  }
  const forgetMatch = input.match(/\bforget\b\s*(?:the\s+)?(.+)/i);
  if (forgetMatch) {
    const target = forgetMatch[1].trim();
    return { goal, steps: [{ tool: 'memory_forget', args: { query: target }, description: `Forget memories about "${target}"` }], needsChat: false };
  }
  const updatePref = input.match(/\bupdate my ([\w ]{2,40}) (?:to|as) (.+)/i);
  if (updatePref) {
    const key = updatePref[1].trim().toLowerCase().replace(/\s+/g, '-');
    return {
      goal,
      steps: [{ tool: 'memory_save', args: { key, value: `${updatePref[1].trim()}: ${updatePref[2].trim()}`, category: 'preference' }, description: `Update ${key}` }],
      needsChat: false,
    };
  }
  const decidedMatch = input.match(/\bwhat did we decide about (.+)/i);
  if (decidedMatch) {
    return { goal, steps: [{ tool: 'memory_search', args: { query: decidedMatch[1].trim() }, description: `Recall the decision about ${decidedMatch[1].trim()}` }], needsChat: false };
  }
  if (/\bcontinue where we left off\b|\bwhat was i working on\b/i.test(input)) {
    return { goal, steps: [{ tool: 'project_memory_search', args: {}, description: 'Recall recent project work' }], needsChat: false };
  }

  const rememberMatch = input.match(/\bremember\s+(?:that\s+)?(.+)/i);
  if (rememberMatch) {
    const fact = rememberMatch[1].trim();
    return {
      goal,
      steps: [
        {
          tool: 'memory_save',
          args: { key: fact.slice(0, 60), value: fact.slice(0, 2000), category: 'context' },
          description: `Remember: ${fact.slice(0, 80)}`,
        },
      ],
      needsChat: false,
    };
  }

  // Install dependencies (runs in the project folder when one is named).
  if (/\b(npm install|install)\b.*\b(dependenc|packages?|modules?|deps|dependencies)\b/i.test(input) || /\bnpm install\b/i.test(input)) {
    const project = input.match(/\b(?:for|in)\s+([\w.-]+)\b/i)?.[1];
    return {
      goal,
      steps: [
        {
          tool: 'terminal_execute',
          args: { command: 'npm install', ...(project ? { projectPath: project } : {}) },
          description: `Install dependencies${project ? ` in ${project}` : ''}`,
        },
      ],
      needsChat: false,
    };
  }

  // Run build / tests / lint through the self-debug loop.
  const checkMatch = input.match(/\b(run|check|verify)\b.*\b(build|tests?|lint)\b/i);
  if (checkMatch) {
    const kind = /test/i.test(checkMatch[2]) ? 'test' : /lint/i.test(checkMatch[2]) ? 'lint' : 'build';
    const project = input.match(/\b(?:for|in)\s+([\w.-]+)\b/i)?.[1];
    return {
      goal,
      steps: [
        {
          tool: 'self_debug',
          args: { command: `npm run ${kind}`, ...(project ? { projectPath: project } : {}) },
          description: `Run npm run ${kind}${project ? ` in ${project}` : ''}`,
        },
      ],
      needsChat: false,
    };
  }

  const runMatch = input.match(/\b(?:run|execute)(?:\s+this)?(?:\s+command)?\s*[:>-]?\s+(.+)/i);
  if (runMatch) {
    const command = runMatch[1].trim();
    if (/^\s*(console\.log|print\()/.test(command) || /\bfunction\b|\bdef\b/.test(command)) {
      const language = /\bdef\b|print\(/.test(command) ? 'python' : 'javascript';
      return {
        goal,
        steps: [{ tool: 'code_execute', args: { language, code: command }, description: 'Execute the code snippet' }],
        needsChat: false,
      };
    }
    return {
      goal,
      steps: [{ tool: 'terminal_execute', args: { command }, description: `Run: ${command.slice(0, 80)}` }],
      needsChat: false,
    };
  }

  if (/\b(extract|read)\b.*\b(page|website|site)\b/i.test(input)) {
    return { goal, steps: [{ tool: 'browser_extract', args: {}, description: 'Read the open page' }], needsChat: false };
  }

  if (/\b(list|show)\b.*\bfiles?\b/i.test(input)) {
    return { goal, steps: [{ tool: 'file_list', args: {}, description: 'List workspace files' }], needsChat: false };
  }

  // "where is my folder / file / workspace?" -> list the workspace (shows absolute paths)
  if (/\b(where|location|path)\b/i.test(input) && /\b(folder|file|workspace|project|notes?)\b/i.test(input)) {
    const folder = input.match(/\b(?:folder|directory)\s+(?:called\s+|named\s+)?["']?([\w .-]+?)["']?(?:\s*$|\s+(?:is|was)\b)/i)?.[1]?.trim();
    return {
      goal,
      steps: [
        {
          tool: 'file_list',
          args: folder ? { path: folder } : {},
          description: folder ? `Show where "${folder}" is` : 'Show where the workspace files are',
        },
      ],
      needsChat: false,
    };
  }

  return { goal, steps: [], needsChat: true };
}

export async function createPlan(text: string, history: ChatMessage[], aiUp: boolean): Promise<Plan> {
  if (aiUp) {
    const memories = await memoryContext(text);
    const base = `${PLANNER_SYSTEM}\nThe workspace root on disk is: ${workspaceRoot()}`;
    const system = memories ? `${base}\n\nLong-term memory about the user:\n${memories}` : base;
    const raw = await chatJson(system, [...history.slice(-6), { role: 'user', content: text }]);
    const plan = validatePlan(raw);
    if (plan) return plan;
  }
  return fallbackPlan(text);
}

/** Plain conversational answer (no tools needed). */
export async function chatAnswer(text: string, history: ChatMessage[], aiUp: boolean): Promise<string | null> {
  if (!aiUp) return null;
  const raw = await chatJson(`${CHAT_SYSTEM}\n\nReturn JSON: {"answer":"your reply"}`, [
    ...history.slice(-6),
    { role: 'user', content: text },
  ]);
  const answer = raw ? firstString(raw.answer, raw.reply, raw.response) : '';
  return answer || null;
}
