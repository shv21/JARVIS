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

  const siteMatch = input.match(/\b(?:open|go to|visit|launch)\s+(https?:\/\/\S+|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?|[a-z0-9-]+\b)/i);
  if (siteMatch) {
    const raw = siteMatch[1].toLowerCase();
    const url = /^https?:\/\//.test(raw) ? raw : `https://${raw.includes('.') ? raw : `${raw}.com`}`;
    return {
      goal,
      steps: [{ tool: 'browser_navigate', args: { url }, description: `Open ${url}` }],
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

  if (/\b(create|build|make|generate)\b/i.test(input) && /\b(portfolio|website|web page|site)\b/i.test(input)) {
    const nameMatch = input.match(/(?:called|named)\s+["']?([\w -]+)["']?/i);
    return {
      goal,
      steps: [
        {
          tool: 'project_create',
          args: { name: nameMatch ? nameMatch[1].trim() : 'portfolio-site', template: 'portfolio' },
          description: 'Scaffold a portfolio website',
        },
      ],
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

  const readMatch = input.match(/\bread\s+(?:the\s+)?file\s+["']?([^"']+)["']?/i);
  if (readMatch) {
    return {
      goal,
      steps: [{ tool: 'file_read', args: { path: readMatch[1].trim() }, description: `Read ${readMatch[1].trim()}` }],
      needsChat: false,
    };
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
    const memories = await memoryContext();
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
