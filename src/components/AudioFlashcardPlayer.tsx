/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2 } from 'lucide-react';
import type { FlashcardAudioPreset } from '../types';
import {
  AUDIO_PRESET_LABELS,
  playMedicalAudioPreset,
  type SynthPlaybackHandle,
} from '../lib/medicalAudioSynth';
import { useResolvedMediaUrl } from '../lib/useResolvedMediaUrl';

interface AudioFlashcardPlayerProps {
  audioUrl?: string;
  audioPreset?: FlashcardAudioPreset;
  label?: string;
  compact?: boolean;
}

const WAVE_BARS = [
  28, 48, 36, 72, 90, 52, 34, 66, 84, 46, 30, 60, 96, 58, 38, 76, 88, 44, 32, 68, 54, 40,
];

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export const AudioFlashcardPlayer: React.FC<AudioFlashcardPlayerProps> = ({
  audioUrl,
  audioPreset,
  label,
  compact = false,
}) => {
  const resolvedAudioUrl = useResolvedMediaUrl(audioUrl);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(
    audioPreset ? AUDIO_PRESET_LABELS[audioPreset].durationSec : 0
  );

  const synthRef = useRef<SynthPlaybackHandle | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  const stopAll = () => {
    if (synthRef.current) {
      synthRef.current.stop();
      synthRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
    setIsPlaying(false);
  };

  useEffect(() => {
    stopAll();
    setProgress(0);
    setElapsed(0);
    setDuration(audioPreset ? AUDIO_PRESET_LABELS[audioPreset].durationSec : 0);
    return () => {
      if (synthRef.current) {
        synthRef.current.stop();
        synthRef.current = null;
      }
    };
  }, [resolvedAudioUrl, audioPreset]);

  const handleToggle = () => {
    if (isPlaying) {
      stopAll();
      return;
    }

    if (resolvedAudioUrl && audioElRef.current) {
      audioElRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
      return;
    }

    if (audioPreset) {
      setIsPlaying(true);
      setProgress(0);
      setElapsed(0);
      synthRef.current = playMedicalAudioPreset(audioPreset, {
        onProgress: (ratio, sec) => {
          setProgress(ratio);
          setElapsed(sec);
        },
        onEnded: () => {
          setIsPlaying(false);
          setProgress(1);
          synthRef.current = null;
        },
      });
    }
  };

  const handleReplay = () => {
    stopAll();
    setProgress(0);
    setElapsed(0);
    if (resolvedAudioUrl && audioElRef.current) {
      audioElRef.current.currentTime = 0;
      audioElRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
      return;
    }
    if (audioPreset) {
      setTimeout(() => {
        setIsPlaying(true);
        synthRef.current = playMedicalAudioPreset(audioPreset, {
          onProgress: (ratio, sec) => {
            setProgress(ratio);
            setElapsed(sec);
          },
          onEnded: () => {
            setIsPlaying(false);
            setProgress(1);
            synthRef.current = null;
          },
        });
      }, 20);
    }
  };

  const displayTitle =
    label ||
    (audioPreset ? AUDIO_PRESET_LABELS[audioPreset].category : 'Audio Clip');

  return (
    <div className={`w-full max-w-md mx-auto rounded-sm border border-[#324991]/25 dark:border-blue-400/25 bg-[#324991]/[0.04] dark:bg-slate-900 ${compact ? 'p-2.5' : 'p-3.5 sm:p-4'}`}>
      {resolvedAudioUrl && (
        <audio
          ref={audioElRef}
          src={resolvedAudioUrl}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
          onTimeUpdate={(e) => {
            const cur = e.currentTarget.currentTime;
            const dur = e.currentTarget.duration || 1;
            setElapsed(cur);
            setProgress(Math.min(1, cur / dur));
          }}
          onEnded={() => {
            setIsPlaying(false);
            setProgress(1);
          }}
          className="hidden"
        />
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleToggle}
          aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
          className={`${compact ? 'w-9 h-9' : 'w-11 h-11'} rounded-full bg-[#324991] hover:bg-[#273a75] text-white flex items-center justify-center shrink-0 shadow-xs transition-colors cursor-pointer`}
        >
          {isPlaying ? (
            <Pause className={`${compact ? 'w-4 h-4' : 'w-5 h-5'} fill-current`} />
          ) : (
            <Play className={`${compact ? 'w-4 h-4' : 'w-5 h-5'} fill-current ml-0.5`} />
          )}
        </button>

        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#324991] dark:text-blue-300 truncate">
              <Volume2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{displayTitle}</span>
            </span>
            <span className="font-mono-tabular text-slate-500 dark:text-slate-400 shrink-0">
              {formatSec(elapsed)} / {formatSec(duration)}
            </span>
          </div>

          {/* Interactive waveform progress bar */}
          <div
            className={`flex items-center gap-[3px] ${compact ? 'h-5' : 'h-7'}`}
            aria-hidden="true"
          >
            {WAVE_BARS.map((heightPct, idx) => {
              const barRatio = (idx + 1) / WAVE_BARS.length;
              const filled = progress >= barRatio;
              return (
                <div
                  key={idx}
                  style={{ height: `${heightPct}%` }}
                  className={`flex-1 rounded-full transition-colors duration-150 ${
                    filled
                      ? 'bg-[#324991] dark:bg-blue-400'
                      : 'bg-slate-300/80 dark:bg-slate-700'
                  }`}
                />
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={handleReplay}
          title="Replay"
          aria-label="Replay audio"
          className="p-2 rounded-sm text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer shrink-0"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
