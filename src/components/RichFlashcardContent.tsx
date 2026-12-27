/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ArrowDown } from 'lucide-react';
import type { FlashcardFlowStep } from '../types';

export type RichContentFontScale = 'sm' | 'md' | 'lg' | 'xl';

interface RichFlashcardContentProps {
  text: string;
  revealCloze?: boolean;
  align?: 'left' | 'center';
  size?: 'front' | 'back' | 'compact';
  fontScale?: RichContentFontScale;
  tableData?: {
    headers: string[];
    rows: string[][];
  };
  flowchart?: FlashcardFlowStep[];
}

/**
 * Safely parses inline rich formatting into React nodes (NO dangerouslySetInnerHTML):
 *  - **bold**
 *  - *italic*
 *  - __underline__
 *  - ~~strikethrough~~
 *  - ==highlight==
 *  - `inline code`
 *  - {{c1::cloze}} or {{c1::cloze::hint}}
 */
function renderInline(
  input: string,
  revealCloze: boolean,
  keyPrefix: string
): React.ReactNode[] {
  const tokenRegex =
    /(\{\{c\d+::[^:}]+(?:::[^}]+)?\}\}|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|==[^=]+==|`[^`\n]+`|\*[^*\n]+\*)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <React.Fragment key={`${keyPrefix}-t-${idx++}`}>
          {input.slice(lastIndex, match.index)}
        </React.Fragment>
      );
    }

    const token = match[0];
    if (token.startsWith('{{c')) {
      const m = /^\{\{c\d+::([^:}]+)(?:::([^}]+))?\}\}$/.exec(token);
      if (m) {
        const answer = m[1];
        const hint = m[2];
        if (!revealCloze) {
          parts.push(
            <span
              key={`${keyPrefix}-c-${idx++}`}
              className="inline-flex items-center px-2 py-0.5 mx-0.5 rounded-none bg-sky-100/90 dark:bg-sky-900/45 text-[#324991] dark:text-sky-200 font-bold border-0 border-b-2 border-[#324991] dark:border-sky-400"
            >
              [{hint ? hint : '…'}]
            </span>
          );
        } else {
          parts.push(
            <span
              key={`${keyPrefix}-c-${idx++}`}
              className="inline-flex items-center px-2 py-0.5 mx-0.5 rounded-none bg-sky-100/90 dark:bg-sky-900/45 text-[#1e3168] dark:text-sky-100 font-bold border-0 border-b-2 border-[#324991] dark:border-sky-400"
            >
              {answer}
            </span>
          );
        }
      }
    } else if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-bold text-slate-950 dark:text-white">
          {renderInline(token.slice(2, -2), revealCloze, `${keyPrefix}-bi-${idx}`)}
        </strong>
      );
    } else if (token.startsWith('__') && token.endsWith('__')) {
      parts.push(
        <u key={`${keyPrefix}-u-${idx++}`} className="underline underline-offset-4 decoration-[#324991]/70 dark:decoration-blue-400/80 decoration-2">
          {renderInline(token.slice(2, -2), revealCloze, `${keyPrefix}-ui-${idx}`)}
        </u>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      parts.push(
        <del
          key={`${keyPrefix}-s-${idx++}`}
          className="line-through decoration-rose-500/80 dark:decoration-rose-400/80 text-slate-500 dark:text-slate-400"
        >
          {renderInline(token.slice(2, -2), revealCloze, `${keyPrefix}-si-${idx}`)}
        </del>
      );
    } else if (token.startsWith('==') && token.endsWith('==')) {
      parts.push(
        <mark
          key={`${keyPrefix}-h-${idx++}`}
          className="px-1 rounded-sm bg-amber-200/80 dark:bg-amber-500/30 text-slate-900 dark:text-amber-100 font-medium"
        >
          {renderInline(token.slice(2, -2), revealCloze, `${keyPrefix}-hi-${idx}`)}
        </mark>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`${keyPrefix}-code-${idx++}`}
          className="px-1.5 py-0.5 mx-0.5 rounded-sm bg-slate-100 dark:bg-slate-800 text-[#324991] dark:text-blue-300 border border-slate-200 dark:border-slate-700 font-mono text-[0.9em]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={`${keyPrefix}-i-${idx++}`} className="italic">
          {renderInline(token.slice(1, -1), revealCloze, `${keyPrefix}-ii-${idx}`)}
        </em>
      );
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < input.length) {
    parts.push(
      <React.Fragment key={`${keyPrefix}-t-${idx++}`}>
        {input.slice(lastIndex)}
      </React.Fragment>
    );
  }
  return parts;
}

const FLOW_KIND_STYLES: Record<
  NonNullable<FlashcardFlowStep['kind']>,
  string
> = {
  start:
    'bg-[#324991] dark:bg-[#213163] text-white border-[#253770] dark:border-[#3b54a3]',
  step:
    'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-slate-300 dark:border-slate-700',
  decision:
    'bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100 border-amber-300 dark:border-amber-700',
  warning:
    'bg-rose-50 dark:bg-rose-950/40 text-rose-950 dark:text-rose-100 border-rose-300 dark:border-rose-800',
  end:
    'bg-emerald-50 dark:bg-emerald-950/45 text-emerald-950 dark:text-emerald-100 border-emerald-300 dark:border-emerald-700',
};

export const FlashcardFlowchart: React.FC<{
  steps: FlashcardFlowStep[];
  revealCloze?: boolean;
  fontScale?: RichContentFontScale;
}> = ({ steps, revealCloze = true, fontScale = 'md' }) => {
  if (!steps.length) return null;
  const titleSize =
    fontScale === 'sm'
      ? 'text-[13.5px]'
      : fontScale === 'lg'
      ? 'text-[16.5px]'
      : fontScale === 'xl'
      ? 'text-[18px]'
      : 'text-[15px]';
  const detailSize =
    fontScale === 'sm'
      ? 'text-[12.5px]'
      : fontScale === 'lg'
      ? 'text-[15px]'
      : fontScale === 'xl'
      ? 'text-[16.5px]'
      : 'text-[13.5px]';
  return (
    <div className="my-4 w-full max-w-lg mx-auto flex flex-col items-center">
      {steps.map((step, idx) => {
        const kind = step.kind || (idx === 0 ? 'start' : idx === steps.length - 1 ? 'end' : 'step');
        return (
          <React.Fragment key={step.id || `flow-${idx}`}>
            {idx > 0 && (
              <div className="flex flex-col items-center py-1 text-slate-400 dark:text-slate-500">
                {step.branchLabel && (
                  <span className="text-[11px] font-bold uppercase tracking-wide text-[#324991] dark:text-blue-300 bg-[#324991]/8 dark:bg-blue-400/15 px-2 py-0.5 rounded-sm mb-0.5">
                    {step.branchLabel}
                  </span>
                )}
                <ArrowDown className="w-4 h-4" />
              </div>
            )}
            <div
              className={`w-full rounded-sm border px-4 py-3 text-center shadow-2xs ${FLOW_KIND_STYLES[kind]}`}
            >
              <div className={`${titleSize} font-bold leading-snug`}>
                {renderInline(step.title, revealCloze, `flow-t-${idx}`)}
              </div>
              {step.detail && (
                <div
                  className={`${detailSize} leading-relaxed mt-1 ${
                    kind === 'start'
                      ? 'text-white/90'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {renderInline(step.detail, revealCloze, `flow-d-${idx}`)}
                </div>
              )}
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
};

export const FlashcardTable: React.FC<{
  headers: string[];
  rows: string[][];
  revealCloze?: boolean;
  fontScale?: RichContentFontScale;
}> = ({ headers, rows, revealCloze = true, fontScale = 'md' }) => {
  if (!headers.length && !rows.length) return null;
  const tblSize =
    fontScale === 'sm'
      ? 'text-[12.5px]'
      : fontScale === 'lg'
      ? 'text-[15.5px]'
      : fontScale === 'xl'
      ? 'text-[17px]'
      : 'text-[14px]';
  return (
    <div className="my-4 w-full overflow-x-auto rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
      <table className={`w-full text-left border-collapse ${tblSize}`}>
        {headers.length > 0 && (
          <thead>
            <tr className="bg-[#324991] dark:bg-[#213163] text-white">
              {headers.map((h, i) => (
                <th
                  key={`th-${i}`}
                  className="px-3.5 py-2.5 font-bold whitespace-nowrap border-r last:border-r-0 border-white/15"
                >
                  {renderInline(h, revealCloze, `th-${i}`)}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
          {rows.map((row, rIdx) => (
            <tr
              key={`tr-${rIdx}`}
              className={
                rIdx % 2 === 1
                  ? 'bg-slate-50/80 dark:bg-slate-800/35'
                  : 'bg-white dark:bg-slate-900'
              }
            >
              {row.map((cell, cIdx) => (
                <td
                  key={`td-${rIdx}-${cIdx}`}
                  className={`px-3.5 py-2.5 leading-snug border-r last:border-r-0 border-slate-200 dark:border-slate-800 align-top ${
                    cIdx === 0 ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {renderInline(cell, revealCloze, `td-${rIdx}-${cIdx}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/**
 * Parses block-level markdown syntax safely into React elements:
 *  - ```flow ... ``` fenced flowcharts ("Step A -> Step B -> Step C" or one line per node)
 *  - Markdown pipe tables
 *  - Bullet lists (- / • / *)
 *  - Numbered lists (1. / 2.)
 *  - Paragraphs with inline bold/italic/underline/highlight/cloze
 */
export const RichFlashcardContent: React.FC<RichFlashcardContentProps> = ({
  text,
  revealCloze = true,
  align = 'left',
  size = 'back',
  fontScale = 'md',
  tableData,
  flowchart,
}) => {
  const lines = (text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  const textSizeMap: Record<'front' | 'back' | 'compact', Record<RichContentFontScale, string>> = {
    front: {
      sm: 'text-[16.5px] sm:text-[19px] leading-[1.55]',
      md: 'text-[19px] sm:text-[23px] leading-[1.55]',
      lg: 'text-[22px] sm:text-[26px] leading-[1.55]',
      xl: 'text-[25px] sm:text-[30px] leading-[1.55]',
    },
    back: {
      sm: 'text-[14.5px] sm:text-[15.5px] leading-[1.62]',
      md: 'text-[16.5px] sm:text-[18px] leading-[1.65]',
      lg: 'text-[18.5px] sm:text-[20.5px] leading-[1.66]',
      xl: 'text-[21px] sm:text-[23px] leading-[1.66]',
    },
    compact: {
      sm: 'text-[13.5px] leading-[1.58]',
      md: 'text-[15.5px] leading-[1.62]',
      lg: 'text-[17.5px] leading-[1.64]',
      xl: 'text-[19.5px] leading-[1.65]',
    },
  };
  const textSizeClass = textSizeMap[size][fontScale];

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced flowchart block: ```flow ... ```
    if (trimmed.startsWith('```flow')) {
      const flowLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        const fl = lines[i].trim();
        if (fl) flowLines.push(fl);
        i++;
      }
      if (i < lines.length) i++; // skip closing ```
      const parsedSteps: FlashcardFlowStep[] = [];
      flowLines.forEach((fl, sIdx) => {
        if (fl.includes('->')) {
          fl.split('->').forEach((seg) => {
            const clean = seg.trim();
            if (clean) {
              parsedSteps.push({
                id: `if-${sIdx}-${parsedSteps.length}`,
                title: clean,
                kind: parsedSteps.length === 0 ? 'start' : 'step',
              });
            }
          });
        } else {
          const [labelPart, rest] = fl.includes('|') ? fl.split('|').map((s) => s.trim()) : [fl, ''];
          parsedSteps.push({
            id: `if-${sIdx}`,
            title: labelPart,
            detail: rest || undefined,
            kind:
              sIdx === 0
                ? 'start'
                : labelPart.endsWith('?')
                ? 'decision'
                : sIdx === flowLines.length - 1
                ? 'end'
                : 'step',
          });
        }
      });
      if (parsedSteps.length > 0) {
        parsedSteps[parsedSteps.length - 1].kind = 'end';
        blocks.push(
          <FlashcardFlowchart key={`blk-flow-${i}`} steps={parsedSteps} revealCloze={revealCloze} fontScale={fontScale} />
        );
      }
      continue;
    }

    // Markdown table block
    if (trimmed.startsWith('|') && trimmed.includes('|', 1)) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i].trim());
        i++;
      }
      const splitRow = (line: string) =>
        line
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      if (tableLines.length >= 2) {
        const headers = splitRow(tableLines[0]);
        const startRow = /^[\s|:-]+$/.test(tableLines[1]) ? 2 : 1;
        const rows = tableLines.slice(startRow).map(splitRow);
        blocks.push(
          <FlashcardTable
            key={`blk-tbl-${i}`}
            headers={headers}
            rows={rows}
            revealCloze={revealCloze}
            fontScale={fontScale}
          />
        );
        continue;
      }
    }

    // Bullet list block
    if (/^[-•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-•]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul
          key={`blk-ul-${i}`}
          className={`list-disc pl-6 space-y-1.5 text-left mx-auto w-full ${textSizeClass}`}
        >
          {items.map((item, idx) => (
            <li key={`li-${idx}`}>
              {renderInline(item, revealCloze, `ul-${i}-${idx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered list block
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i++;
      }
      blocks.push(
        <ol
          key={`blk-ol-${i}`}
          className={`list-decimal pl-6 space-y-1.5 text-left mx-auto w-full ${textSizeClass}`}
        >
          {items.map((item, idx) => (
            <li key={`oli-${idx}`}>
              {renderInline(item, revealCloze, `ol-${i}-${idx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Horizontal rule divider (--- or ***)
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push(
        <hr
          key={`blk-hr-${i}`}
          className="my-3 border-0 border-t border-slate-200 dark:border-slate-700/80"
        />
      );
      i++;
      continue;
    }

    // Subheading (## or ### Heading)
    if (/^#{1,3}\s+/.test(trimmed)) {
      const level = trimmed.match(/^(#{1,3})\s+/)?.[1].length || 3;
      const headingText = trimmed.replace(/^#{1,3}\s+/, '');
      const headingSize =
        level === 1
          ? fontScale === 'xl'
            ? 'text-[24px]'
            : fontScale === 'lg'
            ? 'text-[21.5px]'
            : fontScale === 'sm'
            ? 'text-[17.5px]'
            : 'text-[19.5px]'
          : level === 2
          ? fontScale === 'xl'
            ? 'text-[22px]'
            : fontScale === 'lg'
            ? 'text-[19.5px]'
            : fontScale === 'sm'
            ? 'text-[16px]'
            : 'text-[17.5px]'
          : fontScale === 'xl'
          ? 'text-[19.5px]'
          : fontScale === 'lg'
          ? 'text-[17.5px]'
          : fontScale === 'sm'
          ? 'text-[14.5px]'
          : 'text-[15.5px]';
      blocks.push(
        <h3
          key={`blk-h-${i}`}
          className={`${headingSize} font-bold tracking-[-0.01em] text-[#324991] dark:text-blue-300 pt-1 ${
            align === 'center' ? 'text-center' : 'text-left'
          }`}
        >
          {renderInline(headingText, revealCloze, `h-${i}`)}
        </h3>
      );
      i++;
      continue;
    }

    // Blockquote (> clinical pearl / callout)
    if (trimmed.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('> ')) {
        quoteLines.push(lines[i].trim().slice(2));
        i++;
      }
      blocks.push(
        <blockquote
          key={`blk-q-${i}`}
          className={`border-l-3 border-[#324991] dark:border-blue-400 pl-3.5 py-1.5 my-2 bg-[#324991]/4 dark:bg-blue-400/8 rounded-r-sm text-slate-800 dark:text-slate-200 text-left ${textSizeClass}`}
        >
          <div className="space-y-1">
            {quoteLines.map((ql, idx) => (
              <p key={`ql-${idx}`}>{renderInline(ql, revealCloze, `q-${i}-${idx}`)}</p>
            ))}
          </div>
        </blockquote>
      );
      continue;
    }

    // Standard paragraph
    blocks.push(
      <p
        key={`blk-p-${i}`}
        className={`${textSizeClass} ${align === 'center' ? 'text-center' : 'text-left'} break-words`}
      >
        {renderInline(trimmed, revealCloze, `p-${i}`)}
      </p>
    );
    i++;
  }

  return (
    <div className="space-y-3 w-full">
      {blocks}
      {tableData && (
        <FlashcardTable
          headers={tableData.headers}
          rows={tableData.rows}
          revealCloze={revealCloze}
          fontScale={fontScale}
        />
      )}
      {flowchart && flowchart.length > 0 && (
        <FlashcardFlowchart steps={flowchart} revealCloze={revealCloze} fontScale={fontScale} />
      )}
    </div>
  );
};
