/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  Check,
  CreditCard,
  KeyRound,
  LogOut,
  Moon,
  Palette,
  Settings,
  ShieldCheck,
  Sun,
  Type,
  SlidersHorizontal,
} from 'lucide-react';
import { AuthUser, StudyPreferences } from '../types';
import { authFetch } from '../lib/authClient';
import { DEFAULT_STUDY_PREFERENCES } from '../lib/progressStore';
import {
  APP_THEME_OPTIONS,
  isAppleTheme,
  type AppColorThemeId,
} from '../lib/appTheme';
import {
  APP_FONT_OPTIONS,
  type AppFontId,
  applyAppFont,
  getStoredAppFont,
  preloadAppFontPreviews,
} from '../lib/appFont';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  isDark: boolean;
  onToggleTheme: () => void;
  colorTheme: AppColorThemeId;
  onChangeColorTheme: (theme: AppColorThemeId) => void;
  fontSize: 'normal' | 'large' | 'xl';
  onChangeFontSize: (size: 'normal' | 'large' | 'xl') => void;
  authUser?: AuthUser | null;
  onLogout?: () => void;
  onOpenAuth?: () => void;
  studyPreferences?: StudyPreferences;
  onChangeStudyPreferences?: (next: StudyPreferences) => void;
  onNotify?: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  isDark,
  onToggleTheme,
  colorTheme,
  onChangeColorTheme,
  fontSize,
  onChangeFontSize,
  authUser,
  onLogout,
  onOpenAuth,
  studyPreferences = DEFAULT_STUDY_PREFERENCES,
  onChangeStudyPreferences,
  onNotify,
}) => {
  const [selectedFont, setSelectedFont] = useState<AppFontId>(() => getStoredAppFont());
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [pwFeedback, setPwFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    preloadAppFontPreviews();
  }, []);

  const handleSelectFont = (fontId: AppFontId) => {
    setSelectedFont(fontId);
    applyAppFont(fontId);
    const label = APP_FONT_OPTIONS.find((f) => f.id === fontId)?.label || fontId;
    onNotify?.(`Font changed to ${label}.`);
  };

  const handleSelectTheme = (themeId: AppColorThemeId) => {
    onChangeColorTheme(themeId);
    const label = APP_THEME_OPTIONS.find((t) => t.id === themeId)?.label || themeId;
    onNotify?.(`${label} theme applied.`);
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwFeedback(null);
    if (newPassword.length < 8) {
      setPwFeedback({ type: 'err', text: 'Password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwFeedback({ type: 'err', text: 'Passwords do not match.' });
      return;
    }
    setUpdatingPassword(true);
    try {
      const resp = await authFetch('/api/auth/update-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setPwFeedback({ type: 'err', text: data.error || 'Could not update password.' });
      } else {
        setNewPassword('');
        setConfirmPassword('');
        setPwFeedback({ type: 'ok', text: data.message || 'Password updated.' });
        onNotify?.('Account password updated.');
      }
    } catch {
      setPwFeedback({ type: 'err', text: 'Network error while updating password.' });
    } finally {
      setUpdatingPassword(false);
    }
  };

  const cardClass = isDark
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';

  const activeThemeMeta =
    APP_THEME_OPTIONS.find((opt) => opt.id === colorTheme) || APP_THEME_OPTIONS[0];

  return (
    <div className="max-w-5xl mx-auto space-y-5 font-arial-greek pb-6">
      {/* Header Banner */}
      <div className="bg-[#324991] dark:bg-[#213163] text-white rounded-sm border border-[#253770] dark:border-[#2e4282] px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-sm bg-white/15 flex items-center justify-center shrink-0">
            <Settings className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-lg font-bold tracking-tight leading-snug">Settings</h2>
            <p className="text-xs text-white/85 mt-0.5">
              Appearance, color themes, reading preferences, and account.
            </p>
          </div>
        </div>
        <div className="inline-flex items-center gap-2 text-xs text-white/90 bg-white/10 border border-white/20 rounded-sm px-3 py-1.5 self-start sm:self-auto">
          <span
            className="w-3 h-3 rounded-full border border-white/60 shrink-0"
            style={{ backgroundColor: activeThemeMeta.primaryHex }}
          />
          <span className="font-semibold">
            {isAppleTheme(activeThemeMeta.id)
              ? activeThemeMeta.label
              : `${activeThemeMeta.label} · ${isDark ? 'Dark' : 'Light'}`}
          </span>
        </div>
      </div>

      {/* Display Mode + Color Themes */}
      <section className={`border rounded-sm p-5 space-y-5 ${cardClass}`}>
        <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
          <Palette className="w-4 h-4 text-[#324991] dark:text-blue-400 shrink-0" />
          <div>
            <h3 className="text-sm font-bold">Appearance &amp; Color Themes</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Combine any color theme with Light Mode or Dark Mode. Changes apply instantly and save automatically.
            </p>
          </div>
        </div>

        {/* Light / Dark Mode */}
        <div>
          <label className="block text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-2">
            Display Mode
          </label>
          <div className="grid grid-cols-2 gap-3 max-w-md">
            <button
              type="button"
              onClick={() => isDark && onToggleTheme()}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-sm border text-xs font-bold transition-colors cursor-pointer ${
                !isDark
                  ? 'border-[#324991] bg-[#324991]/14 text-[#324991] ring-1 ring-[#324991]/15'
                  : 'border-slate-300 dark:border-slate-700 hover:bg-slate-800 text-slate-300'
              }`}
            >
              <Sun className="w-4 h-4 text-amber-500 shrink-0" />
              <span>Light Mode</span>
            </button>
            <button
              type="button"
              onClick={() => !isDark && onToggleTheme()}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-sm border text-xs font-bold transition-colors cursor-pointer ${
                isDark
                  ? 'border-blue-400 dark:border-blue-400 dark:bg-blue-400/20 dark:text-blue-200 ring-1 dark:ring-blue-300/20'
                  : 'border-slate-300 hover:bg-slate-50 text-slate-700'
              }`}
            >
              <Moon className="w-4 h-4 shrink-0" />
              <span>Dark Mode</span>
            </button>
          </div>
        </div>

        {/* Color Theme Grid */}
        <div>
          <label className="block text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-2.5">
            Color Theme
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {APP_THEME_OPTIONS.map((theme) => {
              const isSelected = colorTheme === theme.id;
              const previewDark = theme.forcedMode ? theme.forcedMode === 'dark' : isDark;
              const isApple = theme.uiStyle === 'apple';
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => handleSelectTheme(theme.id)}
                  aria-pressed={isSelected}
                  className={`group text-left rounded-sm border overflow-hidden transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#324991] dark:border-blue-400 ring-2 ring-[#324991]/15 dark:ring-blue-300/20 shadow-xs'
                      : 'border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500'
                  }`}
                >
                  {/* Mini live theme preview swatch */}
                  <div
                    className={`h-14 w-full flex flex-col justify-between p-2 border-b border-slate-200/70 dark:border-slate-800 ${
                      isApple ? 'font-preview-sf-pro' : ''
                    }`}
                    style={{
                      backgroundColor: previewDark
                        ? theme.forcedMode === 'dark'
                          ? theme.bgPreviewHex
                          : '#0f172a'
                        : theme.bgPreviewHex,
                    }}
                  >
                    <div
                      className={`h-3.5 w-full flex items-center justify-between px-1.5 ${
                        isApple ? 'rounded-[5px]' : 'rounded-[2px]'
                      }`}
                      style={{ backgroundColor: theme.primaryHex }}
                    >
                      <span className="h-1 w-8 rounded-full bg-white/75" />
                      <span className="h-1.5 w-1.5 rounded-full bg-white/90" />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`h-4 flex-1 border border-black/5 flex items-center px-1.5 text-[9.5px] font-semibold tracking-tight ${
                          isApple ? 'rounded-[5px]' : 'rounded-[2px]'
                        }`}
                        style={{
                          backgroundColor: previewDark ? '#1e293b' : '#ffffff',
                          color: previewDark ? '#f1f5f9' : '#0f172a',
                        }}
                      >
                        {isApple ? 'Aa SF Pro' : ''}
                      </span>
                      <span
                        className={`h-4 w-10 ${isApple ? 'rounded-[5px]' : 'rounded-[2px]'}`}
                        style={{ backgroundColor: theme.hoverHex }}
                      />
                    </div>
                  </div>

                  {/* Theme name + check */}
                  <div className="px-3 py-2.5 flex items-start justify-between gap-2 bg-white dark:bg-slate-900">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {theme.label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                        {theme.description}
                      </div>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 border transition-colors ${
                        isSelected
                          ? 'text-white border-transparent'
                          : 'border-slate-300 dark:border-slate-600 text-transparent'
                      }`}
                      style={isSelected ? { backgroundColor: theme.primaryHex } : undefined}
                    >
                      <Check className="w-3 h-3 stroke-[2.8]" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Typography & Exam Reading Preferences */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Font Family & Size */}
        <section className={`border rounded-sm p-5 space-y-4 ${cardClass}`}>
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <Type className="w-4 h-4 text-[#324991] dark:text-blue-400 shrink-0" />
            <h3 className="text-sm font-bold">Typography</h3>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-2">
              Font Family
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {APP_FONT_OPTIONS.map((font) => {
                const isSelected = selectedFont === font.id;
                return (
                  <button
                    key={font.id}
                    type="button"
                    onClick={() => handleSelectFont(font.id)}
                    className={`px-2.5 py-2 rounded-sm border text-xs font-semibold text-left transition-colors cursor-pointer flex items-center justify-between gap-1 ${
                      isSelected
                        ? 'border-[#324991] bg-[#324991]/14 text-[#324991] dark:border-blue-400 dark:bg-blue-400/20 dark:text-blue-200'
                        : 'border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className={`truncate ${font.previewClass}`}>{font.label}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
            {isAppleTheme(colorTheme) && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">
                {activeThemeMeta.label} applies Apple SF Pro system typography automatically. Switch back to Classic Navy to use another custom font.
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-2">
              Exam Text Size (Stem &amp; Rationale)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['normal', 'large', 'xl'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => onChangeFontSize(sz)}
                  className={`px-3 py-2 rounded-sm border text-xs font-bold text-center transition-colors cursor-pointer ${
                    fontSize === sz
                      ? 'border-[#324991] bg-[#324991]/14 text-[#324991] dark:border-blue-400 dark:bg-blue-400/20 dark:text-blue-200'
                      : 'border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {sz === 'normal' ? 'Normal' : sz === 'large' ? 'Large' : 'Extra Large'}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Study Behavior Preferences */}
        <section className={`border rounded-sm p-5 space-y-4 ${cardClass}`}>
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <SlidersHorizontal className="w-4 h-4 text-[#324991] dark:text-blue-400 shrink-0" />
            <h3 className="text-sm font-bold">Exam Display &amp; Behavior</h3>
          </div>

          {onChangeStudyPreferences ? (
            <div className="space-y-3 text-xs">
              <label className="flex items-center justify-between gap-3 p-3 rounded-sm border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer">
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100">
                    Show running question timer
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Display elapsed time per item in the exam bottom bar.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={studyPreferences.showTimer}
                  onChange={(e) =>
                    onChangeStudyPreferences({
                      ...studyPreferences,
                      showTimer: e.target.checked,
                    })
                  }
                  className="w-4 h-4 accent-[#324991] shrink-0 cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-3 rounded-sm border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer">
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100">
                    Auto-advance on submit
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Move to the next item immediately in Timed or Untimed tests.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={studyPreferences.autoAdvanceOnSubmit}
                  onChange={(e) =>
                    onChangeStudyPreferences({
                      ...studyPreferences,
                      autoAdvanceOnSubmit: e.target.checked,
                    })
                  }
                  className="w-4 h-4 accent-[#324991] shrink-0 cursor-pointer"
                />
              </label>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Study behavior preferences are synced with your active workspace.
            </p>
          )}

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Install app for offline study
            </span>
            <PWAInstallButton />
          </div>
        </section>
      </div>

      {/* Account & Security */}
      <section className={`border rounded-sm p-5 space-y-4 ${cardClass}`}>
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[#324991] dark:text-blue-400 shrink-0" />
            <h3 className="text-sm font-bold">Account &amp; Security</h3>
          </div>
          {authUser ? (
            onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="px-3 py-1.5 rounded-sm border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 font-bold text-xs flex items-center gap-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            )
          ) : (
            onOpenAuth && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="px-3 py-1.5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white font-bold text-xs cursor-pointer"
              >
                Sign In
              </button>
            )
          )}
        </div>

        {authUser ? (
          <div className="space-y-4">
            <div className="p-3.5 rounded-sm border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-1 text-xs">
              <div className="font-bold flex flex-wrap items-center gap-2">
                <span>{authUser.email}</span>
                {authUser.isOwner && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-emerald-600 text-white text-[10px] font-bold">
                    <ShieldCheck className="w-3 h-3" />
                    OWNER
                  </span>
                )}
              </div>
              <div className="text-slate-600 dark:text-slate-400">
                Plan: <strong className="text-slate-900 dark:text-slate-200">{authUser.subscription?.planName || 'Free'}</strong>
                {' · '}
                Status: <strong className="capitalize text-slate-900 dark:text-slate-200">{authUser.subscription?.status || 'active'}</strong>
                {authUser.subscription?.expiresAt && (
                  <>
                    {' · '}
                    Expires {new Date(authUser.subscription.expiresAt).toLocaleDateString()}
                  </>
                )}
              </div>
            </div>

            <form onSubmit={handlePasswordChange} className="space-y-2.5 max-w-lg text-xs">
              <div className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#324991] dark:text-blue-400" />
                <span>Change Account Password</span>
              </div>
              {pwFeedback && (
                <div
                  className={`p-2.5 rounded-sm text-xs border ${
                    pwFeedback.type === 'ok'
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {pwFeedback.text}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (8+ chars)"
                  className={`px-3 py-2 rounded-sm border text-xs ${
                    isDark
                      ? 'bg-slate-800 border-slate-700 text-white'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
                <input
                  type="password"
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm password"
                  className={`px-3 py-2 rounded-sm border text-xs ${
                    isDark
                      ? 'bg-slate-800 border-slate-700 text-white'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </div>
              <button
                type="submit"
                disabled={updatingPassword || !newPassword}
                className="px-4 py-2 rounded-sm bg-[#324991] hover:bg-[#273a75] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {updatingPassword ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          </div>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Studying in offline guest mode. Sign in to sync progress, tests, and access hosted QBanks across devices.
          </p>
        )}
      </section>
    </div>
  );
};
