/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  X,
  Settings,
  Sun,
  Moon,
  KeyRound,
  LogOut,
  ShieldCheck,
  CreditCard,
} from 'lucide-react';
import { AuthUser, StudyPreferences } from '../types';
import { authFetch } from '../lib/authClient';
import { DEFAULT_STUDY_PREFERENCES } from '../lib/progressStore';
import { PWAInstallButton } from './PWAInstallButton';
import { APP_THEME_OPTIONS, type AppColorThemeId } from '../lib/appTheme';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  colorTheme?: AppColorThemeId;
  onChangeColorTheme?: (theme: AppColorThemeId) => void;
  fontSize: 'normal' | 'large' | 'xl';
  onChangeFontSize: (size: 'normal' | 'large' | 'xl') => void;
  authUser?: AuthUser | null;
  onLogout?: () => void;
  onOpenAuth?: () => void;
  studyPreferences?: StudyPreferences;
  onChangeStudyPreferences?: (next: StudyPreferences) => void;
  onNotify?: (msg: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  isDark,
  onToggleTheme,
  colorTheme = 'default',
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
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [pwFeedback, setPwFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!isOpen) return null;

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

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs font-arial-greek"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md max-h-[90dvh] rounded-md border shadow-2xl flex flex-col overflow-hidden ${
          isDark
            ? 'bg-slate-900 border-slate-700 text-slate-100'
            : 'bg-white border-slate-300 text-slate-900'
        }`}
      >
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#2d62a3] text-white shrink-0">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-blue-200" />
            <span className="text-xs font-bold tracking-wide">Preferences & Account Settings</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-blue-200 hover:text-white rounded hover:bg-blue-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-5 text-xs overflow-y-auto">
          {/* Theme */}
          <div>
            <label className="block font-semibold mb-2 text-slate-700 dark:text-slate-300">
              Color Theme
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => isDark && onToggleTheme()}
                className={`flex items-center justify-center gap-2 p-2 rounded border font-semibold transition-colors cursor-pointer ${
                  !isDark
                    ? 'border-[#2d62a3] bg-blue-50 text-blue-900 ring-1 ring-[#2d62a3]'
                    : 'border-slate-300 dark:border-slate-700 hover:bg-slate-800'
                }`}
              >
                <Sun className="w-4 h-4 text-amber-500" />
                <span>Day Mode</span>
              </button>
              <button
                onClick={() => !isDark && onToggleTheme()}
                className={`flex items-center justify-center gap-2 p-2 rounded border font-semibold transition-colors cursor-pointer ${
                  isDark
                    ? 'border-blue-500 bg-slate-800 text-blue-300 ring-1 ring-blue-500'
                    : 'border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Moon className="w-4 h-4 text-blue-300" />
                <span>Night Mode</span>
              </button>
            </div>

            {onChangeColorTheme && (
              <div className="mt-3">
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  Theme Palette
                </div>
                <div className="flex flex-wrap gap-2">
                  {APP_THEME_OPTIONS.map((theme) => {
                    const selected = colorTheme === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => onChangeColorTheme(theme.id)}
                        title={theme.label}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] font-semibold transition-colors cursor-pointer ${
                          selected
                            ? 'border-[#324991] bg-[#324991]/14 text-[#324991] dark:border-blue-400 dark:bg-blue-400/20 dark:text-blue-200'
                            : 'border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: theme.primaryHex }}
                        />
                        <span>{theme.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Font Size */}
          <div>
            <label className="block font-semibold mb-2 text-slate-700 dark:text-slate-300">
              Font Size (Exam Stem & Rationale)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['normal', 'large', 'xl'] as const).map((sz) => (
                <button
                  key={sz}
                  onClick={() => onChangeFontSize(sz)}
                  className={`p-2 rounded border text-center font-bold capitalize transition-colors cursor-pointer ${
                    fontSize === sz
                      ? 'border-[#2d62a3] bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 ring-1 ring-[#2d62a3]'
                      : 'border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {sz === 'normal' ? 'Normal' : sz === 'large' ? 'Large' : 'Extra Large'}
                </button>
              ))}
            </div>
          </div>

          {/* Study Behavior Preferences */}
          {onChangeStudyPreferences && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                Exam Workspace Preferences
              </label>
              <label className="flex items-center justify-between py-1 cursor-pointer">
                <span>Show running question timer in bottom bar</span>
                <input
                  type="checkbox"
                  checked={studyPreferences.showTimer}
                  onChange={(e) =>
                    onChangeStudyPreferences({
                      ...studyPreferences,
                      showTimer: e.target.checked,
                    })
                  }
                />
              </label>
              <label className="flex items-center justify-between py-1 cursor-pointer">
                <span>Auto-advance on submit in Timed / Untimed mode</span>
                <input
                  type="checkbox"
                  checked={studyPreferences.autoAdvanceOnSubmit}
                  onChange={(e) =>
                    onChangeStudyPreferences({
                      ...studyPreferences,
                      autoAdvanceOnSubmit: e.target.checked,
                    })
                  }
                />
              </label>
            </div>
          )}

          {/* Account & Subscription */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-[#2d62a3]" />
                Account & Plan
              </span>
              {authUser ? (
                onLogout && (
                  <button
                    type="button"
                    onClick={() => {
                      onLogout();
                      onClose();
                    }}
                    className="px-2.5 py-1 rounded border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 font-bold text-[11px] flex items-center gap-1 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Sign Out</span>
                  </button>
                )
              ) : (
                onOpenAuth && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAuth();
                    }}
                    className="px-2.5 py-1 rounded bg-[#2d62a3] text-white font-bold text-[11px] cursor-pointer"
                  >
                    Sign In
                  </button>
                )
              )}
            </div>

            {authUser ? (
              <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <span>{authUser.email}</span>
                  {authUser.isOwner && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                      <ShieldCheck className="w-3 h-3" />
                      OWNER
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Plan: <strong>{authUser.subscription?.planName || 'Free'}</strong> • Status:{' '}
                  <strong className="capitalize">{authUser.subscription?.status || 'active'}</strong>
                  {authUser.subscription?.expiresAt && (
                    <> • Expires {new Date(authUser.subscription.expiresAt).toLocaleDateString()}</>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                Studying in offline guest mode. Sign in to sync progress and access hosted QBanks.
              </p>
            )}

            {/* Update Password form */}
            {authUser && (
              <form onSubmit={handlePasswordChange} className="space-y-2 pt-1">
                <div className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#2d62a3]" />
                  <span>Change Account Password</span>
                </div>
                {pwFeedback && (
                  <div
                    className={`p-2 rounded text-[11px] border ${
                      pwFeedback.type === 'ok'
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {pwFeedback.text}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="password"
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (8+ chars)"
                    className={`px-2.5 py-1.5 rounded border text-xs ${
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
                    className={`px-2.5 py-1.5 rounded border text-xs ${
                      isDark
                        ? 'bg-slate-800 border-slate-700 text-white'
                        : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={updatingPassword || !newPassword}
                  className="px-3 py-1.5 rounded bg-[#2d62a3] hover:bg-blue-700 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                >
                  {updatingPassword ? 'Updating...' : 'Update Password'}
                </button>
              </form>
            )}
          </div>

          <div className="pt-2 flex items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800">
            <PWAInstallButton />
            <button
              onClick={onClose}
              className="px-4 py-1.5 bg-[#2d62a3] hover:bg-blue-700 text-white rounded font-bold text-xs transition-colors cursor-pointer ml-auto"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
