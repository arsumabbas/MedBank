/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { FlashcardAudioPreset } from '../types';

export const AUDIO_PRESET_LABELS: Record<
  FlashcardAudioPreset,
  { label: string; category: string; durationSec: number }
> = {
  'as-murmur': {
    label: 'Systolic Ejection Murmur (Sample)',
    category: 'Cardiac Auscultation',
    durationSec: 6.4,
  },
  'mr-holosystolic': {
    label: 'Holosystolic Blowing Murmur (Sample)',
    category: 'Cardiac Auscultation',
    durationSec: 6.4,
  },
  's3-gallop': {
    label: 'Ventricular Gallop Rhythm (Sample)',
    category: 'Cardiac Auscultation',
    durationSec: 6.4,
  },
  'afib-rhythm': {
    label: 'Irregularly Irregular Rhythm (Sample)',
    category: 'Cardiac Auscultation',
    durationSec: 6.4,
  },
  wheeze: {
    label: 'Expiratory Wheezing (Sample)',
    category: 'Lung Auscultation',
    durationSec: 6.4,
  },
  stridor: {
    label: 'Inspiratory Stridor (Sample)',
    category: 'Lung Auscultation',
    durationSec: 6.4,
  },
};

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function scheduleThump(
  ctx: AudioContext,
  master: GainNode,
  time: number,
  freqStart: number,
  freqEnd: number,
  gainPeak: number,
  duration = 0.09
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freqStart, time);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), time + duration);

  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(gainPeak, time + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

  osc.connect(gain);
  gain.connect(master);
  osc.start(time);
  osc.stop(time + duration + 0.02);
}

function scheduleNoiseBurst(
  ctx: AudioContext,
  noiseBuffer: AudioBuffer,
  master: GainNode,
  time: number,
  duration: number,
  centerFreq: number,
  q: number,
  gainPeak: number,
  shape: 'diamond' | 'plateau' | 'breath'
) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(centerFreq, time);
  filter.Q.setValueAtTime(q, time);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  if (shape === 'diamond') {
    gain.gain.linearRampToValueAtTime(gainPeak, time + duration * 0.45);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
  } else if (shape === 'plateau') {
    gain.gain.linearRampToValueAtTime(gainPeak, time + 0.025);
    gain.gain.setValueAtTime(gainPeak * 0.92, time + Math.max(0.04, duration - 0.03));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
  } else {
    gain.gain.linearRampToValueAtTime(gainPeak, time + duration * 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
  }

  src.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  src.start(time);
  src.stop(time + duration + 0.04);
}

export interface SynthPlaybackHandle {
  stop: () => void;
}

/**
 * Plays a clean, offline-capable Web Audio synthesis of classic cardiac or lung sounds
 * so audio flashcards work reliably on every browser and device without external MP3 links.
 */
export function playMedicalAudioPreset(
  preset: FlashcardAudioPreset,
  callbacks?: {
    onProgress?: (progress: number, elapsedSec: number) => void;
    onEnded?: () => void;
  }
): SynthPlaybackHandle {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  const master = ctx.createGain();
  master.gain.value = 0.85;
  master.connect(ctx.destination);

  const meta = AUDIO_PRESET_LABELS[preset];
  const durationSec = meta.durationSec;
  const startTime = ctx.currentTime + 0.05;
  const noise = createNoiseBuffer(ctx, durationSec + 0.5);

  if (preset === 'as-murmur') {
    // ~75 bpm: S1 -> diamond crescendo-decrescendo systolic ejection murmur -> S2
    const beat = 0.8;
    for (let t = 0; t + beat <= durationSec + 0.1; t += beat) {
      const b = startTime + t;
      scheduleThump(ctx, master, b, 92, 42, 0.72, 0.09); // S1
      scheduleNoiseBurst(ctx, noise, master, b + 0.06, 0.22, 340, 2.1, 0.34, 'diamond');
      scheduleThump(ctx, master, b + 0.32, 118, 52, 0.42, 0.07); // soft/diminished A2
    }
  } else if (preset === 'mr-holosystolic') {
    // ~75 bpm: S1 -> flat blowing holosystolic murmur spanning S1 to S2
    const beat = 0.8;
    for (let t = 0; t + beat <= durationSec + 0.1; t += beat) {
      const b = startTime + t;
      scheduleThump(ctx, master, b, 86, 40, 0.55, 0.08);
      scheduleNoiseBurst(ctx, noise, master, b + 0.03, 0.28, 460, 1.8, 0.3, 'plateau');
      scheduleThump(ctx, master, b + 0.32, 122, 54, 0.55, 0.07);
    }
  } else if (preset === 's3-gallop') {
    // ~75 bpm: Lub-dub-ta (S1 - S2 - low-pitched S3 shortly after S2)
    const beat = 0.8;
    for (let t = 0; t + beat <= durationSec + 0.1; t += beat) {
      const b = startTime + t;
      scheduleThump(ctx, master, b, 95, 44, 0.75, 0.09); // S1
      scheduleThump(ctx, master, b + 0.29, 126, 56, 0.65, 0.075); // S2
      scheduleThump(ctx, master, b + 0.43, 68, 30, 0.56, 0.11); // S3 gallop
    }
  } else if (preset === 'afib-rhythm') {
    // Irregularly irregular intervals with varying S1 loudness
    const offsets = [0, 0.46, 0.84, 1.54, 1.98, 2.52, 3.3, 3.74, 4.18, 4.86, 5.4, 5.95];
    for (let i = 0; i < offsets.length; i++) {
      const b = startTime + offsets[i];
      const amp = i % 3 === 0 ? 0.82 : i % 2 === 0 ? 0.62 : 0.72;
      scheduleThump(ctx, master, b, 96, 42, amp, 0.085);
      scheduleThump(ctx, master, b + 0.24, 124, 56, amp * 0.76, 0.07);
    }
  } else if (preset === 'wheeze') {
    // 2 breath cycles: soft inspiration + prolonged musical high-pitched expiratory wheeze
    for (let c = 0; c < 2; c++) {
      const b = startTime + c * 3.1;
      scheduleNoiseBurst(ctx, noise, master, b, 0.85, 580, 1.2, 0.12, 'breath');
      const freqs = [430, 565, 690];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(f, b + 0.95);
        osc.frequency.linearRampToValueAtTime(f - 32, b + 2.65);
        g.gain.setValueAtTime(0.0001, b + 0.95);
        g.gain.linearRampToValueAtTime(0.095 - idx * 0.018, b + 1.25);
        g.gain.exponentialRampToValueAtTime(0.0001, b + 2.75);
        osc.connect(g);
        g.connect(master);
        osc.start(b + 0.95);
        osc.stop(b + 2.8);
      });
    }
  } else if (preset === 'stridor') {
    // 2 cycles: loud harsh monophonic inspiratory stridor
    for (let c = 0; c < 2; c++) {
      const b = startTime + c * 3.1;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      const lp = ctx.createBiquadFilter();
      lp.type = 'bandpass';
      lp.frequency.setValueAtTime(840, b + 0.1);
      lp.Q.setValueAtTime(3.2, b + 0.1);

      osc.frequency.setValueAtTime(420, b + 0.1);
      osc.frequency.linearRampToValueAtTime(465, b + 0.7);
      osc.frequency.linearRampToValueAtTime(390, b + 1.45);
      g.gain.setValueAtTime(0.0001, b + 0.1);
      g.gain.linearRampToValueAtTime(0.24, b + 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, b + 1.5);

      osc.connect(lp);
      lp.connect(g);
      g.connect(master);
      osc.start(b + 0.1);
      osc.stop(b + 1.55);

      scheduleNoiseBurst(ctx, noise, master, b + 1.65, 1.0, 520, 1.4, 0.11, 'breath');
    }
  }

  let stopped = false;
  const rafTick = () => {
    if (stopped) return;
    const elapsed = Math.max(0, ctx.currentTime - startTime);
    const ratio = Math.min(1, elapsed / durationSec);
    callbacks?.onProgress?.(ratio, Math.min(elapsed, durationSec));
    if (elapsed >= durationSec) {
      stop();
      callbacks?.onEnded?.();
      return;
    }
    rafId = window.requestAnimationFrame(rafTick);
  };
  let rafId = window.requestAnimationFrame(rafTick);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.cancelAnimationFrame(rafId);
    try {
      ctx.close();
    } catch {
      // ignore close errors
    }
  };

  return { stop };
}
