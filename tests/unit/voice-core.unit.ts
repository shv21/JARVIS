import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanTranscript,
  detectSpeechLanguage,
  isEchoOfSpeech,
  isSpeechFrame,
  nextNoiseFloor,
  speechLocaleFor,
  splitForSpeech,
} from '../../src/lib/voice/core.ts';

test('detects Hindi by Devanagari script', () => {
  assert.equal(detectSpeechLanguage('मुझे नौकरी चाहिए'), 'hi');
});

test('detects Hinglish from romanized Hindi mixed with English', () => {
  assert.equal(detectSpeechLanguage('mujhe job chahiye please'), 'hinglish');
});

test('defaults to English for plain English', () => {
  assert.equal(detectSpeechLanguage('I need a backend job'), 'en');
});

test('maps languages to browser locales', () => {
  assert.equal(speechLocaleFor('hi'), 'hi-IN');
  assert.equal(speechLocaleFor('en'), 'en-IN');
  assert.equal(speechLocaleFor('hinglish'), 'en-IN');
});

test('echo guard recognizes JARVIS own speech but not new instructions', () => {
  assert.equal(isEchoOfSpeech('hello there how can i help you', 'Hello there! How can I help you?'), true);
  assert.equal(isEchoOfSpeech('open youtube', 'Hello there! How can I help you?'), false);
});

test('VAD frame decision adapts to the noise floor', () => {
  assert.equal(isSpeechFrame(0.05, 0.01), true);
  assert.equal(isSpeechFrame(0.012, 0.01), false);
  assert.ok(nextNoiseFloor(0.01, 0.02, false) > 0.01);
  assert.equal(nextNoiseFloor(0.01, 0.02, true), 0.01);
});

test('cleans transcripts and splits speech into bounded chunks', () => {
  assert.equal(cleanTranscript('  hello   world .. '), 'hello world');
  const chunks = splitForSpeech('First sentence. Second sentence! Third one?');
  assert.ok(chunks.length >= 1);
  assert.ok(chunks.every((c) => c.length <= 240));
});
