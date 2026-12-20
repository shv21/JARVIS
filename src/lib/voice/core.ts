/**
 * Pure voice helpers - no browser APIs, so they are unit-testable with Node.
 */

export type VoiceLanguage = 'en' | 'hi' | 'hinglish';

/** Romanized Hindi words that indicate Hinglish when mixed with English. */
const HINDI_ROMAN = new Set([
  'hai', 'hain', 'kya', 'kyu', 'kyun', 'mujhe', 'mera', 'meri', 'kar', 'karo', 'karna',
  'nahi', 'nahin', 'chahiye', 'kaise', 'kaisa', 'kahan', 'kab', 'acha', 'accha', 'theek',
  'bhai', 'yaar', 'matlab', 'abhi', 'kal', 'aaj', 'wala', 'wali', 'ho', 'gaya', 'gayi',
  'batao', 'bata', 'dikhao', 'dikha', 'lagao', 'lag', 'kholo', 'khol', 'band', 'chalu',
]);

/** Detect the spoken language of a transcript (best effort). */
export function detectSpeechLanguage(text: string): VoiceLanguage {
  const value = String(text || '').trim();
  if (!value) return 'en';
  const devanagari = (value.match(/[\u0900-\u097F]/g) || []).length;
  if (devanagari > 0) return 'hi';

  const words = value.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (words.length === 0) return 'en';
  const hindiWords = words.filter((w) => HINDI_ROMAN.has(w)).length;
  if (hindiWords >= 2 || (hindiWords === 1 && words.length <= 4)) return 'hinglish';
  return 'en';
}

/** BCP-47 tag for speech recognition / synthesis. */
export function speechLocaleFor(language: VoiceLanguage): string {
  if (language === 'hi') return 'hi-IN';
  if (language === 'hinglish') return 'en-IN';
  return 'en-IN';
}

/**
 * Echo guard: JARVIS must not treat its own speaker output as user input.
 * Returns true when the transcript is likely a repeat of what was just spoken.
 */
export function isEchoOfSpeech(transcript: string, spokenText: string): boolean {
  const tokens = (s: string) =>
    String(s || '')
      .toLowerCase()
      .split(/[^a-z0-9\u0900-\u097F]+/)
      .filter((t) => t.length > 2);
  const spoken = new Set(tokens(spokenText));
  const heard = tokens(transcript);
  if (spoken.size === 0 || heard.length === 0) return false;
  const overlap = heard.filter((t) => spoken.has(t)).length;
  return overlap / heard.length >= 0.7;
}

/**
 * Energy-based voice activity decision (used by the WebAudio VAD and testable).
 * rms is the root-mean-square amplitude (0..1) of a frame.
 */
export function isSpeechFrame(rms: number, noiseFloor: number, threshold = 2.2): boolean {
  return rms > Math.max(0.01, noiseFloor * threshold);
}

/** Adapt the noise floor while nobody speaks. */
export function nextNoiseFloor(noiseFloor: number, rms: number, speaking: boolean): number {
  if (speaking) return noiseFloor;
  return noiseFloor * 0.95 + rms * 0.05;
}

/** Trim silence and incomplete trailing words from a whisper-style transcript. */
export function cleanTranscript(text: string): string {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,!?]+|[\s.,!?]+$/g, '')
    .trim();
}

/** Split a long assistant reply into speakable sentence chunks. */
export function splitForSpeech(text: string, maxChars = 220): string[] {
  const clean = String(text || '').replace(/[*_#`>]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if ((current + ' ' + sentence).trim().length > maxChars && current) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current = `${current} ${sentence}`.trim();
    }
  }
  if (current) chunks.push(current.trim());
  return chunks;
}
