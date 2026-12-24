'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Expand,
  Hand,
  Loader2,
  Mic,
  MicOff,
  Repeat,
  Send,
  Settings2,
  Square,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { useSpeechRecognition, useSpeechSynthesis } from '@/hooks/useSpeech';
import { startVad, type VadHandle } from '@/lib/voice/vad';
import {
  detectSpeechLanguage,
  isEchoOfSpeech,
  speechLocaleFor,
  type VoiceLanguage,
} from '@/lib/voice/core';
import type { AgentStep, ChatMessage } from '@/lib/types';

type Props = {
  onJobsChanged: () => void;
  aiStatus: { available: boolean; model: string } | null;
};

type VoiceSettings = {
  language: 'auto' | VoiceLanguage;
  voiceURI: string;
  rate: number;
};

const SETTINGS_KEY = 'jarvis.voice.settings.v1';
const DEFAULT_SETTINGS: VoiceSettings = { language: 'auto', voiceURI: '', rate: 1.02 };

let messageId = 0;
const nextId = () => `m${Date.now()}-${messageId++}`;

const GREETING = 'Hi! How can I help you?';

function screenshotPathFrom(output: string): string | null {
  const match = String(output || '').match(/(\.jarvis[\\/]screenshots[\\/][\w.-]+\.png)/i);
  return match ? match[1].replace(/\\/g, '/') : null;
}

function StepTimeline({
  steps,
  onOpenScreenshot,
}: {
  steps: AgentStep[];
  onOpenScreenshot: (path: string) => void;
}) {
  return (
    <ul className="mt-2 space-y-1" aria-label="Task steps">
      {steps.map((step) => {
        const shot = screenshotPathFrom(step.output);
        return (
          <li key={`${step.index}-${step.tool}`} className="flex items-start gap-1.5 text-[11px] leading-relaxed">
            {step.ok ? (
              <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" aria-hidden="true" />
            ) : (
              <XCircle className="mt-0.5 h-3 w-3 shrink-0 text-red-400" aria-hidden="true" />
            )}
            <span className="min-w-0">
              <span className="font-mono text-[10px] uppercase tracking-wide text-slate-500">{step.tool}</span>{' '}
              <span className={step.ok ? 'text-slate-300' : 'text-red-300'}>{step.description}</span>
              {shot && (
                <button
                  type="button"
                  onClick={() => onOpenScreenshot(shot)}
                  data-testid="screenshot-thumbnail"
                  title="Click to view full screen"
                  aria-label="View screenshot full screen"
                  className="group relative mt-1 block cursor-zoom-in overflow-hidden rounded-lg border border-white/10 focus:outline-none focus:ring-2 focus:ring-neon-500"
                >
                  <img
                    src={`/api/workspace-file?path=${encodeURIComponent(shot)}`}
                    alt="Screenshot captured by JARVIS"
                    className="max-h-56 transition group-hover:opacity-90"
                  />
                  <span
                    className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white"
                    aria-hidden="true"
                  >
                    <Expand className="h-3 w-3" />
                    Full screen
                  </span>
                </button>
              )}
              {!step.ok && step.output && (
                <span className="mt-0.5 block break-words text-[10px] text-red-400/80">{step.output.slice(0, 200)}</span>
              )}
            </span>
          </li>
        );
      })}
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
  const [pttHeld, setPttHeld] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [settings, setSettings] = useState<VoiceSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [level, setLevel] = useState(0);
  const [vadNote, setVadNote] = useState<string | null>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const lastSpokenRef = useRef('');
  const sendingRef = useRef(false);
  sendingRef.current = sending;
  const listeningRef = useRef(false);

  const { speak, stop: stopSpeaking, speaking, enabled: ttsEnabled, setEnabled: setTtsEnabled } =
    useSpeechSynthesis();

  // Persisted voice preferences.
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
      if (stored && typeof stored === 'object') {
        setSettings({ ...DEFAULT_SETTINGS, ...stored });
      }
    } catch {
      /* ignore malformed settings */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* storage unavailable */
    }
  }, [settings]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;
    const refresh = () => setVoices(window.speechSynthesis.getVoices());
    refresh();
    window.speechSynthesis.addEventListener?.('voiceschanged', refresh);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', refresh);
  }, []);

  const resolvedLanguage = useMemo<VoiceLanguage>(() => {
    if (settings.language !== 'auto') return settings.language;
    return detectSpeechLanguage(lastSpokenRef.current || input);
  }, [settings.language, input]);

  const send = async (raw: string, { fromVoice = false }: { fromVoice?: boolean } = {}) => {
    const text = raw.trim();
    if (!text || sendingRef.current) return;

    // Echo guard: never treat JARVIS' own speaker output as user input.
    if (fromVoice && isEchoOfSpeech(text, lastSpokenRef.current)) return;

    // Barge-in: a real user utterance interrupts speech immediately.
    if (speaking) stopSpeaking();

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
      const reply = String(data.reply || '');
      lastSpokenRef.current = reply;
      setMessages((prev) => [...prev, { id: nextId(), role: 'assistant', content: reply, steps }]);
      speak(reply, {
        voiceURI: settings.voiceURI || undefined,
        rate: settings.rate,
        lang: speechLocaleFor(detectSpeechLanguage(reply)),
      });
      if (data.refreshJobs) onJobsChanged();
    } catch (err) {
      setRequestError(err instanceof Error ? err.message : 'JARVIS could not answer.');
    } finally {
      setSending(false);
    }
  };

  const speech = useSpeechRecognition({
    onFinal: (text) => send(text, { fromVoice: true }),
    language: speechLocaleFor(resolvedLanguage),
  });
  listeningRef.current = speech.listening;

  // Continuous conversation: keep listening (even while speaking, for barge-in).
  useEffect(() => {
    if (!continuous) return;
    if (speech.listening || sending || speech.error) return;
    const timer = setTimeout(() => speech.start(), speaking ? 400 : 150);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [continuous, speech.listening, sending, speaking, speech.error]);

  // Voice activity meter while listening (real VAD over the mic stream).
  useEffect(() => {
    if (!speech.listening) {
      setLevel(0);
      return undefined;
    }
    let handle: VadHandle | null = null;
    let interval: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    startVad()
      .then((vad) => {
        if (cancelled) {
          vad.stop();
          return;
        }
        handle = vad;
        setVadNote(null);
        interval = setInterval(() => setLevel(vad.getLevel()), 120);
      })
      .catch(() => setVadNote('Mic level unavailable (permission denied) - transcription may still work.'));
    return () => {
      cancelled = true;
      if (interval) clearInterval(interval);
      handle?.stop();
    };
  }, [speech.listening]);

  // Push-to-talk: hold the button (or Space outside inputs).
  useEffect(() => {
    if (!pttHeld) return undefined;
    if (!speech.listening) speech.start();
    if (speaking) stopSpeaking();
    return () => speech.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pttHeld]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (e.code === 'Space' && !typing && !e.repeat) {
        e.preventDefault();
        setPttHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setPttHeld(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  // Full-screen screenshot: close with Escape.
  useEffect(() => {
    if (!lightboxSrc) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxSrc(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxSrc]);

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
    if (speaking) stopSpeaking();
    speech.start();
  };

  const voiceState = speech.listening ? 'listening' : speaking ? 'speaking' : sending ? 'thinking' : 'idle';
  const stateMeta = {
    listening: { label: 'Listening', className: 'border-neon-500/40 bg-neon-500/10 text-neon-400' },
    speaking: { label: 'Speaking', className: 'border-arc-500/40 bg-arc-500/10 text-arc-400' },
    thinking: { label: 'Processing', className: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
    idle: { label: 'Idle', className: 'border-white/10 bg-white/5 text-slate-400' },
  }[voiceState];

  const englishVoices = voices.filter((v) => /^(en|hi)/i.test(v.lang));

  return (
    <>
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
          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${stateMeta.className}`} data-testid="voice-state">
            {stateMeta.label}
          </span>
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
                {message.steps && message.steps.length > 0 && (
                  <StepTimeline steps={message.steps} onOpenScreenshot={setLightboxSrc} />
                )}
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
              {[0, 1, 2, 3, 4].map((i) => (
                <span
                  key={i}
                  className="w-1 origin-bottom rounded-full bg-neon-400 transition-transform"
                  style={{
                    height: `${6 + Math.min(18, level * 260 + i * 2)}px`,
                    transform: `scaleY(${0.5 + Math.min(1, level * 22)})`,
                    animation: level < 0.01 ? `bar-bounce 1s ease-in-out ${i * 120}ms infinite` : undefined,
                  }}
                />
              ))}
            </span>
            Listening{speech.interim ? `: "${speech.interim}"` : '…'}
          </div>
        )}

        {vadNote && <p className="text-[10px] text-slate-600">{vadNote}</p>}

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

      {/* Voice settings */}
      {settingsOpen && (
        <div className="border-t border-white/5 bg-ink-900/60 px-4 py-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor="voice-select" className="field-label">Voice</label>
              <select
                id="voice-select"
                value={settings.voiceURI}
                onChange={(e) => setSettings((s) => ({ ...s, voiceURI: e.target.value }))}
                className="field-input !py-1.5 !text-[11px]"
              >
                <option value="">System default</option>
                {englishVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="voice-rate" className="field-label">Speaking speed: {settings.rate.toFixed(2)}×</label>
              <input
                id="voice-rate"
                type="range"
                min="0.6"
                max="1.6"
                step="0.05"
                value={settings.rate}
                onChange={(e) => setSettings((s) => ({ ...s, rate: Number(e.target.value) }))}
                className="w-full accent-neon-500"
              />
            </div>
          </div>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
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

          <button
            type="button"
            onPointerDown={() => setPttHeld(true)}
            onPointerUp={() => setPttHeld(false)}
            onPointerLeave={() => setPttHeld(false)}
            disabled={!speech.supported}
            aria-label="Push to talk (hold)"
            title="Push to talk - hold (or hold Space)"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
              pttHeld ? 'bg-amber-400/20 text-amber-300' : 'text-slate-500 hover:bg-white/5 hover:text-slate-300'
            }`}
          >
            <Hand className="h-3.5 w-3.5" />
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
          <button type="submit" aria-label="Send command" className="btn-primary h-11 w-11 !rounded-full !px-0">
            <Send className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-[10px] text-slate-600">
          <select
            value={settings.language}
            onChange={(e) => setSettings((s) => ({ ...s, language: e.target.value as VoiceSettings['language'] }))}
            aria-label="Voice language"
            className="rounded-md border border-white/10 bg-ink-900 px-1.5 py-0.5 text-[10px] text-slate-400"
          >
            <option value="auto">Auto language</option>
            <option value="en">English</option>
            <option value="hi">हिन्दी (Hindi)</option>
            <option value="hinglish">Hinglish</option>
          </select>
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            aria-label="Voice settings"
            aria-expanded={settingsOpen}
            className="inline-flex items-center gap-1 rounded-md border border-white/10 px-1.5 py-0.5 hover:text-slate-300"
          >
            <Settings2 className="h-2.5 w-2.5" /> Voice settings
          </button>
          <span
            className="inline-flex cursor-not-allowed items-center gap-1 rounded-md border border-white/5 px-1.5 py-0.5 text-slate-700"
            title="Wake word is not implemented - use push-to-talk or continuous mode"
          >
            Wake word (off)
          </span>
          <span>·</span>
          <span>Voice uses your browser · nothing is recorded</span>
        </div>
      </form>
    </section>

    {lightboxSrc && (
      <div
        data-testid="screenshot-lightbox"
        role="dialog"
        aria-modal="true"
        aria-label="Screenshot full screen"
        className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-4"
        onClick={() => setLightboxSrc(null)}
      >
        <button
          type="button"
          onClick={() => setLightboxSrc(null)}
          aria-label="Close full screen screenshot"
          className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
        >
          <X className="h-5 w-5" />
        </button>
        <img
          src={`/api/workspace-file?path=${encodeURIComponent(lightboxSrc)}`}
          alt="Screenshot captured by JARVIS - full screen"
          className="max-h-[92vh] max-w-[96vw] rounded-lg object-contain shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        />
        <p className="absolute bottom-4 left-1/2 -translate-x-1/2 text-[11px] text-slate-400">
          Click outside the image or press Esc to close
        </p>
      </div>
    )}
    </>
  );
}
