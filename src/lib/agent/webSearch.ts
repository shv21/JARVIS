export type SearchResult = { title: string; url: string; snippet: string };

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };

function decodeHtml(value: string): string {
  return String(value || '')
    .replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity) => {
      if (entity[0] === '#') {
        const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return ENTITIES[entity] ?? match;
    });
}

function stripTags(value: string): string {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Bing wraps result links in https://www.bing.com/ck/a?...&u=a1<base64url>. */
function decodeBingRedirect(url: string): string {
  try {
    const parsed = new URL(url);
    if (!/(^|\.)bing\.com$/i.test(parsed.hostname)) return url;
    const raw = parsed.searchParams.get('u');
    if (!raw) return url;
    const b64 = raw.startsWith('a1') ? raw.slice(2) : raw;
    const padded = b64.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64.length / 4) * 4, '=');
    const decoded = Buffer.from(padded, 'base64').toString('utf8');
    return /^https?:\/\//.test(decoded) ? decoded : url;
  } catch {
    return url;
  }
}

/**
 * Web search via Bing's public results page (no API key required).
 * Returns an empty list with an error note when the engine blocks us.
 */
export async function webSearch(query: string, limit = 5): Promise<{ results: SearchResult[]; engine: string; error?: string }> {
  try {
    const res = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(query)}&count=${limit}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();

    const results: SearchResult[] = [];
    const blocks = html.split(/<li class="b_algo"/i).slice(1);
    for (const block of blocks) {
      const linkMatch = block.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      const url = decodeBingRedirect(decodeHtml(linkMatch[1]));
      const title = stripTags(decodeHtml(linkMatch[2]));
      const snippetMatch = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
      const snippet = snippetMatch ? stripTags(decodeHtml(snippetMatch[1])).slice(0, 240) : '';
      if (url && title) results.push({ title, url, snippet });
      if (results.length >= limit) break;
    }

    if (results.length === 0) {
      return { results: [], engine: 'bing', error: 'The search engine returned no parsable results (it may be blocking requests).' };
    }
    return { results, engine: 'bing' };
  } catch (err) {
    return {
      results: [],
      engine: 'bing',
      error: `Web search failed: ${err instanceof Error ? err.message : 'unknown error'}`,
    };
  }
}
