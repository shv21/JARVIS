'use client';

import { isSpeechFrame, nextNoiseFloor } from './core';

/**
 * Energy-based voice activity detection over the microphone stream.
 * Runs entirely in the browser (WebAudio) - no audio ever leaves the machine.
 */

export type VadHandle = {
  stop: () => void;
  getLevel: () => number;
  getState: () => 'speech' | 'silence';
};

export async function startVad({
  onSpeechStart,
  onSpeechEnd,
  silenceMs = 900,
}: {
  onSpeechStart?: () => void;
  onSpeechEnd?: () => void;
  silenceMs?: number;
} = {}): Promise<VadHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  });
  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);

  const buffer = new Float32Array(analyser.fftSize);
  let noiseFloor = 0.01;
  let speaking = false;
  let lastSpeechAt = 0;
  let level = 0;
  let stopped = false;

  const tick = () => {
    if (stopped) return;
    analyser.getFloatTimeDomainData(buffer);
    let sum = 0;
    for (let i = 0; i < buffer.length; i += 1) sum += buffer[i] * buffer[i];
    const rms = Math.sqrt(sum / buffer.length);
    level = rms;

    if (isSpeechFrame(rms, noiseFloor)) {
      lastSpeechAt = performance.now();
      if (!speaking) {
        speaking = true;
        onSpeechStart?.();
      }
    } else {
      noiseFloor = nextNoiseFloor(noiseFloor, rms, speaking);
      if (speaking && performance.now() - lastSpeechAt > silenceMs) {
        speaking = false;
        onSpeechEnd?.();
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  return {
    stop: () => {
      stopped = true;
      stream.getTracks().forEach((track) => track.stop());
      ctx.close().catch(() => {});
    },
    getLevel: () => level,
    getState: () => (speaking ? 'speech' : 'silence'),
  };
}
