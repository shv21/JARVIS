'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { splitForSpeech } from '@/lib/voice/core';

/** Minimal typings for the Web Speech API (not in lib.dom for all browsers). */
type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } } & ArrayLike<{ transcript: string }>>;
};

type SpeechRecognitionLike = {
  start: () => void;
  stop: () => void;
  abort: () => void;
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};

export function useSpeechRecognition({
  onFinal,
  language = 'en-IN',
}: {
  onFinal: (text: string) => void;
  language?: string;
}) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const startedRef = useRef(false);
  const languageRef = useRef(language);
  languageRef.current = language;
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;

  useEffect(() => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      setSupported(false);
      return undefined;
    }
    setSupported(true);
    const rec = new SR();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = languageRef.current;

    rec.onresult = (event) => {
      let interimText = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result[0]?.transcript || '';
        if (result.isFinal) {
          const finalText = transcript.trim();
          if (finalText) onFinalRef.current(finalText);
        } else {
          interimText += transcript;
        }
      }
      setInterim(interimText);
    };
    rec.onerror = (event) => {
      // Only surface errors from a mic session the user actually started.
      if (!startedRef.current) return;
      startedRef.current = false;
      const code = event?.error || 'unknown';
      setError(
        code === 'not-allowed' || code === 'service-not-allowed'
          ? 'Microphone permission was denied. Allow it in the browser, or type your command instead.'
          : code === 'no-speech'
            ? 'I did not hear anything. Try again or type your command.'
            : `Voice input error (${code}). You can type your command instead.`
      );
      setListening(false);
    };
    rec.onend = () => {
      startedRef.current = false;
      setListening(false);
      setInterim('');
    };

    recognitionRef.current = rec;
    return () => {
      try {
        rec.abort();
      } catch {
        /* already stopped */
      }
    };
  }, []);

  const start = useCallback(() => {
    setError(null);
    const rec = recognitionRef.current;
    if (!rec) return;
    try {
      rec.lang = languageRef.current;
      rec.start();
      startedRef.current = true;
      setListening(true);
    } catch {
      // start() throws if already running - ignore, keep state.
      setListening(true);
    }
  }, []);

  const stop = useCallback(() => {
    const rec = recognitionRef.current;
    try {
      rec?.stop();
    } catch {
      /* not running */
    }
    setListening(false);
  }, []);

  return { supported, listening, interim, error, start, stop };
}

export type SpeakOptions = { voiceURI?: string; rate?: number; lang?: string };

export function useSpeechSynthesis() {
  const [enabled, setEnabled] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  const speak = useCallback(
    (text: string, options: SpeakOptions = {}) => {
      if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const chunks = splitForSpeech(text);
        if (chunks.length === 0) return;

        const voices = window.speechSynthesis.getVoices();
        const voice = options.voiceURI ? voices.find((v) => v.voiceURI === options.voiceURI) : undefined;
        const lang = options.lang || 'en-IN';

        setSpeaking(true);
        chunks.forEach((chunk, index) => {
          const utterance = new SpeechSynthesisUtterance(chunk);
          utterance.lang = lang;
          utterance.rate = Math.min(2, Math.max(0.5, options.rate ?? 1.02));
          utterance.pitch = 0.95;
          if (voice) utterance.voice = voice;
          if (index === chunks.length - 1) {
            utterance.onend = () => setSpeaking(false);
            utterance.onerror = () => setSpeaking(false);
          }
          window.speechSynthesis.speak(utterance);
        });
      } catch {
        setSpeaking(false);
      }
    },
    [enabled]
  );

  const stop = useCallback(() => {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* unavailable */
    }
    setSpeaking(false);
  }, []);

  return { speak, stop, speaking, enabled, setEnabled };
}
