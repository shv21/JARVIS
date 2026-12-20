import type { AgentId } from './types';

/** Static definitions of JARVIS' specialist agents. */

export type AgentDefinition = {
  id: AgentId;
  name: string;
  description: string;
  /** Agent tool names this agent may use (subset of the central registry). */
  tools: string[];
  /** Phrases that make this agent relevant to a request. */
  triggers: RegExp[];
  enabledByDefault: boolean;
};

export const AGENT_DEFINITIONS: AgentDefinition[] = [
  {
    id: 'research',
    name: 'Research Agent',
    description: 'Internet research, comparing options, summarizing articles, collecting sources and fact-checking.',
    tools: ['web_search', 'browser_navigate', 'browser_extract', 'browser_screenshot'],
    triggers: [
      /\bresearch\b/i,
      /\b(find|gather|collect)\b.*\b(information|news|companies|tools|sources)\b/i,
      /\bcompare\b/i,
      /\bsummari[sz]e\b/i,
      /\bfact[- ]?check\b/i,
      /\bwhat is the latest\b/i,
    ],
    enabledByDefault: true,
  },
  {
    id: 'coding',
    name: 'Coding Agent',
    description: 'Explains programming concepts, analyzes code, debugs errors, generates snippets and reviews implementations.',
    tools: ['file_read', 'file_list', 'code_search', 'project_inspect'],
    triggers: [
      /\bcode\b/i,
      /\bdebug\b/i,
      /\berror\b/i,
      /\bfunction\b/i,
      /\brefactor\b/i,
      /\bexplain\b.*\b(implementation|algorithm|code)\b/i,
      /\bsnippet\b/i,
    ],
    enabledByDefault: true,
  },
  {
    id: 'computer',
    name: 'Computer Agent',
    description: 'Opens applications, interacts with the desktop, navigates browsers and manages workspace files.',
    tools: [
      'app_open',
      'app_close',
      'window_list',
      'window_switch',
      'browser_navigate',
      'browser_extract',
      'browser_click',
      'browser_screenshot',
      'file_list',
      'file_read',
      'folder_create',
    ],
    triggers: [
      /\b(open|launch|start)\s+(the\s+)?(app|application|chrome|vscode|vs code|notepad|terminal|calculator)\b/i,
      /\bscreenshot\b/i,
      /\bclick\b/i,
      /\bswitch\b.*\bwindow\b/i,
      /\bdesktop\b/i,
    ],
    enabledByDefault: true,
  },
  {
    id: 'job',
    name: 'Job Agent',
    description: 'Finds and compares opportunities, manages applications, tracks follow-ups and prepares application materials.',
    tools: ['job_management', 'memory_search'],
    triggers: [
      /\bjobs?\b/i,
      /\bopportunit/i,
      /\bapplication(s)?\b/i,
      /\bfollow[- ]?up/i,
      /\binterview/i,
      /\bresume\b/i,
      /\bhiring\b/i,
    ],
    enabledByDefault: true,
  },
  {
    id: 'writing',
    name: 'Writing Agent',
    description: 'Writes emails and messages, drafts documents, rewrites content and adapts tone or language.',
    tools: [],
    triggers: [
      /\bemail\b/i,
      /\bdraft\b/i,
      /\bwrite\b/i,
      /\brewrite\b/i,
      /\bmessage\b/i,
      /\bcover letter\b/i,
      /\bimprove\b.*\btext\b/i,
      /\breply\b/i,
    ],
    enabledByDefault: true,
  },
  {
    id: 'memory',
    name: 'Memory Agent',
    description: 'Retrieves relevant memories, saves eligible facts, maintains project context and user preferences.',
    tools: ['memory_search', 'memory_save', 'project_memory_search', 'project_memory_save'],
    triggers: [
      /\bremember\b/i,
      /\bwhat do you (know|remember)\b/i,
      /\bpreference/i,
      /\bmy profile\b/i,
      /\bproject\b/i,
    ],
    enabledByDefault: true,
  },
];

export function getAgentDefinition(id: AgentId): AgentDefinition | undefined {
  return AGENT_DEFINITIONS.find((a) => a.id === id);
}
