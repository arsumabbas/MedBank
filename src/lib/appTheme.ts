/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type AppColorThemeId =
  | 'default'
  | 'apple-light'
  | 'apple-dark'
  | 'barbie'
  | 'blue'
  | 'grey'
  | 'emerald'
  | 'lavender'
  | 'amber';

export interface AppThemeOption {
  id: AppColorThemeId;
  label: string;
  description: string;
  primaryHex: string;
  hoverHex: string;
  bgPreviewHex: string;
  uiStyle?: 'default' | 'apple';
  forcedMode?: 'light' | 'dark';
}

export const APP_THEME_STORAGE_KEY = 'app_color_theme_v1';

export const APP_THEME_OPTIONS: AppThemeOption[] = [
  {
    id: 'default',
    label: 'Classic Navy',
    description: 'Original calm medical blue',
    primaryHex: '#324991',
    hoverHex: '#273a75',
    bgPreviewHex: '#d7ddeb',
  },
  {
    id: 'apple-light',
    label: 'Apple Light',
    description: 'Default light colors, SF Pro UI',
    primaryHex: '#324991',
    hoverHex: '#273a75',
    bgPreviewHex: '#d7ddeb',
    uiStyle: 'apple',
    forcedMode: 'light',
  },
  {
    id: 'apple-dark',
    label: 'Apple Dark',
    description: 'Default dark colors, SF Pro UI',
    primaryHex: '#213163',
    hoverHex: '#2e4282',
    bgPreviewHex: '#020617',
    uiStyle: 'apple',
    forcedMode: 'dark',
  },
  {
    id: 'barbie',
    label: 'Barbie',
    description: 'Vibrant pink & soft blush',
    primaryHex: '#db2777',
    hoverHex: '#be185d',
    bgPreviewHex: '#fce7f3',
  },
  {
    id: 'blue',
    label: 'Blue',
    description: 'Bright fresh ocean blue',
    primaryHex: '#0369a1',
    hoverHex: '#075985',
    bgPreviewHex: '#e0f2fe',
  },
  {
    id: 'grey',
    label: 'Grey',
    description: 'Minimal monochrome slate',
    primaryHex: '#475569',
    hoverHex: '#334155',
    bgPreviewHex: '#e2e8f0',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    description: 'Crisp clinical teal-green',
    primaryHex: '#059669',
    hoverHex: '#047857',
    bgPreviewHex: '#d1fae5',
  },
  {
    id: 'lavender',
    label: 'Lavender',
    description: 'Modern soft royal purple',
    primaryHex: '#7c3aed',
    hoverHex: '#6d28d9',
    bgPreviewHex: '#ede9fe',
  },
  {
    id: 'amber',
    label: 'Warm Amber',
    description: 'Gentle golden study tone',
    primaryHex: '#d97706',
    hoverHex: '#b45309',
    bgPreviewHex: '#fef3c7',
  },
];

const VALID_THEMES = new Set<AppColorThemeId>(APP_THEME_OPTIONS.map((t) => t.id));

export function isAppleTheme(theme: AppColorThemeId): boolean {
  return theme === 'apple-light' || theme === 'apple-dark';
}

export function getStoredAppTheme(): AppColorThemeId {
  if (typeof window === 'undefined') return 'default';
  try {
    const raw = window.localStorage.getItem(APP_THEME_STORAGE_KEY) as AppColorThemeId | null;
    if (raw && VALID_THEMES.has(raw)) return raw;
  } catch {
    // ignore storage errors
  }
  return 'default';
}

export function applyAppTheme(theme: AppColorThemeId): void {
  if (typeof document === 'undefined') return;
  const safeTheme: AppColorThemeId = VALID_THEMES.has(theme) ? theme : 'default';
  const root = document.documentElement;
  root.setAttribute('data-app-theme', safeTheme);

  if (isAppleTheme(safeTheme)) {
    root.setAttribute('data-ui-style', 'apple');
    root.removeAttribute('data-palette-override');
    const shouldBeDark = safeTheme === 'apple-dark';
    root.classList.toggle('dark', shouldBeDark);
    try {
      window.localStorage.setItem('coursology_theme', shouldBeDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  } else {
    root.removeAttribute('data-ui-style');
    if (safeTheme === 'default') {
      root.removeAttribute('data-palette-override');
    } else {
      root.setAttribute('data-palette-override', 'true');
    }
  }

  try {
    window.localStorage.setItem(APP_THEME_STORAGE_KEY, safeTheme);
  } catch {
    // ignore storage errors
  }
}
