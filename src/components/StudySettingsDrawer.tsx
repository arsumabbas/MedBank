/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  Check,
  Clock,
  EyeOff,
  Info,
  Keyboard,
  Maximize2,
  Minimize2,
  Moon,
  Palette,
  Pencil,
  Plus,
  Redo2,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Type,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  DEFAULT_CUSTOM_PALETTE,
  DEFAULT_STUDY_APPEARANCE,
  STUDY_FONTS,
  STUDY_THEMES,
  loadStudyFont,
  type StudyAppearanceSettings,
  type StudyContentWidth,
  type StudyLineSpacing,
} from '../lib/studyAppearance';
import type { QuestionCardFontSize } from './QuestionFlashcardView';

interface StudySettingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  settings: StudyAppearanceSettings;
  onChangeSettings: (next: StudyAppearanceSettings) => void;
  cardFontSize: QuestionCardFontSize;
  onChangeFontSize: (sz: QuestionCardFontSize) => void;
  deckName: string;
  canUndo: boolean;
  canRedo: boolean;
  hasActiveCard: boolean;
  isSpeaking: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onEditCard: () => void;
  onToggleCardInfo: () => void;
  onAddCard: () => void;
  onReadAloud: () => void;
  onStopSpeaking: () => void;
  isDark?: boolean;
  onToggleTheme?: () => void;
}

const FONT_SIZE_ITEMS: Array<{ id: QuestionCardFontSize; label: string }> = [
  { id: 'sm', label: '90%' },
  { id: 'md', label: '100%' },
  { id: 'lg', label: '115%' },
  { id: 'xl', label: '130%' },
];

const LINE_SPACING_ITEMS: Array<{ id: StudyLineSpacing; label: string }> = [
  { id: 'compact', label: 'Tight' },
  { id: 'normal', label: 'Normal' },
  { id: 'relaxed', label: 'Relaxed' },
  { id: 'airy', label: 'Airy' },
];

const CONTENT_WIDTH_ITEMS: Array<{ id: StudyContentWidth; label: string }> = [
  { id: 'focused', label: 'Focused' },
  { id: 'balanced', label: 'Medium' },
  { id: 'wide', label: 'Wide' },
];

const CUSTOM_COLOR_FIELDS: Array<{
  key: keyof StudyAppearanceSettings['customPalette'];
  label: string;
}> = [
  { key: 'header', label: 'Header & Accent' },
  { key: 'bg', label: 'Background' },
  { key: 'card', label: 'Card Surface' },
  { key: 'text', label: 'Text' },
  { key: 'border', label: 'Borders' },
];

export const StudySettingsDrawer: React.FC<StudySettingsDrawerProps> = ({
  isOpen,
  onClose,
  settings,
  onChangeSettings,
  cardFontSize,
  onChangeFontSize,
  deckName,
  canUndo,
  canRedo,
  hasActiveCard,
  isSpeaking,
  onUndo,
  onRedo,
  onEditCard,
  onToggleCardInfo,
  onAddCard,
  onReadAloud,
  onStopSpeaking,
  isDark,
  onToggleTheme,
}) => {
  const [tab, setTab] = useState<'themes' | 'reading' | 'tools'>('themes');
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    // Preload font previews so every font name renders in its own typeface
    STUDY_FONTS.forEach((f) => loadStudyFont(f.id));
  }, [isOpen]);

  useEffect(() => {
    const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);

  if (!isOpen) return null;

  const update = (patch: Partial<StudyAppearanceSettings>) => {
    onChangeSettings({ ...settings, ...patch });
  };

  const updateCustomColor = (
    key: keyof StudyAppearanceSettings['customPalette'],
    value: string
  ) => {
    onChangeSettings({
      ...settings,
      themeId: 'custom',
      customPalette: {
        ...settings.customPalette,
        [key]: value,
      },
    });
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen?.();
      }
    } catch {
      // ignore if fullscreen blocked by browser/iframe
    }
  };

  const ToggleRow: React.FC<{
    label: string;
    desc: string;
    checked: boolean;
    onToggle: () => void;
    icon: React.ReactNode;
  }> = ({ label, desc, checked, onToggle, icon }) => (
    <button
      type="button"
      onClick={onToggle}
      className="w-full flex items-center justify-between gap-3 p-3 rounded-sm border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer text-left"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <span className="mt-0.5 text-slate-500 dark:text-slate-400 shrink-0">{icon}</span>
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 leading-snug">
            {label}
          </div>
          <div className="text-[11.5px] text-slate-500 dark:text-slate-400 leading-snug">
            {desc}
          </div>
        </div>
      </div>
      <span
        aria-hidden="true"
        className={`relative w-10 h-5.5 rounded-full transition-colors shrink-0 ${
          checked ? 'bg-[#324991]' : 'bg-slate-300 dark:bg-slate-700'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[140] bg-black/50 backdrop-blur-[1.5px] flex justify-end font-arial-greek antialiased"
      role="dialog"
      aria-modal="true"
      aria-label="Study menu & display settings"
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[390px] h-full bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Drawer Header */}
        <header className="px-4 py-3.5 bg-[#324991] dark:bg-[#213163] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-[15.5px] font-bold tracking-tight">Study Menu</h2>
            <p className="text-[11.5px] text-white/75 truncate">{deckName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="w-8 h-8 rounded-sm hover:bg-white/15 inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* Segmented 3-Tab Switcher */}
        <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 shrink-0">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-sm bg-slate-200/70 dark:bg-slate-800">
            {(
              [
                { id: 'themes', label: 'Themes', icon: <Palette className="w-3.5 h-3.5" /> },
                { id: 'reading', label: 'Reading', icon: <Type className="w-3.5 h-3.5" /> },
                { id: 'tools', label: 'Tools', icon: <SlidersHorizontal className="w-3.5 h-3.5" /> },
              ] as const
            ).map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`h-8 rounded-sm text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#324991] text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* ==================== TAB 1: THEMES ==================== */}
          {tab === 'themes' && (
            <>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Built-in Themes
                  </span>
                  {settings.themeId !== 'default' && (
                    <button
                      type="button"
                      onClick={() => update({ themeId: 'default' })}
                      className="text-[11.5px] font-semibold text-[#324991] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Use Default
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {STUDY_THEMES.map((theme) => {
                    const active = settings.themeId === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => update({ themeId: theme.id })}
                        className={`p-2.5 rounded-sm border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                          active
                            ? 'border-[#324991] ring-2 ring-[#324991]/25 bg-[#324991]/5 dark:bg-blue-500/10'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="w-8 h-8 rounded-sm border border-black/15 overflow-hidden shrink-0 flex flex-col"
                        >
                          <span className="h-2.5 w-full" style={{ backgroundColor: theme.swatch[0] }} />
                          <span className="flex-1 w-full flex">
                            <span className="w-1/2 h-full" style={{ backgroundColor: theme.swatch[1] }} />
                            <span className="w-1/2 h-full" style={{ backgroundColor: theme.swatch[2] }} />
                          </span>
                        </span>
                        <span className="flex-1 min-w-0 text-[13px] font-semibold truncate">
                          {theme.label}
                        </span>
                        {active && (
                          <Check className="w-4 h-4 text-[#324991] dark:text-blue-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Theme Color Pickers */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Custom Colors
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        themeId: 'custom',
                        customPalette: { ...DEFAULT_CUSTOM_PALETTE },
                      })
                    }
                    className="text-[11.5px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Reset Colors
                  </button>
                </div>

                {/* Live Mini Preview */}
                <div
                  className="rounded-sm border overflow-hidden shadow-2xs"
                  style={{
                    borderColor: settings.customPalette.border,
                    backgroundColor: settings.customPalette.bg,
                  }}
                >
                  <div
                    className="px-3 py-1.5 text-[11px] font-bold"
                    style={{
                      backgroundColor: settings.customPalette.header,
                      color: '#ffffff',
                    }}
                  >
                    Live Preview Header
                  </div>
                  <div className="p-2.5">
                    <div
                      className="rounded-sm border px-3 py-2 text-xs font-medium"
                      style={{
                        backgroundColor: settings.customPalette.card,
                        color: settings.customPalette.text,
                        borderColor: settings.customPalette.border,
                      }}
                    >
                      Flashcard text will appear like this.
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  {CUSTOM_COLOR_FIELDS.map(({ key, label }) => {
                    const value = settings.customPalette[key];
                    return (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-sm border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900"
                      >
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          {label}
                        </span>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={value}
                            onChange={(e) => updateCustomColor(key, e.target.value)}
                            aria-label={`${label} hex value`}
                            className="w-[82px] h-7 px-2 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono uppercase"
                          />
                          <input
                            type="color"
                            value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : '#324991'}
                            onChange={(e) => updateCustomColor(key, e.target.value)}
                            aria-label={`Pick ${label} color`}
                            className="w-8 h-7 p-0.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white cursor-pointer"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Night Comfort / Warmth Filter */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 text-[11px]">
                    Warm Eye Comfort Filter
                  </span>
                  <span className="font-mono-tabular font-semibold text-amber-600 dark:text-amber-400">
                    {settings.warmth}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={40}
                  step={2}
                  value={settings.warmth}
                  onChange={(e) => update({ warmth: Number(e.target.value) })}
                  className="w-full accent-amber-500 cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Off</span>
                  <span>Gentle amber tint for late-night study</span>
                </div>
              </div>
            </>
          )}

          {/* ==================== TAB 2: READING & FONTS ==================== */}
          {tab === 'reading' && (
            <>
              {/* Text Size */}
              <div className="space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Text Size
                </span>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-sm bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  {FONT_SIZE_ITEMS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onChangeFontSize(item.id)}
                      className={`h-9 rounded-sm text-xs font-semibold transition-colors cursor-pointer ${
                        cardFontSize === item.id
                          ? 'bg-[#324991] text-white shadow-2xs'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Line Spacing */}
              <div className="space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Line Spacing
                </span>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-sm bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  {LINE_SPACING_ITEMS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => update({ lineSpacing: item.id })}
                      className={`h-9 rounded-sm text-xs font-semibold transition-colors cursor-pointer ${
                        settings.lineSpacing === item.id
                          ? 'bg-[#324991] text-white shadow-2xs'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Content Width & Alignment */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Reading Width
                  </span>
                  <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded-sm bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    {CONTENT_WIDTH_ITEMS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => update({ contentWidth: item.id })}
                        className={`h-8 rounded-sm text-[11px] font-semibold cursor-pointer ${
                          settings.contentWidth === item.id
                            ? 'bg-[#324991] text-white'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Alignment
                  </span>
                  <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-sm bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => update({ textAlign: 'left' })}
                      className={`h-8 rounded-sm text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                        settings.textAlign === 'left'
                          ? 'bg-[#324991] text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <AlignLeft className="w-3.5 h-3.5" />
                      <span>Left</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => update({ textAlign: 'center' })}
                      className={`h-8 rounded-sm text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                        settings.textAlign === 'center'
                          ? 'bg-[#324991] text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <AlignCenter className="w-3.5 h-3.5" />
                      <span>Center</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Font Family Selector */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Flashcard Reading Font
                </span>
                <div className="space-y-1.5">
                  {STUDY_FONTS.map((font) => {
                    const active = settings.fontId === font.id;
                    return (
                      <button
                        key={font.id}
                        type="button"
                        onClick={() => {
                          loadStudyFont(font.id);
                          update({ fontId: font.id });
                        }}
                        className={`w-full px-3 py-2.5 rounded-sm border flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-[#324991] bg-[#324991]/8 dark:bg-blue-500/15'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                        }`}
                      >
                        <div className="min-w-0">
                          <div
                            className="text-[15px] font-semibold truncate text-slate-900 dark:text-slate-100"
                            style={{ fontFamily: font.cssFamily }}
                          >
                            {font.label}
                          </div>
                          <div
                            className="text-xs text-slate-500 dark:text-slate-400 truncate"
                            style={{ fontFamily: font.cssFamily }}
                          >
                            A 58-year-old presents with chest pain · 120/80 mmHg
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            {font.category}
                          </span>
                          {active && (
                            <Check className="w-4 h-4 text-[#324991] dark:text-blue-400" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* ==================== TAB 3: TOOLS & ACCESSIBILITY ==================== */}
          {tab === 'tools' && (
            <>
              {/* Quick Card Actions */}
              <div className="space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Card Actions
                </span>
                <div className="grid grid-cols-3 gap-1.5 text-xs font-semibold">
                  <button
                    type="button"
                    disabled={!canUndo}
                    onClick={() => {
                      onUndo();
                      onClose();
                    }}
                    className="h-11 rounded-sm border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex flex-col items-center justify-center gap-0.5 disabled:opacity-35 cursor-pointer"
                  >
                    <Undo2 className="w-4 h-4" />
                    <span>Undo</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canRedo}
                    onClick={() => {
                      onRedo();
                      onClose();
                    }}
                    className="h-11 rounded-sm border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex flex-col items-center justify-center gap-0.5 disabled:opacity-35 cursor-pointer"
                  >
                    <Redo2 className="w-4 h-4" />
                    <span>Redo</span>
                  </button>
                  <button
                    type="button"
                    disabled={!hasActiveCard}
                    onClick={() => {
                      onClose();
                      onEditCard();
                    }}
                    className="h-11 rounded-sm border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex flex-col items-center justify-center gap-0.5 disabled:opacity-35 cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    disabled={!hasActiveCard}
                    onClick={() => {
                      onClose();
                      onToggleCardInfo();
                    }}
                    className="h-11 rounded-sm border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex flex-col items-center justify-center gap-0.5 disabled:opacity-35 cursor-pointer"
                  >
                    <Info className="w-4 h-4" />
                    <span>Card Info</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onAddCard();
                    }}
                    className="h-11 rounded-sm border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex flex-col items-center justify-center gap-0.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>New Card</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleFullscreen()}
                    className="h-11 rounded-sm border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex flex-col items-center justify-center gap-0.5 cursor-pointer"
                  >
                    {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                    <span>{isFullscreen ? 'Exit Full' : 'Fullscreen'}</span>
                  </button>
                </div>

                {onToggleTheme && (
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    className="w-full h-10 rounded-sm border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {isDark ? <Sun className="w-4 h-4 text-amber-500" /> : <Moon className="w-4 h-4" />}
                    <span>Switch App to {isDark ? 'Light Mode' : 'Dark Mode'}</span>
                  </button>
                )}
              </div>

              {/* Accessibility: Text-to-Speech */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Audio &amp; Accessibility
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!hasActiveCard}
                    onClick={isSpeaking ? onStopSpeaking : onReadAloud}
                    className={`flex-1 h-10 rounded-sm text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-35 ${
                      isSpeaking
                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                        : 'bg-[#324991] hover:bg-[#273a75] text-white'
                    }`}
                  >
                    {isSpeaking ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    <span>{isSpeaking ? 'Stop Reading' : 'Read Card Aloud'}</span>
                  </button>
                  <select
                    value={settings.speechRate}
                    onChange={(e) => update({ speechRate: Number(e.target.value) })}
                    aria-label="Speech speed"
                    className="h-10 px-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                  >
                    <option value={0.8}>0.8×</option>
                    <option value={1}>1.0×</option>
                    <option value={1.25}>1.25×</option>
                    <option value={1.5}>1.5×</option>
                  </select>
                </div>

                <ToggleRow
                  label="Auto-Read Cards"
                  desc="Automatically speak card text on flip"
                  checked={settings.autoReadAloud}
                  onToggle={() => update({ autoReadAloud: !settings.autoReadAloud })}
                  icon={<Volume2 className="w-4 h-4" />}
                />
              </div>

              {/* Study Focus & Usability */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Focus &amp; Comfort
                </span>

                <ToggleRow
                  label="Focus Mode"
                  desc="Hide queue numbers & clutter while studying"
                  checked={settings.focusMode}
                  onToggle={() => update({ focusMode: !settings.focusMode })}
                  icon={<EyeOff className="w-4 h-4" />}
                />

                <ToggleRow
                  label="Session Timer"
                  desc="Show live elapsed study clock in header"
                  checked={settings.showTimer}
                  onToggle={() => update({ showTimer: !settings.showTimer })}
                  icon={<Clock className="w-4 h-4" />}
                />

                <ToggleRow
                  label="Tap Card to Reveal"
                  desc="Click blank area on card to show answer"
                  checked={settings.tapToFlip}
                  onToggle={() => update({ tapToFlip: !settings.tapToFlip })}
                  icon={<SlidersHorizontal className="w-4 h-4" />}
                />

                <ToggleRow
                  label="Show Keyboard Hints"
                  desc="Display Space / 1-4 shortcut bar below card"
                  checked={settings.showKeyboardHints}
                  onToggle={() => update({ showKeyboardHints: !settings.showKeyboardHints })}
                  icon={<Keyboard className="w-4 h-4" />}
                />
              </div>

              {/* Keyboard Shortcuts Reference */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Shortcuts
                </span>
                <div className="grid grid-cols-2 gap-1.5 text-slate-600 dark:text-slate-300">
                  <span><kbd className="px-1.5 py-0.5 border border-slate-300 dark:border-slate-700 rounded text-[11px]">Space</kbd> Reveal</span>
                  <span><kbd className="px-1.5 py-0.5 border border-slate-300 dark:border-slate-700 rounded text-[11px]">1-4</kbd> Rate</span>
                  <span><kbd className="px-1.5 py-0.5 border border-slate-300 dark:border-slate-700 rounded text-[11px]">Ctrl+Z</kbd> Undo</span>
                  <span><kbd className="px-1.5 py-0.5 border border-slate-300 dark:border-slate-700 rounded text-[11px]">Esc</kbd> Back</span>
                  <span><kbd className="px-1.5 py-0.5 border border-slate-300 dark:border-slate-700 rounded text-[11px]">+ / −</kbd> Text size</span>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Drawer Footer */}
        <footer className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              onChangeSettings({
                ...DEFAULT_STUDY_APPEARANCE,
                customPalette: { ...DEFAULT_CUSTOM_PALETTE },
              });
              onChangeFontSize('md');
            }}
            className="text-xs font-semibold text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold cursor-pointer"
          >
            Done
          </button>
        </footer>
      </aside>
    </div>
  );
};
