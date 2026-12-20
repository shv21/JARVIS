import { googleProvider } from './providers/google';
import { githubProvider } from './providers/github';
import { telegramProvider } from './providers/telegram';
import { notionProvider } from './providers/notion';

/** Maps agent integration tools to provider adapters. */

export type IntegrationToolResult = { ok: boolean; output: string; data?: unknown };

function formatOutput(data: unknown): string {
  if (data === null || data === undefined) return 'Done.';
  if (typeof data === 'string') return data;
  if (Array.isArray(data)) {
    if (data.length === 0) return 'No results.';
    return data
      .map((item) => (typeof item === 'string' ? `- ${item}` : `- ${JSON.stringify(item).slice(0, 400)}`))
      .join('\n');
  }
  return JSON.stringify(data, null, 2).slice(0, 5000);
}

async function runGithub(action: string, args: Record<string, unknown>) {
  switch (action) {
    case 'repos':
      return githubProvider.repos({ owner: args.owner ? String(args.owner) : undefined });
    case 'repo':
      return githubProvider.repoInfo({ repo: String(args.repo || '') });
    case 'issues':
      return githubProvider.issues({ repo: String(args.repo || ''), state: args.state ? String(args.state) : undefined });
    case 'pulls':
      return githubProvider.pulls({ repo: String(args.repo || ''), state: args.state ? String(args.state) : undefined });
    case 'commits':
      return githubProvider.commits({ repo: String(args.repo || '') });
    case 'create_issue':
      return githubProvider.createIssue({ repo: String(args.repo || ''), title: String(args.title || ''), body: args.body ? String(args.body) : undefined });
    case 'activity':
      return githubProvider.activity({ owner: args.owner ? String(args.owner) : undefined });
    default:
      throw new Error(`Unknown GitHub action "${action}". Use repos, repo, issues, pulls, commits, create_issue or activity.`);
  }
}

async function runTelegram(action: string, args: Record<string, unknown>) {
  switch (action) {
    case 'send':
      return telegramProvider.send({ chatId: String(args.chatId || ''), text: String(args.text || '') });
    case 'updates':
      return telegramProvider.updates({ limit: Number(args.limit) || 10 });
    case 'me':
      return telegramProvider.me();
    case 'set_webhook':
      return telegramProvider.setWebhook({ url: String(args.url || '') });
    default:
      throw new Error(`Unknown Telegram action "${action}". Use send, updates, me or set_webhook.`);
  }
}

async function runNotion(action: string, args: Record<string, unknown>) {
  switch (action) {
    case 'search':
      return notionProvider.search({ query: String(args.query || '') });
    case 'read':
      return notionProvider.read({ pageId: String(args.pageId || '') });
    case 'create_page':
      return notionProvider.createPage({
        title: String(args.title || 'JARVIS note'),
        content: String(args.content || ''),
        parentPageId: args.parentPageId ? String(args.parentPageId) : undefined,
      });
    default:
      throw new Error(`Unknown Notion action "${action}". Use search, read or create_page.`);
  }
}

export async function runIntegrationTool(tool: string, args: Record<string, unknown>): Promise<IntegrationToolResult> {
  const action = String(args.action || '');
  try {
    let data: unknown;
    switch (tool) {
      case 'gmail':
        data = await googleProvider.gmail(action, args);
        break;
      case 'calendar':
        data = await googleProvider.calendar(action, args);
        break;
      case 'drive':
        data = await googleProvider.drive(action, args);
        break;
      case 'github':
        data = await runGithub(action, args);
        break;
      case 'telegram':
        data = await runTelegram(action, args);
        break;
      case 'notion':
        data = await runNotion(action, args);
        break;
      default:
        throw new Error(`Unknown integration tool "${tool}".`);
    }
    return { ok: true, output: formatOutput(data), data };
  } catch (err) {
    return { ok: false, output: err instanceof Error ? err.message : 'Integration call failed.' };
  }
}
