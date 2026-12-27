/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  X,
  Search,
  Image as ImageIcon,
  Volume2,
  Video,
  FileText,
  Paperclip,
} from 'lucide-react';
import { ExamQuestion } from '../types';

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  questions: ExamQuestion[];
  onSelectQuestion: (question: ExamQuestion) => void;
  isDark?: boolean;
}

export function getQuestionMediaBadges(q: ExamQuestion): Array<{
  type: 'image' | 'audio' | 'video' | 'pdf' | 'other';
  label: string;
}> {
  const counts: Record<'image' | 'audio' | 'video' | 'pdf' | 'other', number> = {
    image: 0,
    audio: 0,
    video: 0,
    pdf: 0,
    other: 0,
  };

  const seenIds = new Set<string>();
  const addAtt = (mediaId: string, mediaType?: string) => {
    if (seenIds.has(mediaId)) return;
    seenIds.add(mediaId);
    if (mediaType === 'audio') counts.audio += 1;
    else if (mediaType === 'video') counts.video += 1;
    else if (mediaType === 'pdf') counts.pdf += 1;
    else if (mediaType === 'image' || mediaType === 'diagram') counts.image += 1;
    else counts.other += 1;
  };

  if (Array.isArray(q.media)) {
    for (const att of q.media) {
      if (att) addAtt(att.mediaId, att.mediaType);
    }
  }
  if (Array.isArray(q.options)) {
    for (const opt of q.options) {
      if (Array.isArray(opt?.media)) {
        for (const att of opt.media) {
          if (att) addAtt(att.mediaId, att.mediaType);
        }
      }
    }
  }
  if (counts.image === 0 && typeof q.imageUrl === 'string' && q.imageUrl.trim().length > 0) {
    counts.image = 1;
  }

  const badges: Array<{
    type: 'image' | 'audio' | 'video' | 'pdf' | 'other';
    label: string;
  }> = [];
  if (counts.image > 0) {
    badges.push({
      type: 'image',
      label: counts.image > 1 ? `${counts.image} Images` : 'Image',
    });
  }
  if (counts.audio > 0) {
    badges.push({
      type: 'audio',
      label: counts.audio > 1 ? `${counts.audio} Audio` : 'Audio',
    });
  }
  if (counts.video > 0) {
    badges.push({
      type: 'video',
      label: counts.video > 1 ? `${counts.video} Video` : 'Video',
    });
  }
  if (counts.pdf > 0) {
    badges.push({
      type: 'pdf',
      label: counts.pdf > 1 ? `${counts.pdf} PDFs` : 'PDF',
    });
  }
  if (counts.other > 0) {
    badges.push({
      type: 'other',
      label: counts.other > 1 ? `${counts.other} Files` : 'File',
    });
  }
  return badges;
}

export const SearchModal: React.FC<SearchModalProps> = ({
  isOpen,
  onClose,
  questions,
  onSelectQuestion,
  isDark,
}) => {
  const [query, setQuery] = useState('');

  if (!isOpen) return null;

  const lowerQuery = query.toLowerCase();
  const results = questions.filter(
    (q) =>
      q.stem.toLowerCase().includes(lowerQuery) ||
      q.highYieldTopic.toLowerCase().includes(lowerQuery) ||
      q.system.toLowerCase().includes(lowerQuery) ||
      q.id.toLowerCase().includes(lowerQuery) ||
      (Array.isArray(q.tags) &&
        q.tags.some((tag) => tag.toLowerCase().includes(lowerQuery)))
  );

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs font-arial-greek"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-xl rounded-md border shadow-2xl flex flex-col overflow-hidden max-h-[80vh] ${
          isDark
            ? 'bg-slate-900 border-slate-700 text-slate-100'
            : 'bg-white border-slate-300 text-slate-900'
        }`}
      >
        <div className="flex items-center justify-between px-4 py-3 bg-[#1963b3] text-white">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-blue-200" />
            <h3 className="text-xs font-bold uppercase tracking-wider">Search QBank</h3>
          </div>
          <button onClick={onClose} className="text-white hover:text-blue-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-200 dark:border-slate-800">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search diseases, topics, tags, symptoms, drugs (e.g. ECG, murmur, CT)..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
              className={`w-full pl-9 pr-3 py-2 text-xs rounded border focus:outline-hidden focus:ring-1 focus:ring-blue-500 ${
                isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
              }`}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {query.trim().length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-400">
              Type keywords to search across all questions, systems, tags, and explanations.
            </div>
          ) : results.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-400">
              No questions found matching "{query}".
            </div>
          ) : (
            results.map((q, idx) => {
              const mediaBadges = getQuestionMediaBadges(q);
              return (
                <div
                  key={`${q.id}-${idx}`}
                  onClick={() => {
                    onSelectQuestion(q);
                    onClose();
                  }}
                  className="p-3 rounded border border-slate-200 dark:border-slate-800 hover:border-blue-500 hover:bg-blue-50/50 dark:hover:bg-blue-950/40 cursor-pointer transition-colors text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-[#1963b3] dark:text-blue-400">
                        {q.id}
                      </span>
                      {mediaBadges.map((b) => (
                        <span
                          key={b.type}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-blue-100 dark:bg-blue-900/50 text-[#1963b3] dark:text-blue-300 text-[10px] font-bold"
                        >
                          {b.type === 'image' && <ImageIcon className="w-3 h-3" />}
                          {b.type === 'audio' && <Volume2 className="w-3 h-3" />}
                          {b.type === 'video' && <Video className="w-3 h-3" />}
                          {b.type === 'pdf' && <FileText className="w-3 h-3" />}
                          {b.type === 'other' && <Paperclip className="w-3 h-3" />}
                          {b.label}
                        </span>
                      ))}
                    </div>
                    <span className="text-[10px] text-slate-400">{q.system}</span>
                  </div>
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    {q.highYieldTopic}
                  </div>
                  <p className="text-[11px] text-slate-500 line-clamp-2">{q.stem}</p>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
