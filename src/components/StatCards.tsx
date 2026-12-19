'use client';

import { AlarmClock, BadgeCheck, BriefcaseBusiness, CalendarClock, Medal, Send } from 'lucide-react';
import type { StatsDTO } from '@/lib/types';

type Props = { stats: StatsDTO | null };

export function StatCards({ stats }: Props) {
  const items = [
    { label: 'Total Jobs', value: stats?.total, icon: BriefcaseBusiness, tone: 'text-arc-400 bg-arc-500/10' },
    { label: 'Saved', value: stats?.saved, icon: BadgeCheck, tone: 'text-slate-300 bg-slate-500/10' },
    { label: 'Applied', value: stats?.applied, icon: Send, tone: 'text-neon-400 bg-neon-500/10' },
    { label: 'Interviews', value: stats?.interview, icon: CalendarClock, tone: 'text-emerald-300 bg-emerald-500/10' },
    { label: 'Offers', value: stats?.offer, icon: Medal, tone: 'text-amber-300 bg-amber-500/10' },
    { label: 'Follow-ups Due', value: stats?.pendingFollowUps, icon: AlarmClock, tone: 'text-red-300 bg-red-500/10' },
  ];

  return (
    <section aria-label="Job statistics" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {items.map((item, idx) => {
        const Icon = item.icon;
        return (
          <div
            key={item.label}
            style={{ animationDelay: `${idx * 50}ms` }}
            className="animate-fade-in-up rounded-xl border border-white/10 bg-ink-850/80 p-3 shadow-panel backdrop-blur-sm"
          >
            <div className="flex items-center justify-between gap-1">
              <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {item.label}
              </p>
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${item.tone}`}>
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-white" data-testid={`stat-${item.label.toLowerCase().replace(/\s+/g, '-')}`}>
              {stats ? item.value ?? 0 : '—'}
            </p>
          </div>
        );
      })}
    </section>
  );
}
