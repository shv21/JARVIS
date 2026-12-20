'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, CircleDashed, Loader2, Mic, MicOff, Repeat, Send, Square, Volume2, VolumeX, XCircle } from 'lucide-react';
import { useSpeechRecognition, useSpeechSynthesis } from '@/hooks/useSpeech';
import type { AgentStep, ChatMessage } from '@/lib/types';

type Props = {
  onJobsChanged: () => void;
  aiStatus: { available: boolean; model: string } | null;
};

let messageId = 0;
const nextId = () => `m${Date.now()}-${messageId++}`;

const GREETING = 'Hi! How can I help you?';

function StepTimeline({ steps }: { steps: AgentStep[] }) {
  return (
    <ul className="mt-2 space-y-1" aria-label="Task steps">
      {steps.map((step) => (
        <li key={`${step.index}-${step.tool}`} className="flex items-start gap-1.5 text-[11px] leading-relaxed">
          {step.ok ? (
            <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" aria-hidden="true" />
          ) : (
            <XCircle className="mt-0.5 h-3 w-3 shrink-0 text-red-400" aria-hidden="true" />
          )}
          <span className="min-w-0">
            <span className="font-mono text-[10px] uppercase tracking-wide text-slate-500">{step.tool}</span>{' '}
            <span className={step.ok ? 'text-slate-300' : 'text-red-300'}>{step.description}</span>
            {!step.ok && step.output && (
              <span className="mt-0.5 block break-words text-[10px] text-red-400/80">{step.output.slice(0, 200)}</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function AssistantPanel({ onJobsChanged, aiStatus }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: nextId(), role: 'assistant', content: GREETING },
  ]);
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [continuous, setContinuous] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { speak, stop: stopSpeaking, speaking, enabled: ttsEnabled, setEnabled: setTtsEnabled } =
    useSpeechSynthesis();

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || sending) return;
    setRequestError(null);
    const userMsg: ChatMessage = { id: nextId(), role: 'user', content: text };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput('');
    setSending(true);
    try {
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextMessages.map(({ role, content }) => ({ role, content })),
          pending,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error?.message || `Assistant request failed (HTTP ${res.status}).`);
      }
      setPending((data.pending as Record<string, unknown> | null) ?? null);
      const steps: AgentStep[] | undefined = Array.isArray(data.steps) ? data.steps : undefined;
      setMessages((prev) => [
        ...prev,
        { id: nextId(), role: 'assistant', content: String(data.reply || ''), steps },
      ]);
      speak(String(data.reply || ''));
      if (data.refreshJobs) onJobsChanged();
    } catch (err) {
      setRequestError(err instanceof Error ? err.message : 'JARVIS could not answer.');
    } finally {
      setSending(false);
    }
  };

  const speech = useSpeechRecognition({ onFinal: (text) => send(text) });

  // Continuous conversation: listen again after JARVIS finishes speaking.
  useEffect(() => {
    if (!continuous) return;
    if (speech.listening || speaking || sending) return;
    if (speech.error) return;
    speech.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [continuous, speech.listening, speaking, sending, speech.error]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  // Background memory extraction: once the conversation goes idle, let the
  // server pull out durable memories (idempotent, fire-and-forget).
  useEffect(() => {
    if (messages.length < 3) return undefined;
    const timer = setTimeout(() => {
      fetch('/api/memory/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: messages.slice(-12).map(({ role, content }) => ({ role, content })),
        }),
      }).catch(() => {});
    }, 15000);
    return () => clearTimeout(timer);
  }, [messages]);

  const toggleMic = () => {
    if (speech.listening) {
      speech.stop();
      return;
    }
    // Voice interruption: starting to listen cuts off JARVIS' speech.
    if (speaking) stopSpeaking();
    speech.start();
  };

  return (
    <section
      id="assistant"
      aria-label="JARVIS assistant"
      className="flex h-[calc(100vh-8.5rem)] min-h-[540px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-ink-850/80 shadow-panel backdrop-blur-sm"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/5 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="relative flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-neon-500 to-arc-600 font-display text-xs font-bold text-ink-950">
            J
          </span>
          <div>
            <p className="font-display text-sm font-semibold text-white">JARVIS</p>
            <p className="flex items-center gap-1.5 text-[10px] text-slate-500">
              <span className={`status-dot ${aiStatus?.available ? 'bg-emerald-400' : 'bg-amber-400'}`} aria-hidden="true" />
              {aiStatus == null ? 'Connecting…' : aiStatus.available ? `Local AI · ${aiStatus.model}` : 'Offline · rule-based fallback'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTtsEnabled(!ttsEnabled)}
            aria-label={ttsEnabled ? 'Mute voice replies' : 'Enable voice replies'}
            title={ttsEnabled ? 'Mute voice replies' : 'Enable voice replies'}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-slate-200"
          >
            {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          {speaking && (
            <button
              type="button"
              onClick={stopSpeaking}
              aria-label="Stop speaking"
              className="flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-neon-400 hover:bg-white/5"
            >
              <Square className="h-3 w-3" /> Stop
            </button>
          )}
        </div>
      </div>

      {/* Conversation */}
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" data-testid="conversation">
        {messages.map((message) =>
          message.role === 'assistant' ? (
            <div key={message.id} className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-neon-500/20 to-arc-600/20 font-display text-[10px] font-bold text-neon-400 ring-1 ring-neon-500/30">
                J
              </span>
              <div className="max-w-[85%] rounded-xl rounded-tl-sm border border-white/5 bg-white/[0.04] px-3 py-2">
                <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-200">{message.content}</p>
                {message.steps && message.steps.length > 0 && <StepTimeline steps={message.steps} />}
              </div>
            </div>
          ) : (
            <div key={message.id} className="flex justify-end">
              <p className="max-w-[85%] rounded-xl rounded-tr-sm bg-neon-500/15 px-3 py-2 text-[13px] leading-relaxed text-neon-100 ring-1 ring-neon-500/20">
                {message.content}
              </p>
            </div>
          )
        )}

        {sending && (
          <div className="flex items-center gap-2 text-[11px] text-slate-500" data-testid="thinking">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            JARVIS is thinking…
          </div>
        )}

        {speech.listening && (
          <div className="flex items-center gap-2 text-[11px] font-medium text-neon-400">
            <span className="flex items-end gap-0.5" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (
                <span
                  key={i}
                  className="h-3 w-1 origin-bottom animate-bar-bounce rounded-full bg-neon-400"
                  style={{ animationDelay: `${i * 120}ms` }}
                />
              ))}
            </span>
            Listening{speech.interim ? `: "${speech.interim}"` : '…'}
          </div>
        )}

        {(speech.error || requestError) && (
          <p role="alert" className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
            {speech.error || requestError}
          </p>
        )}
      </div>

      {/* Approval gate */}
      {pending?.type === 'approve_action' && (
        <div className="border-t border-amber-500/20 bg-amber-500/5 px-4 py-2.5">
          <p className="text-[11px] leading-relaxed text-amber-200">
            <strong>Approval needed:</strong> <span className="font-mono">{String(pending.tool)}</span> - {String(pending.description)}
          </p>
          <div className="mt-1.5 flex gap-2">
            <button type="button" onClick={() => send('yes')} className="btn bg-amber-400 text-ink-950 hover:bg-amber-300">
              Approve
            </button>
            <button type="button" onClick={() => send('no')} className="btn-ghost">
              Reject
            </button>
          </div>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          // Read the live DOM value - avoids losing fast input to a stale state closure.
          const live = String(new FormData(e.currentTarget).get('command') || '');
          send(live || input);
        }}
        className="border-t border-white/5 p-3"
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setContinuous((v) => !v)}
            aria-pressed={continuous}
            aria-label="Toggle continuous conversation"
            title="Continuous conversation"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
              continuous ? 'bg-neon-500/20 text-neon-400' : 'text-slate-500 hover:bg-white/5 hover:text-slate-300'
            }`}
          >
            <Repeat className="h-3.5 w-3.5" />
          </button>

          <div className="relative">
            {speech.listening && (
              <>
                <span className="pointer-events-none absolute inset-0 animate-pulse-ring rounded-full bg-neon-500/40" aria-hidden="true" />
                <span className="pointer-events-none absolute inset-0 animate-pulse-ring rounded-full bg-neon-500/30 [animation-delay:600ms]" aria-hidden="true" />
              </>
            )}
            <button
              type="button"
              onClick={toggleMic}
              disabled={!speech.supported}
              aria-label={speech.listening ? 'Stop listening' : 'Speak to JARVIS'}
              aria-pressed={speech.listening}
              title={speech.supported ? undefined : 'Voice input is not supported in this browser - type instead'}
              className={`relative flex h-11 w-11 items-center justify-center rounded-full transition-all ${
                speech.listening
                  ? 'bg-neon-500 text-ink-950 shadow-glow'
                  : speech.supported
                    ? 'border border-neon-500/30 bg-neon-500/10 text-neon-400 hover:bg-neon-500/20'
                    : 'cursor-not-allowed border border-white/10 bg-white/5 text-slate-600'
              }`}
            >
              {speech.supported ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
            </button>
          </div>

          <label htmlFor="assistant-input" className="visually-hidden">
            Type a command
          </label>
          <input
            id="assistant-input"
            name="command"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sending}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                send(e.currentTarget.value);
              }
            }}
            placeholder={sending ? 'JARVIS is replying…' : 'Type a command, e.g. "add job"'}
            autoComplete="off"
            className="field-input flex-1 disabled:opacity-60"
            data-testid="assistant-input"
          />
          <button
            type="submit"
            aria-label="Send command"
            className="btn-primary h-11 w-11 !rounded-full !px-0"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 text-center text-[10px] text-slate-600">
          Voice uses your browser · replies spoken aloud · tools run only in my workspace
        </p>
      </form>
    </section>
  );
}
