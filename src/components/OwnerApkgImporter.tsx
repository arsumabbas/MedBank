/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  FileArchive,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AuthUser, FlashcardDeck } from '../types';
import { authFetch } from '../lib/authClient';
import {
  importApkgFileLocally,
  type LocalApkgImportProgress,
  type LocalApkgImportSummary,
} from '../lib/localApkgImporter';
import {
  deleteLocalApkgDeck,
  getLocalStorageEstimate,
  listLocalApkgDecks,
} from '../lib/localApkgStore';

interface OwnerApkgImporterProps {
  authUser: AuthUser | null;
  onOpenFlashcards?: () => void;
  onNotify?: (msg: string) => void;
  isDark?: boolean;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

export const OwnerApkgImporter: React.FC<OwnerApkgImporterProps> = ({
  authUser,
  onOpenFlashcards,
  onNotify,
  isDark,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [customDeckName, setCustomDeckName] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<LocalApkgImportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastSummary, setLastSummary] = useState<LocalApkgImportSummary | null>(null);

  const [decks, setDecks] = useState<FlashcardDeck[]>([]);
  const [loadingDecks, setLoadingDecks] = useState(true);
  const [storageInfo, setStorageInfo] = useState<{ usageBytes: number; quotaBytes: number } | null>(
    null
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const isOwner = authUser?.isOwner === true;

  const surface = isDark
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';

  const loadDecks = useCallback(async () => {
    setLoadingDecks(true);
    try {
      const [localList, est, serverResp] = await Promise.all([
        listLocalApkgDecks().catch(() => [] as FlashcardDeck[]),
        getLocalStorageEstimate(),
        fetch('/api/apkg/decks', { credentials: 'include' }).catch(() => null),
      ]);

      setStorageInfo(est);

      let serverDecks: FlashcardDeck[] = [];
      if (serverResp && serverResp.ok) {
        const json = await serverResp.json().catch(() => ({}));
        if (Array.isArray(json.decks)) {
          serverDecks = (json.decks as FlashcardDeck[]).map((d) => ({
            ...d,
            storageLocation: d.storageLocation || 'server',
          }));
        }
      }

      const byId = new Map<string, FlashcardDeck>();
      for (const d of localList) {
        byId.set(d.id, { ...d, isImportedApkg: true, storageLocation: 'local' });
      }
      for (const d of serverDecks) {
        if (!byId.has(d.id)) byId.set(d.id, d);
      }
      setDecks(
        Array.from(byId.values()).sort((a, b) =>
          String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
        )
      );
    } finally {
      setLoadingDecks(false);
    }
  }, []);

  useEffect(() => {
    void loadDecks();
  }, [loadDecks]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const pickFile = (file: File | null) => {
    setError(null);
    setLastSummary(null);
    setProgress(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!file.name.toLowerCase().endsWith('.apkg')) {
      setError('Please select a valid Anki package ending in .apkg.');
      setSelectedFile(null);
      return;
    }
    // No file size limit — StreamingZipReader supports 5–6 GB+ ZIP64 .apkg archives!
    setSelectedFile(file);
  };

  const handleImport = async () => {
    if (!selectedFile || importing) return;
    setImporting(true);
    setError(null);
    setLastSummary(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const summary = await importApkgFileLocally(selectedFile, {
        importedBy: authUser?.email || authUser?.id || 'local-user',
        customDeckName: customDeckName.trim() || undefined,
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
      });

      setLastSummary(summary);
      setSelectedFile(null);
      setCustomDeckName('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      onNotify?.(
        `Saved ${summary.totalCards.toLocaleString()} cards across ${summary.deckCount} deck(s) locally on this device.`
      );
      await loadDecks();
      window.dispatchEvent(new CustomEvent('coursology:apkg-updated'));
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setError('Import canceled. Partial local data was cleaned up.');
      } else {
        const message =
          err instanceof Error ? err.message : 'Could not import this .apkg package.';
        setError(message);
      }
      setProgress(null);
    } finally {
      abortControllerRef.current = null;
      setImporting(false);
    }
  };

  const handleCancelImport = () => {
    abortControllerRef.current?.abort();
  };

  const handleDeleteDeck = async (deck: FlashcardDeck) => {
    setDeletingId(deck.id);
    setError(null);
    try {
      if (deck.storageLocation === 'server') {
        if (!isOwner) {
          setError('Only the app owner can remove shared server decks.');
          return;
        }
        const resp = await authFetch(`/api/admin/apkg/decks/${encodeURIComponent(deck.id)}`, {
          method: 'DELETE',
        });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          setError(json.error || 'Could not remove imported deck.');
          return;
        }
      } else {
        await deleteLocalApkgDeck(deck.id);
      }

      setConfirmDeleteId(null);
      setDecks((prev) => prev.filter((d) => d.id !== deck.id));
      const est = await getLocalStorageEstimate();
      setStorageInfo(est);
      onNotify?.(`Removed imported deck "${deck.name}".`);
      window.dispatchEvent(new CustomEvent('coursology:apkg-updated'));
    } catch {
      setError('Could not delete imported deck from storage.');
    } finally {
      setDeletingId(null);
    }
  };

  const totalImportedCards = decks.reduce((sum, d) => sum + (d.cardCount || 0), 0);

  return (
    <div className="space-y-5 font-arial-greek text-xs">
      {/* Upload Card */}
      <div className={`rounded-sm border p-5 sm:p-6 space-y-4 ${surface}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-bold flex items-center gap-2">
              <FileArchive className="w-4 h-4 text-[#324991] dark:text-blue-400" />
              <span>Import Anki Package (.apkg)</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              No upload size limit (5–6 GB+ supported). Streams directly into this device’s local storage along with cards, media, and review progress.
            </p>
          </div>
          {onOpenFlashcards && (
            <button
              type="button"
              onClick={onOpenFlashcards}
              className="px-3 py-1.5 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Open Flashcards</span>
            </button>
          )}
        </div>

        {/* Local Storage Usage Bar */}
        {storageInfo && storageInfo.quotaBytes > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-sm border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-xs">
            <div className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
              <HardDrive className="w-3.5 h-3.5 text-[#324991] dark:text-blue-400" />
              <span>Local Device Storage</span>
            </div>
            <div className="text-slate-600 dark:text-slate-300">
              <strong>{formatBytes(storageInfo.usageBytes)}</strong> used of{' '}
              <strong>{formatBytes(storageInfo.quotaBytes)}</strong> available on this device
            </div>
          </div>
        )}

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!importing) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (!importing) pickFile(e.dataTransfer.files?.[0] || null);
          }}
          onClick={() => {
            if (!importing) fileInputRef.current?.click();
          }}
          className={`rounded-sm border-2 border-dashed p-6 sm:p-8 text-center transition-colors ${
            importing ? 'cursor-default opacity-80' : 'cursor-pointer'
          } ${
            isDragging
              ? 'border-[#324991] bg-[#324991]/8 dark:bg-blue-500/10'
              : selectedFile
              ? 'border-emerald-500/70 bg-emerald-50/50 dark:bg-emerald-950/20'
              : 'border-slate-300 dark:border-slate-700 hover:border-[#324991]/60 hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".apkg,application/octet-stream,application/zip"
            className="hidden"
            onChange={(e) => pickFile(e.target.files?.[0] || null)}
          />
          {selectedFile ? (
            <div className="space-y-1.5">
              <FileArchive className="w-8 h-8 mx-auto text-emerald-600 dark:text-emerald-400" />
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100 break-all">
                {selectedFile.name}
              </div>
              <div className="text-xs text-slate-500">
                {formatBytes(selectedFile.size)} · Ready to stream locally (no size limit) · Click to change file
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Upload className="w-8 h-8 mx-auto text-slate-400" />
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                Drop your .apkg file here, or click to browse
              </div>
              <div className="text-xs text-slate-500">
                No file size limit — supports 5–6 GB+ ZIP64 Anki (.anki21 &amp; .anki2) packages with full media stored locally
              </div>
            </div>
          )}
        </div>

        {/* Optional name override & Submit */}
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1 min-w-0">
            <label className="block font-semibold mb-1 text-slate-700 dark:text-slate-300">
              Custom Deck Name (optional)
            </label>
            <input
              type="text"
              value={customDeckName}
              disabled={importing}
              onChange={(e) => setCustomDeckName(e.target.value)}
              placeholder="Leave blank to keep original deck names from the .apkg"
              className={`w-full px-3 py-2 rounded-sm border text-xs disabled:opacity-60 ${
                isDark
                  ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-400'
                  : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
              }`}
            />
          </div>
          {importing ? (
            <button
              type="button"
              onClick={handleCancelImport}
              className="h-[34px] px-4 rounded-sm border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel Import</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!selectedFile}
              onClick={() => void handleImport()}
              className="h-[34px] px-5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white font-bold inline-flex items-center justify-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Locally</span>
            </button>
          )}
        </div>

        {/* Live streaming progress bar */}
        {importing && progress && (
          <div className="p-3.5 rounded-sm border border-[#324991]/25 bg-[#324991]/5 dark:bg-blue-500/10 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="inline-flex items-center gap-2 font-semibold text-[#324991] dark:text-blue-300">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>{progress.label}</span>
              </div>
              <span className="font-mono font-bold text-[#324991] dark:text-blue-200 shrink-0">
                {progress.percent}%
              </span>
            </div>
            <div className="w-full h-2 rounded-sm bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#324991] dark:bg-blue-500 transition-all duration-200"
                style={{ width: `${Math.max(2, Math.min(100, progress.percent))}%` }}
              />
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
              <span>
                Cards: {progress.cardsImported.toLocaleString()}
                {progress.totalCards > 0 ? ` / ${progress.totalCards.toLocaleString()}` : ''}
              </span>
              {progress.totalMedia > 0 && (
                <span>
                  Media: {progress.mediaSaved.toLocaleString()} /{' '}
                  {progress.totalMedia.toLocaleString()} ({formatBytes(progress.mediaBytesSaved)})
                </span>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-sm border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {lastSummary && (
          <div className="p-4 rounded-sm border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/25 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-bold text-sm">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  Saved {lastSummary.totalCards.toLocaleString()} cards across{' '}
                  {lastSummary.deckCount} deck(s) locally
                </span>
              </div>
              {onOpenFlashcards && (
                <button
                  type="button"
                  onClick={onOpenFlashcards}
                  className="px-3 py-1 rounded-sm bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                >
                  View in Flashcards
                </button>
              )}
            </div>
            <div className="text-xs text-emerald-900/90 dark:text-emerald-200/90">
              Source: <strong>{lastSummary.fileName}</strong> ({formatBytes(lastSummary.fileSizeBytes)}) · Notes:{' '}
              {lastSummary.totalNotes.toLocaleString()} · Media saved:{' '}
              {lastSummary.mediaCount.toLocaleString()} ({formatBytes(lastSummary.mediaBytesSaved)})
            </div>
            {lastSummary.warnings.length > 0 && (
              <ul className="list-disc pl-5 text-xs text-amber-800 dark:text-amber-300 space-y-0.5 pt-1">
                {lastSummary.warnings.slice(0, 6).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Imported Decks Inventory */}
      <div className={`rounded-sm border overflow-hidden ${surface}`}>
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-800/60">
          <div className="font-bold text-sm flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#324991] dark:text-blue-400" />
            <span>
              Imported .apkg Decks ({decks.length} · {totalImportedCards.toLocaleString()} cards)
            </span>
          </div>
          <button
            type="button"
            onClick={() => void loadDecks()}
            disabled={loadingDecks}
            className="px-2.5 py-1 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 font-semibold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${loadingDecks ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {loadingDecks ? (
          <div className="p-8 text-center text-slate-500">Loading imported decks...</div>
        ) : decks.length === 0 ? (
          <div className="p-10 text-center text-slate-500 space-y-1">
            <FileArchive className="w-7 h-7 mx-auto text-slate-400 mb-2" />
            <div className="font-semibold text-slate-700 dark:text-slate-300">
              No .apkg decks imported on this device yet
            </div>
            <div>Select any Anki package above (even 5–6 GB+) to store all cards and progress locally.</div>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {decks.map((deck) => (
              <div
                key={deck.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-bold text-sm text-slate-900 dark:text-slate-100 break-words flex flex-wrap items-center gap-2">
                    <span>{deck.name}</span>
                    <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded-sm border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300">
                      {deck.storageLocation === 'server' ? 'Server' : 'Local'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-[#324991] dark:text-blue-300">
                      {(deck.cardCount || 0).toLocaleString()} cards
                    </span>
                    {(deck.mediaCount || 0) > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <ImageIcon className="w-3 h-3" />
                        {deck.mediaCount?.toLocaleString()} media
                      </span>
                    )}
                    {deck.sourceFileName && <span>{deck.sourceFileName}</span>}
                    {deck.sizeBytes ? <span>{formatBytes(deck.sizeBytes)}</span> : null}
                    <span>{new Date(deck.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {onOpenFlashcards && (
                    <button
                      type="button"
                      onClick={onOpenFlashcards}
                      className="px-3 py-1.5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white font-semibold cursor-pointer"
                    >
                      Open
                    </button>
                  )}
                  {(deck.storageLocation !== 'server' || isOwner) &&
                    (confirmDeleteId === deck.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingId === deck.id}
                          onClick={() => void handleDeleteDeck(deck)}
                          className="px-2.5 py-1.5 rounded-sm bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {deletingId === deck.id ? 'Removing...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 py-1.5 rounded-sm border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(deck.id)}
                        className="p-1.5 rounded-sm border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                        title="Delete imported deck"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
