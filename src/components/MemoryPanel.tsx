'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Brain, Download, Pin, PinOff, Plus, Search, Trash2, Upload } from 'lucide-react';

type MemoryItem = {
  id: string;
  key: string;
  value: string;
  category: string;
  layer: string;
  importance: number;
  pinned: boolean;
  updatedAt: string;
};

type ProjectItem = {
  id: string;
  project: string;
  field: string | null;
  note: string;
  category: string;
  createdAt: string;
};

const CATEGORY_STYLE: Record<string, string> = {
  preference: 'border-arc-500/30 bg-arc-500/10 text-arc-400',
  project: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  decision: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  fact: 'border-neon-500/30 bg-neon-500/10 text-neon-400',
  event: 'border-violet-500/30 bg-violet-500/10 text-violet-300',
  context: 'border-slate-500/30 bg-slate-500/10 text-slate-300',
  general: 'border-slate-500/30 bg-slate-500/10 text-slate-300',
};

export function MemoryPanel() {
  const [tab, setTab] = useState<'personal' | 'projects'>('personal');
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [query, setQuery] = useState('');
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');
  const [category, setCategory] = useState('general');
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
      const [memRes, projRes, settingsRes] = await Promise.all([
        fetch(`/api/memory${qs}`, { cache: 'no-store' }),
        fetch('/api/project-memory', { cache: 'no-store' }),
        fetch('/api/settings', { cache: 'no-store' }),
      ]);
      const memData = await memRes.json().catch(() => null);
      const projData = await projRes.json().catch(() => null);
      const settingsData = await settingsRes.json().catch(() => null);
      if (memRes.ok) setItems(Array.isArray(memData?.items) ? memData.items : []);
      if (projRes.ok) setProjects(Array.isArray(projData?.items) ? projData.items : []);
      if (settingsRes.ok) setAutoEnabled(Boolean(settingsData?.autoMemoryEnabled));
    } catch {
      setError('Could not load memory.');
    }
  }, [query]);

  useEffect(() => {
    load();
  }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!key.trim() || !value.trim()) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/memory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: key.trim(), value: value.trim(), category }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || 'Could not save that memory.');
      setNotice(data?.action === 'unchanged' ? 'Already remembered - nothing changed.' : `Saved "${data?.memory?.key}".`);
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
    setNotice(null);
    setError(null);
    await fetch(`/api/memory/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
    setEditing(null);
    await load();
  };

  const saveEdit = async () => {
    if (!editing) return;
    const res = await fetch(`/api/memory/${encodeURIComponent(editing.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: editing.value }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const data = await res?.json().catch(() => null);
      setError(data?.error?.message || 'Could not update that memory.');
      return;
    }
    setEditing(null);
    setNotice('Memory updated.');
    await load();
  };

  const togglePin = async (item: MemoryItem) => {
    await fetch(`/api/memory/${encodeURIComponent(item.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinned: !item.pinned }),
    }).catch(() => {});
    await load();
  };

  const clearAll = async () => {
    if (!window.confirm('Delete ALL memories (personal and project)? This cannot be undone.')) return;
    await fetch('/api/memory?confirm=true', { method: 'DELETE' }).catch(() => {});
    setNotice('All personal memories deleted.');
    await load();
  };

  const exportMemory = async () => {
    const res = await fetch('/api/memory/export').catch(() => null);
    if (!res || !res.ok) {
      setError('Could not export memory.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `jarvis-memory-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const importMemory = async (file: File) => {
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      const res = await fetch('/api/memory/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || 'Import failed.');
      setNotice(`Imported ${data?.importedMemories ?? 0} memories and ${data?.importedProjects ?? 0} project notes.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    }
  };

  const toggleAuto = async () => {
    const next = !autoEnabled;
    setAutoEnabled(next);
    await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoMemoryEnabled: next }),
    }).catch(() => {});
  };

  const shownProjects = projects.filter((p) => !query.trim() || `${p.project} ${p.field || ''} ${p.note}`.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <section aria-label="JARVIS memory" className="rounded-2xl border border-white/10 bg-ink-850/80 shadow-panel backdrop-blur-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 px-4 py-3">
        <div className="flex items-center gap-2">
          <Brain className="h-4 w-4 text-arc-400" aria-hidden="true" />
          <h2 className="font-display text-sm font-semibold text-white">Memory</h2>
          <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-400 tabular-nums">
            {items.length + projects.length}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-400">
            <input type="checkbox" checked={autoEnabled} onChange={toggleAuto} className="h-3 w-3 accent-neon-500" />
            Auto-extract
          </label>
          <button type="button" onClick={exportMemory} aria-label="Export memory" title="Export memory" className="rounded p-1 text-slate-500 hover:bg-white/5 hover:text-slate-200">
            <Download className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => importRef.current?.click()} aria-label="Import memory" title="Import memory" className="rounded p-1 text-slate-500 hover:bg-white/5 hover:text-slate-200">
            <Upload className="h-3.5 w-3.5" />
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json"
            className="hidden"
            aria-label="Import memory file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) importMemory(file);
              e.target.value = '';
            }}
          />
          <button type="button" onClick={clearAll} aria-label="Delete all memories" title="Delete all memories" className="rounded p-1 text-slate-500 hover:bg-red-500/10 hover:text-red-300">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-white/10 p-0.5">
            {(['personal', 'projects'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                aria-pressed={tab === t}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition ${
                  tab === t ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="relative min-w-[140px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search memories..."
              aria-label="Search memories"
              className="field-input !py-1.5 !pl-7 !text-[11px]"
            />
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
            {error}
          </p>
        )}
        {notice && !error && (
          <p className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-200">
            {notice}
          </p>
        )}

        {tab === 'personal' ? (
          <>
            <ul className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
              {items.length === 0 ? (
                <li className="rounded-lg border border-dashed border-white/10 px-3 py-4 text-center text-[11px] text-slate-500">
                  Nothing remembered yet. Say "remember that ..." or add one below.
                </li>
              ) : (
                items.map((item) => (
                  <li key={item.id} className="group rounded-lg border border-white/5 bg-white/[0.03] px-2.5 py-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-[11px] font-semibold text-slate-200">{item.key}</p>
                          <span className={`rounded border px-1.5 py-0 text-[9px] font-semibold uppercase ${CATEGORY_STYLE[item.category] || CATEGORY_STYLE.general}`}>
                            {item.category}
                          </span>
                          <span className="text-[9px] text-slate-500" title={`Importance ${item.importance}/5`}>
                            {'●'.repeat(item.importance)}{'○'.repeat(5 - item.importance)}
                          </span>
                        </div>
                        {editing?.id === item.id ? (
                          <div className="mt-1 flex gap-1">
                            <input
                              value={editing.value}
                              onChange={(e) => setEditing({ id: item.id, value: e.target.value })}
                              aria-label={`New value for ${item.key}`}
                              className="field-input flex-1 !py-1 !text-[11px]"
                            />
                            <button type="button" onClick={saveEdit} className="btn-primary !px-2 !py-1 !text-[10px]">Save</button>
                          </div>
                        ) : (
                          <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500" title={item.value}>{item.value}</p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button type="button" onClick={() => togglePin(item)} aria-label={`${item.pinned ? 'Unpin' : 'Pin'} ${item.key}`} className="rounded p-1 text-slate-600 hover:bg-white/5 hover:text-amber-300">
                          {item.pinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
                        </button>
                        <button type="button" onClick={() => setEditing({ id: item.id, value: item.value })} aria-label={`Edit ${item.key}`} className="rounded p-1 text-slate-600 hover:bg-white/5 hover:text-white">
                          <Plus className="h-3 w-3 rotate-45" />
                        </button>
                        <button type="button" onClick={() => remove(item.id)} aria-label={`Delete ${item.key}`} className="rounded p-1 text-slate-600 hover:bg-white/5 hover:text-red-300">
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </li>
                ))
              )}
            </ul>

            <form onSubmit={add} className="flex flex-wrap gap-1.5">
              <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="Key" aria-label="Memory key" className="field-input !w-24 !px-2 !py-1.5 !text-[11px]" />
              <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Something to remember" aria-label="Memory value" className="field-input min-w-[120px] flex-1 !px-2 !py-1.5 !text-[11px]" />
              <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Memory category" className="field-input !w-28 !px-2 !py-1.5 !text-[11px]">
                {['general', 'preference', 'project', 'decision', 'fact', 'event', 'context'].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <button type="submit" disabled={saving || !key.trim() || !value.trim()} aria-label="Save memory" className="btn-primary !px-2">
                <Plus className="h-3.5 w-3.5" />
              </button>
            </form>
          </>
        ) : (
          <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {shownProjects.length === 0 ? (
              <li className="rounded-lg border border-dashed border-white/10 px-3 py-4 text-center text-[11px] text-slate-500">
                No project memories yet.
              </li>
            ) : (
              shownProjects.map((p) => (
                <li key={p.id} className="group rounded-lg border border-white/5 bg-white/[0.03] px-2.5 py-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-[11px] font-semibold text-emerald-300">{p.project}</p>
                        {p.field && <span className="rounded bg-white/5 px-1.5 text-[9px] uppercase text-slate-400">{p.field}</span>}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500" title={p.note}>{p.note}</p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch(`/api/project-memory/${encodeURIComponent(p.id)}`, { method: 'DELETE' }).catch(() => {});
                        await load();
                      }}
                      aria-label={`Delete project memory ${p.project}`}
                      className="shrink-0 rounded p-1 text-slate-600 hover:bg-white/5 hover:text-red-300"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </li>
              ))
            )}
          </ul>
        )}
      </div>
    </section>
  );
}
