/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type AppFontId =
  | 'arial-greek'
  | 'inter'
  | 'sf-pro'
  | 'source-sans'
  | 'roboto'
  | 'open-sans';

export interface AppFontOption {
  id: AppFontId;
  label: string;
  previewClass: string;
  googleFontQuery?: string;
}

export const APP_FONT_STORAGE_KEY = 'qbank_app_font_family';

export const APP_FONT_OPTIONS: AppFontOption[] = [
  {
    id: 'arial-greek',
    label: 'Arial Greek',
    previewClass: 'font-preview-arial-greek',
  },
  {
    id: 'inter',
    label: 'Inter',
    previewClass: 'font-preview-inter',
    googleFontQuery: 'Inter:wght@400;500;600;700',
  },
  {
    id: 'sf-pro',
    label: 'SF Pro',
    previewClass: 'font-preview-sf-pro',
  },
  {
    id: 'source-sans',
    label: 'Source Sans',
    previewClass: 'font-preview-source-sans',
    googleFontQuery: 'Source+Sans+3:wght@400;500;600;700',
  },
  {
    id: 'roboto',
    label: 'Roboto',
    previewClass: 'font-preview-roboto',
    googleFontQuery: 'Roboto:wght@400;500;700',
  },
  {
    id: 'open-sans',
    label: 'Open Sans',
    previewClass: 'font-preview-open-sans',
    googleFontQuery: 'Open+Sans:wght@400;500;600;700',
  },
];

const DEFAULT_FONT_ID: AppFontId = 'arial-greek';

const VALID_FONT_IDS = new Set<AppFontId>(APP_FONT_OPTIONS.map((opt) => opt.id));

function ensureGoogleFontLoaded(option: AppFontOption): void {
  if (typeof document === 'undefined' || !option.googleFontQuery) return;
  const linkId = `app-font-stylesheet-${option.id}`;
  if (document.getElementById(linkId)) return;

  const link = document.createElement('link');
  link.id = linkId;
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${option.googleFontQuery}&display=swap`;
  document.head.appendChild(link);
}

export function getStoredAppFont(): AppFontId {
  if (typeof window === 'undefined') return DEFAULT_FONT_ID;
  try {
    const raw = window.localStorage.getItem(APP_FONT_STORAGE_KEY);
    if (raw && VALID_FONT_IDS.has(raw as AppFontId)) {
      return raw as AppFontId;
    }
  } catch {
    // ignore storage access issues
  }
  return DEFAULT_FONT_ID;
}

export function preloadAppFontPreviews(): void {
  if (typeof document === 'undefined') return;
  APP_FONT_OPTIONS.forEach((option) => {
    ensureGoogleFontLoaded(option);
  });
}

export function applyAppFont(fontId: AppFontId): void {
  if (typeof document === 'undefined') return;
  const option =
    APP_FONT_OPTIONS.find((opt) => opt.id === fontId) || APP_FONT_OPTIONS[0];

  ensureGoogleFontLoaded(option);
  document.documentElement.setAttribute('data-app-font', option.id);

  try {
    window.localStorage.setItem(APP_FONT_STORAGE_KEY, option.id);
  } catch {
    // ignore storage access issues
  }
}
