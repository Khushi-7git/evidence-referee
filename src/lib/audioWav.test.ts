import test from 'node:test';
import assert from 'node:assert/strict';
import {
  downsampleMonoBuffer,
  encodePcm16MonoWav,
  mixToMono,
  TARGET_WAV_SAMPLE_RATE,
} from './audioWav.ts';

test('mixToMono averages stereo channels cleanly', () => {
  const left = new Float32Array([1, 0, -1]);
  const right = new Float32Array([-1, 0.5, -1]);
  const mono = mixToMono([left, right]);
  assert.equal(mono.length, 3);
  assert.ok(Math.abs(mono[0] - 0) < 1e-6);
  assert.ok(Math.abs(mono[1] - 0.25) < 1e-6);
  assert.ok(Math.abs(mono[2] - -1) < 1e-6);
});

test('downsampleMonoBuffer converts 48 kHz to 16 kHz mono length', () => {
  const input = new Float32Array(48000);
  for (let i = 0; i < input.length; i++) {
    input[i] = Math.sin((2 * Math.PI * 440 * i) / 48000);
  }
  const resampled = downsampleMonoBuffer(input, 48000, TARGET_WAV_SAMPLE_RATE);
  assert.equal(resampled.length, 16000);
});

test('encodePcm16MonoWav writes valid 16 kHz mono 16-bit RIFF WAVE header', () => {
  const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
  const wav = encodePcm16MonoWav(samples, 16000);
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);

  const ascii = (start: number, len: number) =>
    String.fromCharCode(...wav.slice(start, start + len));

  assert.equal(ascii(0, 4), 'RIFF');
  assert.equal(ascii(8, 4), 'WAVE');
  assert.equal(ascii(12, 4), 'fmt ');
  assert.equal(ascii(36, 4), 'data');

  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 16000); // 16 kHz
  assert.equal(view.getUint32(28, true), 32000); // byteRate = 16000 * 2
  assert.equal(view.getUint16(32, true), 2); // blockAlign
  assert.equal(view.getUint16(34, true), 16); // 16-bit
  assert.equal(view.getUint32(40, true), samples.length * 2);
  assert.equal(wav.byteLength, 44 + samples.length * 2);
});
