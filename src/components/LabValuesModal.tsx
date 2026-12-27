/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { X, Search, BookOpen, Layers } from 'lucide-react';
import { LAB_VALUES_DATA } from '../data/labValues';

interface LabValuesModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDark?: boolean;
}

export const LabValuesModal: React.FC<LabValuesModalProps> = ({ isOpen, onClose, isDark }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  if (!isOpen) return null;

  const categories = ['All', ...LAB_VALUES_DATA.map((c) => c.name)];

  const filteredCategories = LAB_VALUES_DATA.map((cat) => {
    if (selectedCategory !== 'All' && cat.name !== selectedCategory) {
      return null;
    }
    const matchingItems = cat.items.filter(
      (item) =>
        item.test.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.conventional.toLowerCase().includes(searchTerm.toLowerCase())
    );
    if (matchingItems.length === 0) return null;
    return {
      ...cat,
      items: matchingItems,
    };
  }).filter(Boolean);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs font-arial-greek"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-4xl max-h-[90dvh] rounded-md shadow-2xl flex flex-col border ${
          isDark
            ? 'bg-slate-900 border-slate-700 text-slate-100'
            : 'bg-white border-slate-300 text-slate-900'
        }`}
      >
        {/* Header - Authentic USMLE / UWorld Blue Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#1b4e89] text-white rounded-t-md shrink-0">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-blue-200" />
            <h2 className="text-sm font-bold tracking-wide">USMLE Laboratory Reference Values</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-blue-100 hover:text-white hover:bg-blue-800 rounded transition-colors"
            title="Close Lab Values (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Category Filter Toolbar */}
        <div
          className={`p-3 border-b flex flex-col sm:flex-row gap-2 items-center justify-between ${
            isDark ? 'bg-slate-800/80 border-slate-700' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search tests (e.g., Sodium, Troponin, CSF)..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={`w-full pl-9 pr-3 py-1.5 text-xs rounded border focus:outline-hidden focus:ring-1 focus:ring-blue-500 ${
                isDark
                  ? 'bg-slate-900 border-slate-700 text-white placeholder-slate-400'
                  : 'bg-white border-slate-300 text-slate-900 placeholder-slate-500'
              }`}
              autoFocus
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto py-1 scrollbar-none">
            <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden sm:inline" />
            {categories.slice(0, 5).map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`text-xs px-2.5 py-1 rounded font-medium whitespace-nowrap transition-colors ${
                  selectedCategory === cat
                    ? 'bg-[#1b4e89] text-white shadow-xs'
                    : isDark
                    ? 'text-slate-300 hover:bg-slate-700'
                    : 'text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat === 'All' ? 'All Sections' : cat.split(' ')[0]}
              </button>
            ))}
          </div>
        </div>

        {/* Content Table */}
        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          {filteredCategories.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-xs">
              No laboratory reference values found matching "{searchTerm}".
            </div>
          ) : (
            filteredCategories.map((category) => (
              <div key={category!.name} className="space-y-2">
                <div className="flex items-center justify-between border-b pb-1 border-blue-600/30">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#1b4e89] dark:text-blue-400">
                    {category!.name}
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    {category!.items.length} items
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr
                        className={`text-[11px] uppercase font-semibold ${
                          isDark ? 'text-slate-400 bg-slate-800' : 'text-slate-500 bg-slate-100'
                        }`}
                      >
                        <th className="py-1.5 px-3 border border-slate-200 dark:border-slate-700">
                          Laboratory Test
                        </th>
                        <th className="py-1.5 px-3 border border-slate-200 dark:border-slate-700">
                          Conventional Reference Range
                        </th>
                        <th className="py-1.5 px-3 border border-slate-200 dark:border-slate-700">
                          SI Units
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {category!.items.map((row, idx) => (
                        <tr
                          key={row.test}
                          className={`border-b transition-colors ${
                            idx % 2 === 0
                              ? isDark
                                ? 'bg-slate-900/60'
                                : 'bg-white'
                              : isDark
                              ? 'bg-slate-800/40'
                              : 'bg-slate-50/80'
                          } hover:bg-blue-50/40 dark:hover:bg-blue-950/40`}
                        >
                          <td className="py-1.5 px-3 font-medium border border-slate-200 dark:border-slate-700">
                            {row.test}
                          </td>
                          <td className="py-1.5 px-3 font-mono text-[11px] border border-slate-200 dark:border-slate-700">
                            {row.conventional}
                          </td>
                          <td className="py-1.5 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                            {row.si}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div
          className={`px-4 py-2 text-right border-t text-xs ${
            isDark ? 'bg-slate-800/50 border-slate-700' : 'bg-slate-100 border-slate-200'
          }`}
        >
          <button
            onClick={onClose}
            className="px-4 py-1 text-xs font-medium text-white bg-[#1b4e89] hover:bg-blue-800 rounded transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
