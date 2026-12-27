/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type StudyThemeId =
  | 'default'
  | 'barbie'
  | 'grey'
  | 'retro'
  | 'sepia'
  | 'midnight'
  | 'sage'
  | 'ocean'
  | 'lavender'
  | 'high-contrast'
  | 'custom';

export interface StudyThemePalette {
  bg: string;
  card: string;
  text: string;
  muted: string;
  header: string;
  headerText: string;
  border: string;
  accent: string;
  accentText: string;
  isDarkSurface: boolean;
}

export interface StudyThemeDef {
  id: StudyThemeId;
  label: string;
  swatch: [string, string, string]; // [header, bg, accent/card]
  palette?: StudyThemePalette;
}

export type StudyFontId =
  | 'arial-greek'
  | 'inter'
  | 'roboto'
  | 'montserrat'
  | 'open-sans'
  | 'source-sans'
  | 'lato'
  | 'merriweather'
  | 'lora'
  | 'atkinson'
  | 'jetbrains-mono';

export interface StudyFontDef {
  id: StudyFontId;
  label: string;
  category: 'Sans' | 'Serif' | 'Accessible' | 'Mono';
  cssFamily: string;
  googleFontQuery?: string;
}

export type StudyLineSpacing = 'compact' | 'normal' | 'relaxed' | 'airy';
export type StudyContentWidth = 'focused' | 'balanced' | 'wide';
export type StudyTextAlign = 'left' | 'center';

export interface StudyAppearanceSettings {
  themeId: StudyThemeId;
  customPalette: {
    bg: string;
    card: string;
    text: string;
    header: string;
    border: string;
  };
  fontId: StudyFontId;
  lineSpacing: StudyLineSpacing;
  contentWidth: StudyContentWidth;
  textAlign: StudyTextAlign;
  warmth: number; // 0 to 40 (%)
  focusMode: boolean;
  showTimer: boolean;
  tapToFlip: boolean;
  autoReadAloud: boolean;
  speechRate: number; // 0.8 to 1.5
  showKeyboardHints: boolean;
  showReviewFeedback: boolean;
}

export const STUDY_APPEARANCE_STORAGE_KEY = 'coursology_study_appearance_v1';

export const DEFAULT_CUSTOM_PALETTE: StudyAppearanceSettings['customPalette'] = {
  bg: '#f8fafc',
  card: '#ffffff',
  text: '#0f172a',
  header: '#324991',
  border: '#cbd5e1',
};

export const DEFAULT_STUDY_APPEARANCE: StudyAppearanceSettings = {
  themeId: 'default',
  customPalette: { ...DEFAULT_CUSTOM_PALETTE },
  fontId: 'arial-greek',
  lineSpacing: 'normal',
  contentWidth: 'wide',
  textAlign: 'left',
  warmth: 0,
  focusMode: false,
  showTimer: false,
  tapToFlip: false,
  autoReadAloud: false,
  speechRate: 1.0,
  showKeyboardHints: true,
  showReviewFeedback: true,
};

export const STUDY_THEMES: StudyThemeDef[] = [
  {
    id: 'default',
    label: 'Default',
    swatch: ['#324991', '#ffffff', '#e2e8f0'],
  },
  {
    id: 'barbie',
    label: 'Barbie',
    swatch: ['#d63384', '#fff0f6', '#f7b2d4'],
    palette: {
      bg: '#fff0f6',
      card: '#ffffff',
      text: '#4a1230',
      muted: '#9d4a74',
      header: '#d63384',
      headerText: '#ffffff',
      border: '#f7c6da',
      accent: '#d63384',
      accentText: '#ffffff',
      isDarkSurface: false,
    },
  },
  {
    id: 'grey',
    label: 'Grey',
    swatch: ['#374151', '#e5e7eb', '#d1d5db'],
    palette: {
      bg: '#e5e7eb',
      card: '#f9fafb',
      text: '#111827',
      muted: '#4b5563',
      header: '#374151',
      headerText: '#f9fafb',
      border: '#cbd5e1',
      accent: '#374151',
      accentText: '#ffffff',
      isDarkSurface: false,
    },
  },
  {
    id: 'retro',
    label: 'Retro',
    swatch: ['#8b4513', '#f5ebd6', '#d8be8f'],
    palette: {
      bg: '#f5ebd6',
      card: '#fbf6ea',
      text: '#3b2b1d',
      muted: '#7a6046',
      header: '#8b4513',
      headerText: '#fdf6e3',
      border: '#dcc7a1',
      accent: '#b45309',
      accentText: '#ffffff',
      isDarkSurface: false,
    },
  },
  {
    id: 'sepia',
    label: 'Sepia',
    swatch: ['#5c4033', '#f4ecd8', '#dfd2b5'],
    palette: {
      bg: '#f4ecd8',
      card: '#faf5e8',
      text: '#3e3022',
      muted: '#75614a',
      header: '#5c4033',
      headerText: '#faf5e8',
      border: '#dfd2b5',
      accent: '#6b4c3b',
      accentText: '#ffffff',
      isDarkSurface: false,
    },
  },
  {
    id: 'sage',
    label: 'Sage',
    swatch: ['#2d5a3d', '#edf4ee', '#c7dccb'],
    palette: {
      bg: '#edf4ee',
      card: '#f8fbf8',
      text: '#1b3022',
      muted: '#4f6d59',
      header: '#2d5a3d',
      headerText: '#f8fbf8',
      border: '#c7dccb',
      accent: '#2d5a3d',
      accentText: '#ffffff',
      isDarkSurface: false,
    },
  },
  {
    id: 'ocean',
    label: 'Ocean',
    swatch: ['#0e5a6d', '#eaf4fa', '#bfe0ee'],
    palette: {
      bg: '#eaf4fa',
      card: '#f7fbfe',
      text: '#0f2d37',
      muted: '#3d6978',
      header: '#0e5a6d',
      headerText: '#f7fbfe',
      border: '#bfe0ee',
      accent: '#0e7490',
      accentText: '#ffffff',
      isDarkSurface: false,
    },
  },
  {
    id: 'lavender',
    label: 'Lavender',
    swatch: ['#5b3e96', '#f3effa', '#d9cef0'],
    palette: {
      bg: '#f3effa',
      card: '#faf8fe',
      text: '#261942',
      muted: '#65528d',
      header: '#5b3e96',
      headerText: '#ffffff',
      border: '#d9cef0',
      accent: '#6d28d9',
      accentText: '#ffffff',
      isDarkSurface: false,
    },
  },
  {
    id: 'midnight',
    label: 'Midnight',
    swatch: ['#172554', '#090d16', '#1e293b'],
    palette: {
      bg: '#090d16',
      card: '#111827',
      text: '#f1f5f9',
      muted: '#94a3b8',
      header: '#172554',
      headerText: '#f8fafc',
      border: '#1e293b',
      accent: '#2563eb',
      accentText: '#ffffff',
      isDarkSurface: true,
    },
  },
  {
    id: 'high-contrast',
    label: 'Contrast',
    swatch: ['#111111', '#000000', '#ffd43b'],
    palette: {
      bg: '#000000',
      card: '#0a0a0a',
      text: '#ffffff',
      muted: '#fde047',
      header: '#111111',
      headerText: '#ffd43b',
      border: '#ffd43b',
      accent: '#ffd43b',
      accentText: '#000000',
      isDarkSurface: true,
    },
  },
  {
    id: 'custom',
    label: 'Custom',
    swatch: ['#ec4899', '#8b5cf6', '#06b6d4'],
  },
];

export const STUDY_FONTS: StudyFontDef[] = [
  {
    id: 'arial-greek',
    label: 'Prometric (Default)',
    category: 'Sans',
    cssFamily: '"Arial Greek", Arial, Helvetica, sans-serif',
  },
  {
    id: 'inter',
    label: 'Inter',
    category: 'Sans',
    cssFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    googleFontQuery: 'Inter:wght@400;500;600;700',
  },
  {
    id: 'roboto',
    label: 'Roboto',
    category: 'Sans',
    cssFamily: '"Roboto", "Segoe UI", Arial, sans-serif',
    googleFontQuery: 'Roboto:wght@400;500;700',
  },
  {
    id: 'montserrat',
    label: 'Montserrat',
    category: 'Sans',
    cssFamily: '"Montserrat", "Segoe UI", Arial, sans-serif',
    googleFontQuery: 'Montserrat:wght@400;500;600;700',
  },
  {
    id: 'open-sans',
    label: 'Open Sans',
    category: 'Sans',
    cssFamily: '"Open Sans", "Segoe UI", Arial, sans-serif',
    googleFontQuery: 'Open+Sans:wght@400;500;600;700',
  },
  {
    id: 'source-sans',
    label: 'Source Sans 3',
    category: 'Sans',
    cssFamily: '"Source Sans 3", "Segoe UI", Arial, sans-serif',
    googleFontQuery: 'Source+Sans+3:wght@400;500;600;700',
  },
  {
    id: 'lato',
    label: 'Lato',
    category: 'Sans',
    cssFamily: '"Lato", "Segoe UI", Arial, sans-serif',
    googleFontQuery: 'Lato:wght@400;700',
  },
  {
    id: 'atkinson',
    label: 'Atkinson Hyperlegible',
    category: 'Accessible',
    cssFamily: '"Atkinson Hyperlegible", Arial, sans-serif',
    googleFontQuery: 'Atkinson+Hyperlegible:wght@400;700',
  },
  {
    id: 'merriweather',
    label: 'Merriweather',
    category: 'Serif',
    cssFamily: '"Merriweather", Georgia, serif',
    googleFontQuery: 'Merriweather:wght@400;700',
  },
  {
    id: 'lora',
    label: 'Lora',
    category: 'Serif',
    cssFamily: '"Lora", Georgia, serif',
    googleFontQuery: 'Lora:wght@400;500;600;700',
  },
  {
    id: 'jetbrains-mono',
    label: 'JetBrains Mono',
    category: 'Mono',
    cssFamily: '"JetBrains Mono", ui-monospace, monospace',
    googleFontQuery: 'JetBrains+Mono:wght@400;500;600;700',
  },
];

export const LINE_SPACING_CSS: Record<StudyLineSpacing, string> = {
  compact: '1.45',
  normal: '1.65',
  relaxed: '1.85',
  airy: '2.05',
};

export const CONTENT_WIDTH_CLASS: Record<StudyContentWidth, string> = {
  focused: 'max-w-[780px]',
  balanced: 'max-w-[1140px]',
  wide: 'max-w-[1600px]',
};

function isColorDark(hex: string): boolean {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return false;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.5;
}

export function resolveStudyPalette(
  settings: StudyAppearanceSettings
): StudyThemePalette | null {
  if (settings.themeId === 'default') return null;
  if (settings.themeId === 'custom') {
    const c = settings.customPalette;
    const darkSurface = isColorDark(c.card || c.bg);
    const darkHeader = isColorDark(c.header);
    return {
      bg: c.bg,
      card: c.card,
      text: c.text,
      muted: darkSurface ? '#cbd5e1' : '#475569',
      header: c.header,
      headerText: darkHeader ? '#ffffff' : '#0f172a',
      border: c.border,
      accent: c.header,
      accentText: darkHeader ? '#ffffff' : '#0f172a',
      isDarkSurface: darkSurface,
    };
  }
  const found = STUDY_THEMES.find((t) => t.id === settings.themeId);
  return found?.palette || null;
}

export function loadStudyFont(fontId: StudyFontId): void {
  if (typeof document === 'undefined') return;
  const def = STUDY_FONTS.find((f) => f.id === fontId);
  if (!def || !def.googleFontQuery) return;
  const id = `study-font-link-${def.id}`;
  if (document.getElementById(id)) return;
  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${def.googleFontQuery}&display=swap`;
  document.head.appendChild(link);
}

export function loadStoredStudyAppearance(): StudyAppearanceSettings {
  if (typeof window === 'undefined') return DEFAULT_STUDY_APPEARANCE;
  try {
    const raw = window.localStorage.getItem(STUDY_APPEARANCE_STORAGE_KEY);
    if (!raw) return DEFAULT_STUDY_APPEARANCE;
    const parsed = JSON.parse(raw) as Partial<StudyAppearanceSettings>;
    return {
      ...DEFAULT_STUDY_APPEARANCE,
      ...parsed,
      customPalette: {
        ...DEFAULT_CUSTOM_PALETTE,
        ...(parsed.customPalette || {}),
      },
      warmth:
        typeof parsed.warmth === 'number'
          ? Math.max(0, Math.min(40, parsed.warmth))
          : 0,
      speechRate:
        typeof parsed.speechRate === 'number'
          ? Math.max(0.75, Math.min(1.75, parsed.speechRate))
          : 1.0,
      showReviewFeedback:
        typeof parsed.showReviewFeedback === 'boolean'
          ? parsed.showReviewFeedback
          : true,
    };
  } catch {
    return DEFAULT_STUDY_APPEARANCE;
  }
}

export function saveStudyAppearance(settings: StudyAppearanceSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STUDY_APPEARANCE_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function speakFlashcardText(
  text: string,
  rate = 1.0,
  options?: { revealCloze?: boolean }
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    window.speechSynthesis.cancel();
    const revealCloze = Boolean(options?.revealCloze);
    const cleaned = text
      .replace(/\{\{c\d+::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g, (_match, answer: string, hint?: string) => {
        if (revealCloze) return answer;
        const trimmedHint = (hint || '').trim();
        return trimmedHint ? `blank, ${trimmedHint}` : 'blank';
      })
      .replace(/<[^>]+>/g, ' ')
      .replace(/[*_`~#>]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return false;
    const utter = new SpeechSynthesisUtterance(cleaned);
    utter.rate = Math.max(0.75, Math.min(1.75, rate));
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export function stopSpeakingFlashcard(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}
