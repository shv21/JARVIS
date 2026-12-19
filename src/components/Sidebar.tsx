'use client';

import { Bot, Briefcase, LayoutDashboard, Mic, Radar } from 'lucide-react';

type Props = {
  aiStatus: { available: boolean; model: string } | null;
  onNavigate: (section: 'dashboard' | 'assistant' | 'jobs') => void;
  activeSection: string;
};

const NAV = [
  { id: 'dashboard' as const, label: 'Dashboard', icon: LayoutDashboard },
  { id: 'assistant' as const, label: 'Assistant', icon: Mic },
  { id: 'jobs' as const, label: 'Jobs', icon: Briefcase },
];

export function Sidebar({ aiStatus, onNavigate, activeSection }: Props) {
  return (
    <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col justify-between border-r border-white/5 bg-ink-900/70 px-3 py-5 backdrop-blur lg:flex">
      <div>
        <div className="flex items-center gap-2.5 px-2">
          <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-neon-500 to-arc-600 text-ink-950 shadow-glow-sm">
            <Radar className="h-5 w-5" />
          </span>
          <div>
            <p className="font-display text-sm font-bold tracking-wide text-white">JARVIS</p>
            <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500">Job Assistant</p>
          </div>
        </div>

        <nav aria-label="Main navigation" className="mt-7 space-y-1">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition ${
                  active
                    ? 'bg-neon-500/10 text-neon-400 shadow-[inset_0_0_0_1px_rgba(34,211,238,0.2)]'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3">
        <div className="rounded-xl border border-white/5 bg-white/[0.03] p-3">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-300">
            <Bot className="h-3.5 w-3.5 text-neon-400" aria-hidden="true" />
            <span>Local AI Engine</span>
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500">
            <span
              className={`status-dot ${
                aiStatus?.available ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
              aria-hidden="true"
            />
            <span className="truncate">
              {aiStatus == null
                ? 'Checking…'
                : aiStatus.available
                  ? aiStatus.model
                  : 'Offline - rule based fallback'}
            </span>
          </div>
        </div>
        <p className="px-2 text-[10px] text-slate-600">JARVIS v0.1 · local-first · SQLite</p>
      </div>
    </aside>
  );
}
