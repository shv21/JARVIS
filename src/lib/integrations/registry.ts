/** Central integration registry - the single source of truth for providers. */

export type IntegrationId = 'google' | 'github' | 'telegram' | 'notion';

export type IntegrationDefinition = {
  id: IntegrationId;
  name: string;
  description: string;
  authType: 'oauth' | 'token' | 'bot';
  /** Environment variables or dashboard tokens accepted for this provider. */
  credentialHint: string;
  scopes: string[];
  setupUrl: string;
  /** Tools this integration exposes to the agent. */
  tools: string[];
  /** Whether the provider needs OAuth client credentials configured. */
  requiresOAuthClient?: boolean;
};

export const INTEGRATIONS: IntegrationDefinition[] = [
  {
    id: 'google',
    name: 'Google (Gmail · Calendar · Drive)',
    description: 'Read/search emails, draft and send with approval, manage calendar events, search Drive files.',
    authType: 'oauth',
    credentialHint: 'Sign in with Google (OAuth)',
    scopes: [
      'gmail.readonly',
      'gmail.compose',
      'gmail.send',
      'calendar',
      'drive.file',
      'drive.readonly',
    ],
    setupUrl: 'https://console.cloud.google.com/apis/credentials',
    tools: ['gmail', 'calendar', 'drive'],
    requiresOAuthClient: true,
  },
  {
    id: 'github',
    name: 'GitHub',
    description: 'Repositories, issues, pull requests, commits and activity summaries.',
    authType: 'token',
    credentialHint: 'Personal access token (repo:read) or GITHUB_TOKEN',
    scopes: ['repo:read', 'issues:write (only for creating issues)'],
    setupUrl: 'https://github.com/settings/tokens',
    tools: ['github'],
  },
  {
    id: 'telegram',
    name: 'Telegram Bot',
    description: 'Deliver notifications and receive approved commands through your own bot.',
    authType: 'bot',
    credentialHint: 'Bot token from @BotFather',
    scopes: ['bot'],
    setupUrl: 'https://t.me/BotFather',
    tools: ['telegram'],
  },
  {
    id: 'notion',
    name: 'Notion',
    description: 'Search pages, read content, create notes and pages.',
    authType: 'token',
    credentialHint: 'Internal integration token (ntn_...)',
    scopes: ['read_content', 'insert_content'],
    setupUrl: 'https://www.notion.so/my-integrations',
    tools: ['notion'],
  },
];

export function getIntegration(id: string): IntegrationDefinition | undefined {
  return INTEGRATIONS.find((i) => i.id === id);
}
