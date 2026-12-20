'use client';

import { useCallback, useEffect, useState } from 'react';
import { Link2, Loader2, Plug, ShieldCheck, Unplug } from 'lucide-react';

type ConnectionRow = {
  provider: string;
  name: string;
  description: string;
  authType: string;
  status: 'connected' | 'error' | 'not_connected';
  scopes: string[];
  credentialHint: string;
  setupUrl: string;
  requiresOAuthClient: boolean;
  connectedAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
};

const STATUS_STYLE: Record<string, string> = {
  connected: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  error: 'border-red-500/30 bg-red-500/10 text-red-300',
  not_connected: 'border-white/10 bg-white/5 text-slate-400',
};

export function IntegrationsPanel() {
  const [items, setItems] = useState<ConnectionRow[]>([]);
  const [oauthReady, setOauthReady] = useState(false);
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/integrations', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || 'Could not load integrations.');
      setItems(Array.isArray(data?.items) ? data.items : []);
      setOauthReady(Boolean(data?.googleOAuthConfigured));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load integrations.');
    }
  }, []);

  useEffect(() => {
    load();
    const params = new URLSearchParams(window.location.search);
    const integration = params.get('integration');
    if (integration) {
      const status = params.get('status');
      const reason = params.get('reason');
      setNotice(`${integration}: ${status === 'connected' ? 'connected ✓' : `failed${reason ? ` - ${decodeURIComponent(reason)}` : ''}`}`);
    }
  }, [load]);

  const connect = async (row: ConnectionRow) => {
    setBusy(row.provider);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/integrations/${row.provider}/connect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(row.provider === 'google' ? {} : { token: tokens[row.provider] || '' }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || 'Could not connect.');
      if (data?.authUrl) {
        window.location.href = data.authUrl;
        return;
      }
      setTokens((prev) => ({ ...prev, [row.provider]: '' }));
      setNotice(`${row.provider} connected.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect.');
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async (row: ConnectionRow) => {
    if (!window.confirm(`Disconnect ${row.name}? Stored credentials will be deleted.`)) return;
    setBusy(row.provider);
    try {
      await fetch(`/api/integrations/${row.provider}/disconnect`, { method: 'POST' }).catch(() => {});
      setNotice(`${row.provider} disconnected.`);
      await load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-label="Integrations" className="rounded-2xl border border-white/10 bg-ink-850/80 shadow-panel backdrop-blur-sm">
      <div className="flex items-center justify-between border-b border-white/5 px-4 py-3">
        <div className="flex items-center gap-2">
          <Plug className="h-4 w-4 text-arc-400" aria-hidden="true" />
          <h2 className="font-display text-sm font-semibold text-white">Integrations</h2>
        </div>
        <span className="text-[10px] text-slate-500 tabular-nums">
          {items.filter((i) => i.status === 'connected').length}/{items.length} connected
        </span>
      </div>

      {(error || notice) && (
        <p
          role={error ? 'alert' : 'status'}
          className={`mx-4 mt-3 rounded-lg border px-2.5 py-1.5 text-[11px] ${
            error ? 'border-amber-500/20 bg-amber-500/10 text-amber-200' : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          {error || notice}
        </p>
      )}

      <ul className="divide-y divide-white/5">
        {items.map((row) => (
          <li key={row.provider} className="px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <p className="text-[12px] font-semibold text-slate-200">{row.name}</p>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLE[row.status]}`}>
                  {row.status === 'connected' ? 'Connected' : row.status === 'error' ? 'Error' : 'Not connected'}
                </span>
              </div>
              {row.status !== 'not_connected' && (
                <button
                  type="button"
                  onClick={() => disconnect(row)}
                  disabled={busy === row.provider}
                  aria-label={`Disconnect ${row.name}`}
                  className="btn-ghost !px-2 !py-1 !text-[10px]"
                >
                  <Unplug className="h-3 w-3" /> Disconnect
                </button>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">{row.description}</p>

            <div className="mt-1.5 flex flex-wrap gap-1">
              {row.scopes.slice(0, 6).map((scope) => (
                <span key={scope} className="inline-flex items-center gap-0.5 rounded bg-white/5 px-1.5 py-0.5 text-[9px] text-slate-400">
                  <ShieldCheck className="h-2.5 w-2.5" aria-hidden="true" />
                  {scope}
                </span>
              ))}
            </div>

            {row.lastError && <p className="mt-1 text-[10px] text-red-300/80">{row.lastError}</p>}
            {row.lastSyncAt && (
              <p className="mt-1 text-[10px] text-slate-600">Last sync: {new Date(row.lastSyncAt).toLocaleString()}</p>
            )}

            {row.status !== 'connected' && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {row.provider === 'google' ? (
                  <button
                    type="button"
                    onClick={() => connect(row)}
                    disabled={busy === row.provider}
                    className="btn-primary !px-2.5 !py-1 !text-[11px]"
                  >
                    {busy === row.provider ? <Loader2 className="h-3 w-3 animate-spin" /> : <Link2 className="h-3 w-3" />}
                    Sign in with Google
                  </button>
                ) : (
                  <>
                    <input
                      type="password"
                      value={tokens[row.provider] || ''}
                      onChange={(e) => setTokens((prev) => ({ ...prev, [row.provider]: e.target.value }))}
                      placeholder={row.credentialHint}
                      aria-label={`${row.name} token`}
                      className="field-input !w-56 !px-2 !py-1.5 !text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => connect(row)}
                      disabled={busy === row.provider || !(tokens[row.provider] || '').trim()}
                      className="btn-primary !px-2.5 !py-1 !text-[11px]"
                    >
                      {busy === row.provider ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plug className="h-3 w-3" />}
                      Connect
                    </button>
                  </>
                )}
                {row.provider === 'google' && !oauthReady && (
                  <span className="self-center text-[10px] text-amber-300/80">Set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in .env first</span>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
