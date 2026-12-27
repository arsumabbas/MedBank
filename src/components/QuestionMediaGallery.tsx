/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileText,
  Paperclip,
  Video as VideoIcon,
  Volume2,
  ZoomIn,
} from 'lucide-react';
import type {
  ExamQuestion,
  QuestionMediaAttachment,
  QuestionMediaPlacement,
} from '../types';
import { getQuestionMediaByPlacement } from '../lib/questionHelpers';

export interface QuestionMediaGalleryProps {
  question: Pick<
    ExamQuestion,
    'id' | 'media' | 'imageUrl' | 'imageCaption' | 'options'
  >;
  placement: QuestionMediaPlacement;
  optionId?: string;
  qbankSlug?: string | null;
  isDark?: boolean;
  compact?: boolean;
  onZoomImage?: (url: string, caption?: string) => void;
}

const SAFE_BARE_MEDIA_FILE_RE =
  /^[a-zA-Z0-9._-]+\.(?:png|jpe?g|webp|gif|svg|bmp|mp3|wav|m4a|aac|ogg|mp4|webm|mov|pdf)$/i;
const SAFE_RELATIVE_MEDIA_PATH_RE =
  /^(?:\.\/)?((?:images|media|assets)\/[a-zA-Z0-9._/-]+)$/i;

function buildMediaAssetApiUrl(
  rawFilename: string,
  qbankSlug?: string | null
): string | null {
  const clean =
    rawFilename
      .trim()
      .replace(/^media:\/\//i, '')
      .split(/[?#]/)[0]
      .split('/')
      .pop() || '';
  if (!clean || clean.includes('..') || !/^[a-zA-Z0-9._-]+$/.test(clean)) {
    return null;
  }
  const slugParam = qbankSlug ? `&slug=${encodeURIComponent(qbankSlug)}` : '';
  return `/api/media/asset?filename=${encodeURIComponent(clean)}${slugParam}`;
}

function normalizeMediaCandidate(
  raw: string | null | undefined,
  qbankSlug?: string | null
): string | null {
  const candidate = String(raw || '').trim();
  if (!candidate) return null;
  if (/^(javascript|vbscript|data:text\/html)/i.test(candidate)) {
    return null;
  }
  if (candidate.startsWith('media://')) {
    return buildMediaAssetApiUrl(candidate.slice('media://'.length), qbankSlug);
  }
  if (
    candidate.startsWith('blob:') ||
    candidate.startsWith('/') ||
    /^https?:\/\//i.test(candidate) ||
    /^data:(image|audio|video|application\/pdf)[;,]/i.test(candidate)
  ) {
    return candidate;
  }
  const relMatch = candidate.match(SAFE_RELATIVE_MEDIA_PATH_RE);
  if (relMatch && !candidate.includes('..')) {
    return `/${relMatch[1]}`;
  }
  if (SAFE_BARE_MEDIA_FILE_RE.test(candidate)) {
    return buildMediaAssetApiUrl(candidate, qbankSlug);
  }
  return null;
}

export function resolveSafeMediaCandidates(
  attachment: Pick<QuestionMediaAttachment, 'objectUrl' | 'url'> &
    Partial<Pick<QuestionMediaAttachment, 'filename' | 'metadata'>>,
  qbankSlug?: string | null
): string[] {
  const candidates: string[] = [];
  const pushUnique = (u: string | null) => {
    if (u && !candidates.includes(u)) {
      candidates.push(u);
    }
  };

  pushUnique(normalizeMediaCandidate(attachment.objectUrl, qbankSlug));
  pushUnique(normalizeMediaCandidate(attachment.url, qbankSlug));

  const metaObj =
    attachment.metadata && typeof attachment.metadata === 'object'
      ? (attachment.metadata as Record<string, unknown>)
      : null;
  if (metaObj) {
    if (typeof metaObj.publicUrl === 'string') {
      pushUnique(normalizeMediaCandidate(metaObj.publicUrl, qbankSlug));
    }
    if (typeof metaObj.url === 'string') {
      pushUnique(normalizeMediaCandidate(metaObj.url, qbankSlug));
    }
    if (typeof metaObj.storagePath === 'string') {
      pushUnique(buildMediaAssetApiUrl(metaObj.storagePath, qbankSlug));
    }
  }

  // Only add filename-based server asset fallback when the attachment actually has a
  // source URL/objectUrl (keeps intentionally unbacked fallback fixtures returning []).
  if (
    candidates.length > 0 &&
    typeof attachment.filename === 'string' &&
    attachment.filename.trim()
  ) {
    pushUnique(buildMediaAssetApiUrl(attachment.filename, qbankSlug));
  }

  return candidates;
}

export function resolveSafeMediaUrl(
  attachment: Pick<QuestionMediaAttachment, 'objectUrl' | 'url'> &
    Partial<Pick<QuestionMediaAttachment, 'filename' | 'metadata'>>,
  qbankSlug?: string | null
): string | null {
  return resolveSafeMediaCandidates(attachment, qbankSlug)[0] ?? null;
}

export function formatDurationLabel(seconds?: number | null): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const QuestionMediaGallery: React.FC<QuestionMediaGalleryProps> = ({
  question,
  placement,
  optionId,
  qbankSlug = null,
  isDark = false,
  compact = false,
  onZoomImage,
}) => {
  const attachments = getQuestionMediaByPlacement(question, placement, optionId);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const [expandedTranscripts, setExpandedTranscripts] = useState<Record<string, boolean>>({});

  if (attachments.length === 0) {
    return null;
  }

  const markFailedUrl = (failureKey: string) => {
    setFailedUrls((prev) => (prev[failureKey] ? prev : { ...prev, [failureKey]: true }));
  };

  const toggleTranscript = (e: React.MouseEvent, mediaId: string) => {
    e.stopPropagation();
    setExpandedTranscripts((prev) => ({ ...prev, [mediaId]: !prev[mediaId] }));
  };

  const stopOptPropagation = (e: React.SyntheticEvent) => {
    if (placement === 'option') {
      e.stopPropagation();
    }
  };

  const borderCls = isDark ? 'border-slate-700 bg-slate-900/70' : 'border-slate-200 bg-slate-50';
  const mutedTextCls = isDark ? 'text-slate-300' : 'text-slate-600';
  const headingTextCls = isDark ? 'text-slate-100' : 'text-slate-800';

  const gridCls = compact
    ? 'mt-2 flex flex-wrap gap-2'
    : attachments.length > 1
    ? 'my-4 grid grid-cols-1 md:grid-cols-2 gap-4'
    : 'my-4 space-y-4';

  return (
    <div
      className={gridCls}
      data-media-placement={placement}
      onClick={placement === 'option' ? stopOptPropagation : undefined}
    >
      {attachments.map((att, idx) => {
        const key = `${question.id}::${att.mediaId}_${idx}`;
        const candidates = resolveSafeMediaCandidates(att, qbankSlug);
        const safeUrl = candidates.find((u) => !failedUrls[`${key}::${u}`]) ?? null;
        const isBroken = !safeUrl;
        const isVisual = att.mediaType === 'image' || att.mediaType === 'diagram';
        const durationLabel = formatDurationLabel(att.durationSeconds);
        const transcriptOpen = Boolean(expandedTranscripts[key]);

        if (isBroken) {
          return (
            <div
              key={key}
              className={`border rounded p-3 flex items-start gap-2.5 text-xs ${borderCls} ${mutedTextCls}`}
              data-media-fallback={att.mediaId}
            >
              <AlertTriangle size={15} className="shrink-0 text-amber-500 mt-0.5" />
              <div className="min-w-0">
                <div className={`font-semibold ${headingTextCls}`}>
                  Media asset unavailable ({att.filename || att.mediaId})
                </div>
                {att.caption && <div className="mt-0.5 italic">{att.caption}</div>}
                {att.transcript && (
                  <div className="mt-1.5 whitespace-pre-wrap">{att.transcript}</div>
                )}
              </div>
            </div>
          );
        }

        if (isVisual && safeUrl) {
          return (
            <figure
              key={key}
              className={`border rounded overflow-hidden ${borderCls} ${
                compact ? 'max-w-xs' : attachments.length === 1 ? 'inline-block max-w-full' : 'w-full'
              }`}
            >
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  if (onZoomImage) {
                    onZoomImage(safeUrl, att.caption || att.altText || att.filename);
                  }
                }}
                className={`relative group ${onZoomImage ? 'cursor-zoom-in' : ''}`}
              >
                <img
                  src={safeUrl}
                  alt={att.altText || att.caption || `Clinical ${att.mediaType}: ${att.filename}`}
                  referrerPolicy="no-referrer"
                  onError={() => markFailedUrl(`${key}::${safeUrl}`)}
                  className={
                    compact
                      ? 'max-h-32 w-auto object-contain bg-white'
                      : 'max-h-80 w-full object-contain bg-black/5'
                  }
                />
                {onZoomImage && (
                  <span
                    className="absolute bottom-2 right-2 bg-black/70 text-white text-[11px] px-2 py-1 rounded flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <ZoomIn size={12} /> Enlarge
                  </span>
                )}
              </div>
              {(att.caption || att.transcript) && (
                <figcaption className={`px-3 py-2 text-xs border-t ${isDark ? 'border-slate-700' : 'border-slate-200'} ${mutedTextCls}`}>
                  {att.caption && <div className="italic">{att.caption}</div>}
                  {att.transcript && (
                    <div className="mt-1">
                      <button
                        type="button"
                        onClick={(e) => toggleTranscript(e, key)}
                        className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                      >
                        {transcriptOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                        {transcriptOpen ? 'Hide description' : 'Show image notes'}
                      </button>
                      {transcriptOpen && (
                        <p className="mt-1 whitespace-pre-wrap">{att.transcript}</p>
                      )}
                    </div>
                  )}
                </figcaption>
              )}
            </figure>
          );
        }

        if (att.mediaType === 'audio' && safeUrl) {
          return (
            <div key={key} className={`border rounded p-3 space-y-2 ${borderCls}`}>
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className={`flex items-center gap-1.5 font-semibold ${headingTextCls}`}>
                  <Volume2 size={14} className="text-blue-600 shrink-0" />
                  <span className="truncate">{att.caption || att.filename}</span>
                </div>
                {durationLabel && (
                  <span className={`font-mono text-[11px] ${mutedTextCls}`}>
                    {durationLabel}
                  </span>
                )}
              </div>
              <audio
                controls
                preload="metadata"
                src={safeUrl}
                onError={() => markFailedUrl(`${key}::${safeUrl}`)}
                className="w-full h-9"
              />
              {att.transcript && (
                <div className="text-xs">
                  <button
                    type="button"
                    onClick={(e) => toggleTranscript(e, key)}
                    className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                  >
                    {transcriptOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    {transcriptOpen ? 'Hide transcript' : 'Show audio transcript'}
                  </button>
                  {transcriptOpen && (
                    <p className={`mt-1 whitespace-pre-wrap ${mutedTextCls}`}>
                      {att.transcript}
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        }

        if (att.mediaType === 'video' && safeUrl) {
          return (
            <div key={key} className={`border rounded overflow-hidden ${borderCls}`}>
              <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs border-b border-slate-200/70">
                <div className={`flex items-center gap-1.5 font-semibold ${headingTextCls}`}>
                  <VideoIcon size={14} className="text-blue-600 shrink-0" />
                  <span className="truncate">{att.caption || att.filename}</span>
                </div>
                {durationLabel && (
                  <span className={`font-mono text-[11px] ${mutedTextCls}`}>
                    {durationLabel}
                  </span>
                )}
              </div>
              <video
                controls
                preload="metadata"
                src={safeUrl}
                onError={() => markFailedUrl(`${key}::${safeUrl}`)}
                className={compact ? 'max-h-40 w-full bg-black' : 'max-h-80 w-full bg-black'}
              />
              {att.transcript && (
                <div className="px-3 py-2 text-xs">
                  <button
                    type="button"
                    onClick={(e) => toggleTranscript(e, key)}
                    className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                  >
                    {transcriptOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    {transcriptOpen ? 'Hide transcript' : 'Show video transcript'}
                  </button>
                  {transcriptOpen && (
                    <p className={`mt-1 whitespace-pre-wrap ${mutedTextCls}`}>
                      {att.transcript}
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        }

        if (att.mediaType === 'pdf' && safeUrl) {
          return (
            <div key={key} className={`border rounded p-3 flex items-center justify-between gap-3 ${borderCls}`}>
              <div className="flex items-start gap-2.5 min-w-0">
                <FileText size={18} className="text-red-600 shrink-0 mt-0.5" />
                <div className="min-w-0 text-xs">
                  <div className={`font-semibold truncate ${headingTextCls}`}>
                    {att.caption || att.filename}
                  </div>
                  <div className={mutedTextCls}>PDF Document ({att.filename})</div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 text-xs">
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={stopOptPropagation}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-blue-600 text-blue-600 hover:bg-blue-50 font-medium"
                >
                  <ExternalLink size={12} /> Open PDF
                </a>
                <a
                  href={safeUrl}
                  download={att.filename || 'clinical-document.pdf'}
                  onClick={stopOptPropagation}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 hover:bg-slate-100 font-medium"
                >
                  <Download size={12} /> Save
                </a>
              </div>
            </div>
          );
        }

        return (
          <div key={key} className={`border rounded p-3 flex items-center justify-between gap-3 ${borderCls}`}>
            <div className="flex items-start gap-2.5 min-w-0">
              <Paperclip size={16} className="text-slate-500 shrink-0 mt-0.5" />
              <div className="min-w-0 text-xs">
                <div className={`font-semibold truncate ${headingTextCls}`}>
                  {att.caption || att.filename}
                </div>
                <div className={mutedTextCls}>
                  {att.mimeType || 'Attachment'} ({att.filename})
                </div>
              </div>
            </div>
            {safeUrl && (
              <a
                href={safeUrl}
                download={att.filename || 'attachment'}
                onClick={stopOptPropagation}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 hover:bg-slate-100 text-xs font-medium shrink-0"
              >
                <Download size={12} /> Download
              </a>
            )}
          </div>
        );
      })}
    </div>
  );
};
