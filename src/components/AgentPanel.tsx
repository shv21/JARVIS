'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bot, Brain, Briefcase, Code2, FileSearch, MonitorSmartphone, PenLine } from 'lucide-react';

type AgentRow = {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  recentRuns: Array<{ id: string; status: string; resultSummary: string | null; error: string | null; createdAt: string }>;
};

const ICONS: Record<string, typeof Bot> = {
  research: FileSearch,
  coding: Code2,
  computer: MonitorSmartphone,
  job: Briefcase,
  writing: PenLine,
  memory: Brain,
};

export function AgentPanel() {
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/agents', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || 'Could not load agents.');
      setAgents(Array.isArray(data?.agents) ? data.agents : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load agents.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (agent: string, enabled: boolean) => {
    setAgents((prev) => prev.map((a) => (a.id === agent ? { ...a, enabled } : a)));
    await fetch('/api/agents', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent, enabled }),
    }).catch(() => {});
    await load();
  };

  return (
    <section aria-label="Specialist agents" className="rounded-2xl border border-white/10 bg-ink-850/80 shadow-panel backdrop-blur-sm">
      <div className="flex items-center justify-between border-b border-white/5 px-4 py-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-neon-400" aria-hidden="true" />
          <h2 className="font-display text-sm font-semibold text-white">Agents</h2>
        </div>
        <span className="text-[10px] text-slate-500 tabular-nums">
          {agents.filter((a) => a.enabled).length}/{agents.length} enabled
        </span>
      </div>

      {error && <p role="alert" className="px-4 py-2 text-[11px] text-amber-300">{error}</p>}

      <ul className="divide-y divide-white/5">
        {agents.map((agent) => {
          const Icon = ICONS[agent.id] || Bot;
          const last = agent.recentRuns?.[0];
          return (
            <li key={agent.id} className="flex items-start gap-3 px-4 py-2.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/5 text-neon-400">
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12px] font-semibold text-slate-200">{agent.name}</p>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={agent.enabled}
                    aria-label={`${agent.enabled ? 'Disable' : 'Enable'} ${agent.name}`}
                    onClick={() => toggle(agent.id, !agent.enabled)}
                    className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${
                      agent.enabled ? 'bg-neon-500/80' : 'bg-white/10'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${
                        agent.enabled ? 'left-3.5' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>
                <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500" title={agent.description}>
                  {agent.description}
                </p>
                <p className="mt-0.5 truncate text-[10px] text-slate-600" title={last?.resultSummary || last?.error || ''}>
                  {last
                    ? `Last run: ${last.status} · ${new Date(last.createdAt).toLocaleTimeString()}${last.resultSummary ? ` · ${last.resultSummary}` : ''}`
                    : 'No runs yet'}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
