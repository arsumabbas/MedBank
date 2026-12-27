/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Type,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  DEFAULT_DRILLS_PREFERENCES,
  DRILL_FONTS,
  DRILL_THEMES,
  type DrillFontSize,
  type DrillFontWeight,
  type DrillLetterSpacing,
  type DrillLineSpacing,
  type DrillsPreferences,
} from '../lib/drillsPreferences';

interface DrillsAppearanceDrawerProps {
  open: boolean;
  prefs: DrillsPreferences;
  onChange: (next: DrillsPreferences) => void;
  onClose: () => void;
}

const FONT_SIZE_OPTIONS: Array<{ id: DrillFontSize; label: string }> = [
  { id: 'sm', label: 'Small' },
  { id: 'md', label: 'Normal' },
  { id: 'lg', label: 'Large' },
  { id: 'xl', label: 'XL' },
];

const SPACING_OPTIONS: Array<{ id: DrillLineSpacing; label: string }> = [
  { id: 'tight', label: 'Tight' },
  { id: 'normal', label: 'Normal' },
  { id: 'relaxed', label: 'Relaxed' },
  { id: 'loose', label: 'Airy' },
];

const KERNING_OPTIONS: Array<{ id: DrillLetterSpacing; label: string }> = [
  { id: 'tight', label: 'Tight' },
  { id: 'normal', label: 'Normal' },
  { id: 'wide', label: 'Wide' },
  { id: 'wider', label: 'Extra' },
];

const WEIGHT_OPTIONS: Array<{ id: DrillFontWeight; label: string }> = [
  { id: 'normal', label: 'Regular' },
  { id: 'medium', label: 'Medium' },
  { id: 'semibold', label: 'Bold' },
];

const ToggleRow: React.FC<{
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}> = ({ label, description, checked, onToggle }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={onToggle}
    className="w-full py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer"
  >
    <div className="min-w-0">
      <div className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 leading-snug">
        {label}
      </div>
      <div className="text-[11.5px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
        {description}
      </div>
    </div>
    <span
      aria-hidden="true"
      className={`relative w-10 h-5.5 rounded-full transition-colors shrink-0 ${
        checked
          ? 'bg-[#324991] dark:bg-[#4B6BC4]'
          : 'bg-slate-300 dark:bg-slate-700'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-0'
        }`}
      />
    </span>
  </button>
);

const SegmentedControl = <T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ id: T; label: string }>;
  value: T;
  onChange: (id: T) => void;
}) => (
  <div className="space-y-1.5">
    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
      {label}
    </div>
    <div
      className="grid gap-1 p-1 rounded-xl border border-[#E2E5EB] dark:border-[#232B38] bg-[#F3F4F6] dark:bg-[#0D1117]"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`py-1.5 px-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors truncate ${
              active
                ? 'bg-[#EEF3F9] dark:bg-[#1A263A] border border-[#D2DDEA] dark:border-[#2B3D5B] text-[#324991] dark:text-[#AFC9ED] shadow-xs'
                : 'border border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  </div>
);

export const DrillsAppearanceDrawer: React.FC<DrillsAppearanceDrawerProps> = ({
  open,
  prefs,
  onChange,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const update = <K extends keyof DrillsPreferences>(
    key: K,
    value: DrillsPreferences[K]
  ) => {
    onChange({ ...prefs, [key]: value });
  };

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[150] flex items-end sm:items-center justify-center px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 sm:p-5 bg-black/45 backdrop-blur-[1px] drill-font-sample-inter antialiased"
      role="dialog"
      aria-modal="true"
      aria-label="Drills Themes and Typography"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[88dvh] flex flex-col rounded-xl border border-[#DDE2EB] dark:border-[#232B38] bg-white dark:bg-[#131822] text-slate-900 dark:text-slate-100 shadow-xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-[#EAEFF5] dark:border-[#202836] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#EEF3F9] dark:bg-[#1A263A] text-[#324991] dark:text-[#AFC9ED] inline-flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4 h-4" />
            </span>
            <h3 className="text-[15px] font-bold leading-tight truncate">
              Theme &amp; Typography
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto flex-1 p-4 sm:p-5 space-y-6">
          {/* 1. Live Typography & Theme Preview */}
          <div
            className="drills-theme-root"
            data-drill-theme={prefs.theme}
            data-font-size={prefs.fontSize}
            data-font-style={prefs.fontStyle}
            data-line-spacing={prefs.lineSpacing}
            data-letter-spacing={prefs.letterSpacing}
            data-font-weight={prefs.fontWeight}
            data-high-contrast={prefs.highContrast ? 'true' : 'false'}
          >
            <div className="drill-surface rounded-xl border border-[#DDE2EB] dark:border-[#232B38] bg-[#F7F8FA] dark:bg-[#171D28] p-3.5 text-center">
              <p className="drill-readable-text text-slate-900 dark:text-slate-100">
                ST elevation in II, III, aVF suggests inferior MI.
              </p>
            </div>
          </div>

          {/* 2. Themes */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Palette className="w-3.5 h-3.5" />
              <span>Theme</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {DRILL_THEMES.map((t) => {
                const active = prefs.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => update('theme', t.id)}
                    className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer flex flex-col gap-2 ${
                      active
                        ? 'border-[#324991] dark:border-[#6DA4E0] bg-[#EEF3F9]/75 dark:bg-[#1A263A]'
                        : 'border-[#DCE0E8] dark:border-[#232B38] bg-[#F7F8FA] dark:bg-[#171D28] hover:border-[#BFC9D9] dark:hover:border-[#334155]'
                    }`}
                  >
                    <div
                      className="drill-swatch-preview w-full h-9 rounded-lg border border-[#D4DAE4] dark:border-[#323C4E] px-2.5 flex items-center justify-between"
                      style={{
                        ['--sw-bg' as string]: t.swatchBg,
                        ['--sw-accent' as string]: t.swatchAccent,
                        ['--sw-text' as string]: t.swatchText,
                        ['--sw-dark-bg' as string]: t.swatchDarkBg,
                        ['--sw-dark-accent' as string]: t.swatchDarkAccent,
                        ['--sw-dark-text' as string]: t.swatchDarkText,
                      }}
                    >
                      <span
                        className={`drill-swatch-label text-xs font-bold leading-none ${
                          t.id === 'pixel'
                            ? 'drill-font-pixel-preview'
                            : t.id === 'blackberry'
                            ? 'tracking-tight'
                            : ''
                        }`}
                      >
                        {t.id === 'pixel' ? 'PX' : t.id === 'blackberry' ? 'BB' : 'Aa'}
                      </span>
                      {active ? (
                        <span className="w-4 h-4 rounded-full bg-[#324991] dark:bg-[#5E8ED4] text-white inline-flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </span>
                      ) : (
                        <span className="drill-swatch-dot w-3 h-3 rounded-full" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {t.name}
                      </div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {t.tagline}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. Font Family & Typography Controls */}
          <section className="space-y-4 pt-4 border-t border-[#EAEFF5] dark:border-[#202836]">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Type className="w-3.5 h-3.5" />
              <span>Font &amp; Typography</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {DRILL_FONTS.map((f) => {
                const active = prefs.fontStyle === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => update('fontStyle', f.id)}
                    className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[#324991] dark:border-[#6DA4E0] bg-[#EEF3F9] dark:bg-[#1A263A] text-[#324991] dark:text-[#AFC9ED]'
                        : 'border-[#DCE0E8] dark:border-[#232B38] bg-[#F7F8FA] dark:bg-[#171D28] text-slate-800 dark:text-slate-200 hover:border-[#BFC9D9]'
                    }`}
                  >
                    <div className={`text-xs font-bold drill-font-sample-${f.id}`}>
                      {f.label}
                    </div>
                    <div className="text-[10.5px] opacity-75 truncate">
                      {f.preview}
                    </div>
                  </button>
                );
              })}
            </div>

            <SegmentedControl
              label="Text Size"
              options={FONT_SIZE_OPTIONS}
              value={prefs.fontSize}
              onChange={(v) => update('fontSize', v)}
            />

            <SegmentedControl
              label="Line Spacing"
              options={SPACING_OPTIONS}
              value={prefs.lineSpacing}
              onChange={(v) => update('lineSpacing', v)}
            />

            <SegmentedControl
              label="Kerning / Letter Spacing"
              options={KERNING_OPTIONS}
              value={prefs.letterSpacing}
              onChange={(v) => update('letterSpacing', v)}
            />

            <SegmentedControl
              label="Font Weight"
              options={WEIGHT_OPTIONS}
              value={prefs.fontWeight}
              onChange={(v) => update('fontWeight', v)}
            />
          </section>

          {/* 4. Accessibility & Controls */}
          <section className="pt-4 border-t border-[#EAEFF5] dark:border-[#202836] divide-y divide-[#EAEFF5] dark:divide-[#202836]">
            <div className="pb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {prefs.soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span>Accessibility &amp; Controls</span>
            </div>

            <ToggleRow
              label="Sound Effects"
              description="Subtle audio feedback for correct answers and pops"
              checked={prefs.soundEnabled}
              onToggle={() => update('soundEnabled', !prefs.soundEnabled)}
            />
            <ToggleRow
              label="Calm Mode by Default"
              description="Start True/False Sprint untimed"
              checked={prefs.timerDefault === 'calm'}
              onToggle={() =>
                update('timerDefault', prefs.timerDefault === 'calm' ? 'timed' : 'calm')
              }
            />
            <ToggleRow
              label="Auto-Advance"
              description="Move ahead automatically after a correct answer"
              checked={prefs.autoAdvance}
              onToggle={() => update('autoAdvance', !prefs.autoAdvance)}
            />
            <ToggleRow
              label="Large Touch Targets"
              description="Taller buttons for comfortable one-hand tapping"
              checked={prefs.largeTargets}
              onToggle={() => update('largeTargets', !prefs.largeTargets)}
            />
            <ToggleRow
              label="Left-Handed Controls"
              description="Place True/False buttons on the bottom-left"
              checked={prefs.leftHandedControls}
              onToggle={() => update('leftHandedControls', !prefs.leftHandedControls)}
            />
            <ToggleRow
              label="High-Contrast Borders"
              description="Thicker outlines across cards and buttons"
              checked={prefs.highContrast}
              onToggle={() => update('highContrast', !prefs.highContrast)}
            />
            <ToggleRow
              label="Reduce Motion"
              description="Disable shake and pop animations"
              checked={prefs.reduceMotion}
              onToggle={() => update('reduceMotion', !prefs.reduceMotion)}
            />
            <ToggleRow
              label="Keyboard Hints"
              description="Show desktop shortcut labels"
              checked={prefs.showHints}
              onToggle={() => update('showHints', !prefs.showHints)}
            />
          </section>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-[#EAEFF5] dark:border-[#202836] bg-[#F7F8FA] dark:bg-[#0F141D] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onChange(DEFAULT_DRILLS_PREFERENCES)}
            className="h-9 px-3 rounded-lg border border-[#DCE0E8] dark:border-[#232B38] bg-white dark:bg-[#131822] hover:bg-slate-50 dark:hover:bg-[#171D28] text-xs font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-5 rounded-lg bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
