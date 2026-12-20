import { getCredentials, touchLastSync } from '../store';

/** Notion API adapter (internal integration token). */

const API = 'https://api.notion.com/v1';
const VERSION = '2022-06-28';

async function notionToken(): Promise<string> {
  try {
    const creds = await getCredentials('notion');
    if (creds?.accessToken) return creds.accessToken;
  } catch {
    /* fall through */
  }
  if (process.env.NOTION_TOKEN) return process.env.NOTION_TOKEN;
  throw new Error('Notion is not connected. Add your internal integration token in Integrations.');
}

async function notionFetch(path: string, init: RequestInit = {}): Promise<unknown> {
  const token = await notionToken();
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': VERSION,
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Notion API error (HTTP ${res.status}): ${text.slice(0, 250)}`);
  }
  await touchLastSync('notion');
  return res.json();
}

function plainText(rich: Array<{ plain_text?: string }> | undefined): string {
  return (rich || []).map((r) => r.plain_text || '').join('');
}

type NotionPage = { id: string; url?: string; properties?: Record<string, { title?: Array<{ plain_text?: string }> }> };

export const notionProvider = {
  async search({ query, limit = 8 }: { query: string; limit?: number }) {
    const data = (await notionFetch('/search', { method: 'POST', body: JSON.stringify({ query, page_size: limit }) })) as {
      results?: NotionPage[];
    };
    return (data.results || []).map((r) => ({
      id: r.id,
      title: Object.values(r.properties || {}).map((p) => plainText(p.title)).filter(Boolean).join(' ') || '(untitled)',
      url: r.url || '',
    }));
  },

  async read({ pageId }: { pageId: string }) {
    const data = (await notionFetch(`/blocks/${encodeURIComponent(pageId)}/children?page_size=50`)) as {
      results?: Array<{ type: string; paragraph?: { rich_text: Array<{ plain_text?: string }> }; heading_1?: { rich_text: Array<{ plain_text?: string }> }; heading_2?: { rich_text: Array<{ plain_text?: string }> }; bulleted_list_item?: { rich_text: Array<{ plain_text?: string }> }; to_do?: { rich_text: Array<{ plain_text?: string }> } }>;
    };
    const lines = (data.results || []).map((block) => {
      const rich =
        block.paragraph?.rich_text ||
        block.heading_1?.rich_text ||
        block.heading_2?.rich_text ||
        block.bulleted_list_item?.rich_text ||
        block.to_do?.rich_text ||
        [];
      return plainText(rich);
    });
    return { pageId, content: lines.filter(Boolean).join('\n').slice(0, 6000) };
  },

  async createPage({ title, content, parentPageId }: { title: string; content: string; parentPageId?: string }) {
    const parent = parentPageId || process.env.NOTION_PARENT_PAGE_ID;
    if (!parent) {
      throw new Error('I need a Notion parent page. Share a page with the integration and set NOTION_PARENT_PAGE_ID or pass parentPageId.');
    }
    const data = (await notionFetch('/pages', {
      method: 'POST',
      body: JSON.stringify({
        parent: { page_id: parent },
        properties: { title: [{ text: { content: title.slice(0, 200) } }] },
        children: [
          {
            object: 'block',
            type: 'paragraph',
            paragraph: { rich_text: [{ type: 'text', text: { content: content.slice(0, 2000) } }] },
          },
        ],
      }),
    })) as NotionPage;
    return { created: true, id: data.id, url: data.url || '' };
  },
};
