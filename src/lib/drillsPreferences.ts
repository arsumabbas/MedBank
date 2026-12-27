/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type DrillThemeId =
  | 'modern'
  | 'blackberry'
  | 'blackberry-amber'
  | 'pixel'
  | 'paper'
  | 'high-contrast';

export type DrillFontSize = 'sm' | 'md' | 'lg' | 'xl';
export type DrillFontStyle =
  | 'theme'
  | 'inter'
  | 'arial-greek'
  | 'roboto'
  | 'blackberry'
  | 'apple-ui'
  | 'mono'
  | 'dyslexia';
export type DrillLineSpacing = 'tight' | 'normal' | 'relaxed' | 'loose';
export type DrillLetterSpacing = 'tight' | 'normal' | 'wide' | 'wider';
export type DrillFontWeight = 'normal' | 'medium' | 'semibold';
export type DrillTimerDefault = 'timed' | 'calm';

export interface DrillsPreferences {
  theme: DrillThemeId;
  fontSize: DrillFontSize;
  fontStyle: DrillFontStyle;
  lineSpacing: DrillLineSpacing;
  letterSpacing: DrillLetterSpacing;
  fontWeight: DrillFontWeight;
  highContrast: boolean;
  reduceMotion: boolean;
  soundEnabled: boolean;
  autoAdvance: boolean;
  showHints: boolean;
  timerDefault: DrillTimerDefault;
  largeTargets: boolean;
  leftHandedControls: boolean;
}

export const DEFAULT_DRILLS_PREFERENCES: DrillsPreferences = {
  theme: 'modern',
  fontSize: 'lg',
  fontStyle: 'inter',
  lineSpacing: 'relaxed',
  letterSpacing: 'normal',
  fontWeight: 'medium',
  highContrast: false,
  reduceMotion: false,
  soundEnabled: true,
  autoAdvance: false,
  showHints: true,
  timerDefault: 'timed',
  largeTargets: false,
  leftHandedControls: false,
};

export interface DrillThemeMeta {
  id: DrillThemeId;
  name: string;
  tagline: string;
  swatchBg: string;
  swatchCard: string;
  swatchAccent: string;
  swatchText: string;
  swatchDarkBg: string;
  swatchDarkAccent: string;
  swatchDarkText: string;
}

export const DRILL_THEMES: DrillThemeMeta[] = [
  {
    id: 'modern',
    name: 'Clean Slate',
    tagline: 'App native light & dark',
    swatchBg: '#F3F4F6',
    swatchCard: '#FFFFFF',
    swatchAccent: '#324991',
    swatchText: '#0F172A',
    swatchDarkBg: '#131822',
    swatchDarkAccent: '#5E8ED4',
    swatchDarkText: '#F1F5F9',
  },
  {
    id: 'blackberry',
    name: 'BlackBerry',
    tagline: 'Crisp BB typography & steel tint',
    swatchBg: '#EEF2F7',
    swatchCard: '#F8FAFC',
    swatchAccent: '#1E4E8C',
    swatchText: '#0F172A',
    swatchDarkBg: '#151B24',
    swatchDarkAccent: '#5AA2EC',
    swatchDarkText: '#F1F5F9',
  },
  {
    id: 'blackberry-amber',
    name: 'Warm Amber',
    tagline: 'Soft sunlit ivory & ochre',
    swatchBg: '#FBF3E0',
    swatchCard: '#FFFDF7',
    swatchAccent: '#A66314',
    swatchText: '#2E200C',
    swatchDarkBg: '#1B160F',
    swatchDarkAccent: '#E6A949',
    swatchDarkText: '#FAE8C8',
  },
  {
    id: 'pixel',
    name: 'Sage LCD',
    tagline: 'Calm retro green-cream matrix',
    swatchBg: '#E6EDDA',
    swatchCard: '#F2F6EA',
    swatchAccent: '#2D5930',
    swatchText: '#172B19',
    swatchDarkBg: '#141B15',
    swatchDarkAccent: '#6BAE68',
    swatchDarkText: '#E3F0D9',
  },
  {
    id: 'paper',
    name: 'Warm Paper',
    tagline: 'Editorial low-glare reading tint',
    swatchBg: '#F3ECE0',
    swatchCard: '#FCF9F2',
    swatchAccent: '#7A4E2D',
    swatchText: '#231C16',
    swatchDarkBg: '#1A1714',
    swatchDarkAccent: '#C9956C',
    swatchDarkText: '#F2EADF',
  },
  {
    id: 'high-contrast',
    name: 'High Contrast',
    tagline: 'WCAG AAA ultra-clear outlines',
    swatchBg: '#FFFFFF',
    swatchCard: '#FFFFFF',
    swatchAccent: '#003B99',
    swatchText: '#000000',
    swatchDarkBg: '#09090B',
    swatchDarkAccent: '#FACC15',
    swatchDarkText: '#FFFFFF',
  },
];

export const DRILL_FONTS: Array<{
  id: DrillFontStyle;
  label: string;
  preview: string;
}> = [
  { id: 'theme', label: 'Theme Default', preview: 'Inter on Clean Slate' },
  { id: 'inter', label: 'Inter', preview: 'Modern crisp UI (Default)' },
  { id: 'arial-greek', label: 'Prometric', preview: 'Clean exam standard' },
  { id: 'roboto', label: 'Roboto', preview: 'Balanced Android sans' },
  { id: 'blackberry', label: 'BlackBerry', preview: 'Classic BBAlpha sans' },
  { id: 'apple-ui', label: 'Apple UI', preview: 'SF Pro system style' },
  { id: 'dyslexia', label: 'Hyperlegible', preview: 'Low-vision optimized' },
  { id: 'mono', label: 'IBM Plex Mono', preview: 'Fixed-width precision' },
];

const STORAGE_KEY_PREFS = 'stepflow_drills_prefs_v1';

export function loadDrillsPreferences(): DrillsPreferences {
  if (typeof window === 'undefined') return DEFAULT_DRILLS_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PREFS);
    if (!raw) return DEFAULT_DRILLS_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<DrillsPreferences>;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_DRILLS_PREFERENCES;
    return {
      ...DEFAULT_DRILLS_PREFERENCES,
      ...parsed,
    };
  } catch {
    return DEFAULT_DRILLS_PREFERENCES;
  }
}

export function saveDrillsPreferences(prefs: DrillsPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY_PREFS, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

/* Lightweight Web Audio retro tactile SFX (no external files) */
let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return null;
    if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export type DrillSoundKind = 'correct' | 'wrong' | 'pop' | 'tap' | 'complete';

export function playDrillSound(kind: DrillSoundKind, enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === 'correct') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.09);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.start(now);
      osc.stop(now + 0.17);
    } else if (kind === 'wrong') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(195, now);
      osc.frequency.exponentialRampToValueAtTime(138, now + 0.13);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.start(now);
      osc.stop(now + 0.17);
    } else if (kind === 'pop') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(920, now + 0.07);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.start(now);
      osc.stop(now + 0.11);
    } else if (kind === 'complete') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.08);
      osc.frequency.setValueAtTime(783.99, now + 0.16);
      gain.gain.setValueAtTime(0.085, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.start(now);
      osc.stop(now + 0.35);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(340, now);
      gain.gain.setValueAtTime(0.035, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.start(now);
      osc.stop(now + 0.05);
    }
  } catch {
    // ignore audio playback failures
  }
}
