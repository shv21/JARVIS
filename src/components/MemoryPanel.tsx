'use client';

import { useCallback, useEffect, useState } from 'react';
import { Brain, Plus, Trash2 } from 'lucide-react';

type MemoryItem = {
  id: string;
  key: string;
  value: string;
  category: string;
  pinned: boolean;
  updatedAt: string;
};

export function MemoryPanel() {
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/memory', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (res.ok) setItems(Array.isArray(data?.items) ? data.items : []);
    } catch {
      setError('Could not load memory.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!key.trim() || !value.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/memory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: key.trim(), value: value.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || 'Could not save that memory.');
      setKey('');
      setValue('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that memory.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    await fetch(`/api/memory/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
    await load();
  };

  return (
    <section
      aria-label="JARVIS memory"
      className="rounded-2xl border border-white/10 bg-ink-850/80 p-4 shadow-panel backdrop-blur-sm"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Brain className="h-4 w-4 text-arc-400" aria-hidden="true" />
          <h2 className="font-display text-sm font-semibold text-white">Long-term Memory</h2>
        </div>
        <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-400 tabular-nums">
          {items.length}
        </span>
      </div>
      <p className="mt-0.5 text-[11px] text-slate-500">
        Facts JARVIS remembers across chats. Never for passwords or keys.
      </p>

      {error && (
        <p role="alert" className="mt-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
          {error}
        </p>
      )}

      <ul className="mt-3 max-h-44 space-y-1.5 overflow-y-auto pr-1">
        {items.length === 0 ? (
          <li className="rounded-lg border border-dashed border-white/10 px-3 py-3 text-center text-[11px] text-slate-500">
            Nothing remembered yet.
          </li>
        ) : (
          items.map((item) => (
            <li key={item.id} className="group flex items-start justify-between gap-2 rounded-lg border border-white/5 bg-white/[0.03] px-2.5 py-1.5">
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold text-slate-200">{item.key}</p>
                <p className="truncate text-[11px] text-slate-500" title={item.value}>
                  {item.value}
                </p>
              </div>
              <button
                type="button"
                onClick={() => remove(item.id)}
                aria-label={`Forget ${item.key}`}
                className="mt-0.5 shrink-0 rounded p-0.5 text-slate-600 opacity-0 transition hover:bg-white/5 hover:text-red-300 group-hover:opacity-100"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </li>
          ))
        )}
      </ul>

      <form onSubmit={add} className="mt-2.5 flex gap-1.5">
        <input
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="Key"
          aria-label="Memory key"
          className="field-input !w-24 !px-2 !py-1.5 !text-[11px]"
        />
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Something to remember"
          aria-label="Memory value"
          className="field-input flex-1 !px-2 !py-1.5 !text-[11px]"
        />
        <button
          type="submit"
          disabled={saving || !key.trim() || !value.trim()}
          aria-label="Save memory"
          className="btn-primary !px-2"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </form>
    </section>
  );
}
