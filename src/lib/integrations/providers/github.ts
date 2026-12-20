import { getCredentials, touchLastSync } from '../store';

/** GitHub REST API adapter (works read-only without a token, more with one). */

const API = 'https://api.github.com';

async function githubToken(): Promise<string | null> {
  try {
    const creds = await getCredentials('github');
    if (creds?.accessToken) return creds.accessToken;
  } catch {
    /* fall through to env */
  }
  return process.env.GITHUB_TOKEN || null;
}

async function githubFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await githubToken();
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'JARVIS-Assistant',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers as Record<string, string> | undefined),
    },
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 403 || res.status === 429) {
    throw new Error('GitHub rate limit reached. Connect a GitHub token in Integrations for a higher limit.');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitHub API error (HTTP ${res.status}): ${text.slice(0, 200)}`);
  }
  await touchLastSync('github');
  return res;
}

type Repo = { full_name: string; description: string | null; stargazers_count: number; forks_count: number; language: string | null; updated_at: string; open_issues_count: number; private: boolean };

export const githubProvider = {
  async repos({ owner, limit = 10 }: { owner?: string; limit?: number }) {
    if (!owner) {
      const token = await githubToken();
      if (!token) throw new Error('Connect a GitHub token in Integrations (or say "github activity for <username>") to list repositories.');
    }
    const path = owner ? `/users/${encodeURIComponent(owner)}/repos?per_page=${limit}&sort=updated` : `/user/repos?per_page=${limit}&sort=updated`;
    const res = await githubFetch(path);
    const list = (await res.json()) as Repo[];
    return list.map((r) => ({
      name: r.full_name,
      description: r.description,
      stars: r.stargazers_count,
      forks: r.forks_count,
      language: r.language,
      openIssues: r.open_issues_count,
      private: r.private,
      updatedAt: r.updated_at,
    }));
  },

  async repoInfo({ repo }: { repo: string }) {
    const res = await githubFetch(`/repos/${repo}`);
    const r = (await res.json()) as Repo;
    const commitsRes = await githubFetch(`/repos/${repo}/commits?per_page=5`);
    const commits = (await commitsRes.json()) as Array<{ sha: string; commit: { message: string; author: { date: string } } }>;
    return {
      repo: r.full_name,
      description: r.description,
      stars: r.stargazers_count,
      language: r.language,
      openIssues: r.open_issues_count,
      recentCommits: commits.map((c) => ({ sha: c.sha.slice(0, 7), message: c.commit.message.split('\n')[0].slice(0, 100), date: c.commit.author.date })),
    };
  },

  async issues({ repo, state = 'open', limit = 10 }: { repo: string; state?: string; limit?: number }) {
    const res = await githubFetch(`/repos/${repo}/issues?state=${encodeURIComponent(state)}&per_page=${limit}`);
    const list = (await res.json()) as Array<{ number: number; title: string; state: string; user?: { login: string }; pull_request?: unknown }>;
    return list
      .filter((i) => !i.pull_request)
      .map((i) => ({ number: i.number, title: i.title, state: i.state, author: i.user?.login }));
  },

  async pulls({ repo, state = 'open', limit = 10 }: { repo: string; state?: string; limit?: number }) {
    const res = await githubFetch(`/repos/${repo}/pulls?state=${encodeURIComponent(state)}&per_page=${limit}`);
    const list = (await res.json()) as Array<{ number: number; title: string; state: string; user?: { login: string }; draft?: boolean }>;
    return list.map((p) => ({ number: p.number, title: p.title, state: p.state, author: p.user?.login, draft: Boolean(p.draft) }));
  },

  async commits({ repo, limit = 10 }: { repo: string; limit?: number }) {
    const res = await githubFetch(`/repos/${repo}/commits?per_page=${limit}`);
    const list = (await res.json()) as Array<{ sha: string; commit: { message: string; author: { name: string; date: string } } }>;
    return list.map((c) => ({ sha: c.sha.slice(0, 7), message: c.commit.message.split('\n')[0].slice(0, 120), author: c.commit.author.name, date: c.commit.author.date }));
  },

  async createIssue({ repo, title, body }: { repo: string; title: string; body?: string }) {
    const res = await githubFetch(`/repos/${repo}/issues`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, body: body || '' }),
    });
    const issue = (await res.json()) as { number: number; html_url: string; title: string };
    return { created: true, number: issue.number, title: issue.title, url: issue.html_url };
  },

  async activity({ owner, limit = 5 }: { owner?: string; limit?: number }) {
    const repos = await this.repos({ owner, limit });
    const lines: string[] = [];
    for (const repo of repos.slice(0, limit)) {
      try {
        const commits = await this.commits({ repo: repo.name, limit: 3 });
        lines.push(`${repo.name} (${repo.language || 'n/a'}, ★${repo.stars}): ${commits.map((c) => c.message).join('; ') || 'no recent commits'}`);
      } catch {
        lines.push(`${repo.name}: could not read commits`);
      }
    }
    return lines;
  },
};
