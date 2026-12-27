/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import mammoth from 'mammoth';
import {
  getOptionLabel,
  parseClinicalVitalsInput,
  parseOptionLabelToIndex,
  sanitizeSlug,
} from './schema.mjs';

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function htmlFragmentToText(html) {
  const withBreaks = String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/li>\s*<li>/gi, '\n• ')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(withBreaks)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
    .join('\n')
    .trim();
}

function parseTableHtml(tableHtml) {
  const rows = [];
  const rowMatches = tableHtml.match(/<tr[\s\S]*?<\/tr>/gi) || [];
  for (const rowHtml of rowMatches) {
    const cells = [];
    const cellRegex = /<(t[hd])[^>]*>([\s\S]*?)<\/\1>/gi;
    let m;
    while ((m = cellRegex.exec(rowHtml)) !== null) {
      cells.push(htmlFragmentToText(m[2]).replace(/\s*\n\s*/g, ' ').trim());
    }
    if (cells.length > 0) {
      rows.push(cells);
    }
  }
  return rows;
}

function parseMammothHtmlBlocks(html) {
  const tokens = [];
  let cursor = 0;
  const blockRegex = /<(table|p|h[1-6]|ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let match;

  while ((match = blockRegex.exec(html)) !== null) {
    const between = html.slice(cursor, match.index).trim();
    if (between) {
      const text = htmlFragmentToText(between);
      if (text) tokens.push({ type: 'paragraph', text, images: [] });
    }
    cursor = match.index + match[0].length;

    const tag = match[1].toLowerCase();
    const inner = match[2];

    if (tag === 'table') {
      const rows = parseTableHtml(match[0]);
      tokens.push({ type: 'table', rows });
      continue;
    }

    const images = [];
    const imgRegex = /<img\b[^>]*data-docx-img-id="([^"]+)"[^>]*>/gi;
    let imgMatch;
    while ((imgMatch = imgRegex.exec(inner)) !== null) {
      images.push(imgMatch[1]);
    }

    if (tag === 'ul' || tag === 'ol') {
      const liMatches = inner.match(/<li[^>]*>[\s\S]*?<\/li>/gi) || [];
      for (const li of liMatches) {
        const liText = htmlFragmentToText(li);
        if (liText) tokens.push({ type: 'paragraph', text: liText, images: [] });
      }
      if (images.length > 0) {
        tokens.push({ type: 'paragraph', text: '', images });
      }
      continue;
    }

    const cleanedInner = inner.replace(/<img\b[^>]*>/gi, '');
    const text = htmlFragmentToText(cleanedInner);
    if (text || images.length > 0) {
      tokens.push({ type: 'paragraph', text, images });
    }
  }

  const trailing = html.slice(cursor).trim();
  if (trailing) {
    const text = htmlFragmentToText(trailing);
    if (text) tokens.push({ type: 'paragraph', text, images: [] });
  }

  return tokens;
}

function mimeToExt(contentType) {
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('png')) return '.png';
  if (ct.includes('jpeg') || ct.includes('jpg')) return '.jpg';
  if (ct.includes('webp')) return '.webp';
  if (ct.includes('gif')) return '.gif';
  if (ct.includes('svg')) return '.svg';
  if (ct.includes('bmp')) return '.bmp';
  return '.png';
}

function isSeparatorLine(text) {
  const t = text.trim();
  return /^={3,}$/.test(t) || /^-{3,}$/.test(t);
}

const META_LABEL_MAP = {
  'qbank slug': 'slug',
  slug: 'slug',
  'qbank name': 'name',
  name: 'name',
  title: 'name',
  step: 'step',
  version: 'version',
  description: 'description',
};

const QUESTION_LABEL_MAP = {
  id: 'id',
  'question id': 'id',
  question_id: 'id',
  step: 'step',
  subject: 'subject',
  system: 'system',
  topic: 'topic',
  'high yield topic': 'topic',
  'high-yield topic': 'topic',
  difficulty: 'difficulty',
  'question type': 'question_type',
  question_type: 'question_type',
  tags: 'tags',
  'randomize options': 'randomize_options',
  randomize_options: 'randomize_options',
  vignette: 'vignette',
  stem: 'vignette',
  'clinical vignette': 'vignette',
  question: 'vignette',
  vitals: 'vitals',
  'clinical vitals': 'vitals',
  'lab findings': 'labs',
  'lab table': 'labs',
  labs: 'labs',
  'laboratory findings': 'labs',
  options: 'options',
  choices: 'options',
  'answer choices': 'options',
  'correct answer': 'correct_answer',
  answer: 'correct_answer',
  correct: 'correct_answer',
  explanation: 'explanation',
  'detailed explanation': 'explanation',
  'incorrect options': 'incorrect_options',
  'incorrect explanations': 'incorrect_options',
  'incorrect choices': 'incorrect_options',
  'incorrect options explanation': 'incorrect_options',
  'learning objective': 'learning_objective',
  'educational objective': 'learning_objective',
  objective: 'learning_objective',
  'comparison table': 'comparison_table',
  image: 'image',
  'image filename': 'image',
  image_filename: 'image',
  'image caption': 'image_caption',
  image_caption: 'image_caption',
  caption: 'image_caption',
  media: 'media',
  media_json: 'media',
  references: 'references',
  reference: 'references',
};

function matchLabelLine(line) {
  const m = line.match(/^([A-Za-z][A-Za-z0-9\s_-]{1,34})\s*:\s*(.*)$/);
  if (!m) return null;
  const rawLabel = m[1].trim().replace(/\s+/g, ' ').toLowerCase();
  const rest = m[2].trim();
  return { rawLabel, originalLabel: m[1].trim(), rest };
}

function classifyAndConvertTable(rows, currentSection, qId, parseIssues) {
  if (!rows || rows.length === 0) {
    parseIssues.push({
      severity: 'error',
      code: 'EMPTY_WORD_TABLE',
      questionId: qId,
      field: 'table',
      message: `${qId || 'Question block'}: contains an empty Word table.`,
    });
    return null;
  }

  const colCount = rows[0].length;
  const ragged = rows.some((r) => r.length !== colCount);
  if (ragged || colCount < 2) {
    parseIssues.push({
      severity: 'error',
      code: 'MALFORMED_WORD_TABLE',
      questionId: qId,
      field: 'table',
      message: `${qId || 'Question block'}: Word table has inconsistent or insufficient columns (expected uniform >= 2 columns, first row has ${colCount}).`,
    });
    return null;
  }

  const headers = rows[0].map((h) => h.trim());
  const headerLower = headers.map((h) => h.toLowerCase());
  const dataRows = rows.slice(1);

  if (dataRows.length === 0) {
    parseIssues.push({
      severity: 'error',
      code: 'HEADER_ONLY_WORD_TABLE',
      questionId: qId,
      field: 'table',
      message: `${qId || 'Question block'}: Word table has headers (${headers.join(' | ')}) but zero data rows.`,
    });
    return null;
  }

  if (currentSection === 'vitals') {
    if (colCount === 2) {
      const joined = rows.map((r) => `${r[0]}: ${r[1]}`).join('; ');
      const parsed = parseClinicalVitalsInput(joined);
      if (parsed.errors.length > 0) {
        parseIssues.push({
          severity: 'error',
          code: 'INVALID_VITALS_TABLE',
          questionId: qId,
          field: 'clinical_vitals_json',
          message: `${qId || 'Question block'}: ${parsed.errors.join('; ')}`,
        });
        return null;
      }
      return { kind: 'vitals', value: parsed.vitals };
    }
    if (rows.length === 2) {
      const joined = headers.map((h, i) => `${h}: ${rows[1][i]}`).join('; ');
      const parsed = parseClinicalVitalsInput(joined);
      if (parsed.errors.length > 0) {
        parseIssues.push({
          severity: 'error',
          code: 'INVALID_VITALS_TABLE',
          questionId: qId,
          field: 'clinical_vitals_json',
          message: `${qId || 'Question block'}: ${parsed.errors.join('; ')}`,
        });
        return null;
      }
      return { kind: 'vitals', value: parsed.vitals };
    }
  }

  const looksLikeLabTable =
    currentSection === 'labs' ||
    ((currentSection === 'vignette' || currentSection === 'vitals' || currentSection === null) &&
      colCount === 3 &&
      headerLower.some((h) => /test|lab|parameter|analyte/.test(h)) &&
      headerLower.some((h) => /value|result/.test(h)));

  if (looksLikeLabTable) {
    if (colCount !== 3) {
      parseIssues.push({
        severity: 'error',
        code: 'INVALID_LAB_WORD_TABLE_COLUMNS',
        questionId: qId,
        field: 'lab_table_json',
        message: `${qId || 'Question block'}: Lab Findings table must have 3 columns (Test | Result | Reference Range), found ${colCount}.`,
      });
      return null;
    }
    const items = dataRows.map((r) => ({
      test: r[0],
      value: r[1],
      reference: r[2],
    }));
    return { kind: 'lab_table', value: items };
  }

  if (
    currentSection === 'comparison_table' ||
    currentSection === 'explanation' ||
    currentSection === 'learning_objective'
  ) {
    return {
      kind: 'comparison_table',
      value: {
        headers,
        rows: dataRows,
      },
    };
  }

  parseIssues.push({
    severity: 'error',
    code: 'AMBIGUOUS_WORD_TABLE',
    questionId: qId,
    field: 'table',
    message: `${qId || 'Question block'}: found a Word table (${headers.join(' | ')}) inside section "${currentSection || 'none'}". Place lab tables under "Lab Findings:" (3 columns) or comparison tables under "Comparison Table:" / "Explanation:".`,
  });
  return null;
}

/**
 * Matches dynamic option lines safely without misinterpreting medical abbreviations like "Dr. Smith" in prose:
 * - Single uppercase/lowercase option letters A. .. Z. (when outside explanation/incorrect_options)
 * - Multi-letter Excel labels AA. .. ZZ. (all uppercase, or any inside 'options' section)
 * - Stable option IDs like opt_01. or opt_01)
 */
function matchOptionLine(line, currentSection) {
  const m = line.match(/^(opt_[A-Za-z0-9_-]+|[A-Z]{1,3}|[a-z])\s*[.)]\s+(.+)$/);
  if (!m) return null;
  const rawToken = m[1];
  const text = m[2].trim();
  if (!text) return null;

  if (rawToken.startsWith('opt_')) {
    return { optionId: rawToken, text };
  }

  if (rawToken.length === 1) {
    return { optionId: rawToken.toUpperCase(), text };
  }

  // Multi-letter tokens like AA, AB, AC (only when all uppercase or already inside options section)
  if (rawToken === rawToken.toUpperCase() || currentSection === 'options') {
    const idx = parseOptionLabelToIndex(rawToken);
    if (idx >= 0) {
      return { optionId: getOptionLabel(idx), text };
    }
  }
  return null;
}

function sectionToMediaPlacement(currentSection, activeOptionId) {
  if (currentSection === 'options' && activeOptionId) {
    return { placement: 'option', optionId: activeOptionId };
  }
  if (
    currentSection === 'explanation' ||
    currentSection === 'comparison_table' ||
    currentSection === 'incorrect_options' ||
    currentSection === 'learning_objective'
  ) {
    return { placement: 'explanation', optionId: null };
  }
  if (currentSection === 'references') {
    return { placement: 'reference', optionId: null };
  }
  return { placement: 'stem', optionId: null };
}

export async function parseDocxQBank(docxPath, { mediaOutputDir }) {
  const absDocx = path.resolve(docxPath);
  const extractedImages = new Map(); // tempImgId -> { buffer, ext, contentType }
  let imgCounter = 0;

  const result = await mammoth.convertToHtml(
    { path: absDocx },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        imgCounter += 1;
        const imgId = `img_${imgCounter}`;
        const buffer = await image.read();
        const ext = mimeToExt(image.contentType);
        extractedImages.set(imgId, {
          buffer,
          ext,
          contentType: image.contentType || 'image/png',
        });
        return {
          src: `docx-embedded://${imgId}`,
          'data-docx-img-id': imgId,
        };
      }),
    }
  );

  const parseIssues = [];
  for (const msg of result.messages || []) {
    if (msg.type === 'warning' || msg.type === 'error') {
      parseIssues.push({
        severity: msg.type === 'error' ? 'error' : 'warning',
        code: 'DOCX_MAMMOTH_NOTICE',
        questionId: null,
        field: null,
        message: `DOCX parser notice: ${msg.message}`,
      });
    }
  }

  const tokens = parseMammothHtmlBlocks(result.value);

  const meta = {
    slug: '',
    name: '',
    step: 'Step 1',
    version: '1.0.0',
    description: '',
  };

  const blocks = [];
  let inHeader = true;
  let currentBlock = [];
  let lastHeaderKey = null;

  for (const token of tokens) {
    if (token.type === 'paragraph') {
      const rawText = token.text;
      if (isSeparatorLine(rawText)) {
        if (inHeader) {
          inHeader = false;
        } else if (currentBlock.length > 0) {
          blocks.push(currentBlock);
          currentBlock = [];
        }
        lastHeaderKey = null;
        continue;
      }

      if (inHeader) {
        const lines = rawText.split(/\r?\n/);
        let sawQuestionStart = false;
        for (const l of lines) {
          const trimmed = l.trim();
          if (!trimmed) continue;
          const lbl = matchLabelLine(trimmed);
          if (lbl && (lbl.rawLabel === 'id' || lbl.rawLabel === 'question id' || lbl.rawLabel === 'question_id')) {
            sawQuestionStart = true;
            break;
          }
        }
        if (sawQuestionStart) {
          inHeader = false;
          currentBlock.push(token);
          continue;
        }

        if (token.images.length > 0) {
          parseIssues.push({
            severity: 'error',
            code: 'ORPHAN_HEADER_IMAGE',
            questionId: null,
            field: 'image_filename',
            message: 'Found an embedded image in the QBank header area outside any question block.',
          });
        }

        for (const l of lines) {
          const trimmed = l.trim();
          if (!trimmed) continue;
          const lbl = matchLabelLine(trimmed);
          if (lbl && META_LABEL_MAP[lbl.rawLabel]) {
            const key = META_LABEL_MAP[lbl.rawLabel];
            meta[key] = lbl.rest;
            lastHeaderKey = key;
          } else if (lastHeaderKey === 'description' && !lbl) {
            meta.description = meta.description ? `${meta.description} ${trimmed}` : trimmed;
          } else {
            parseIssues.push({
              severity: 'error',
              code: 'UNRECOGNIZED_HEADER_TEXT',
              questionId: null,
              field: 'header',
              message: `Unrecognized text before first question ("${trimmed.slice(0, 100)}"). Place QBank metadata labels (Slug, Name, Step, Version, Description) or start the first question with "ID:".`,
            });
          }
        }
        continue;
      }
    }

    if (inHeader) {
      parseIssues.push({
        severity: 'error',
        code: 'UNEXPECTED_HEADER_TABLE',
        questionId: null,
        field: 'table',
        message: 'Found a Word table before the first question block started.',
      });
      continue;
    }

    currentBlock.push(token);
  }

  if (currentBlock.length > 0) {
    blocks.push(currentBlock);
  }

  const parsedQuestions = [];
  const usedImageFilenames = new Set();
  const safeSlugPrefix = sanitizeSlug(meta.slug || path.basename(absDocx, '.docx')) || 'qbank';

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const blockTokens = blocks[bIdx];
    const q = {
      _rowNumber: bIdx + 2,
      question_id: '',
      step: meta.step || 'Step 1',
      subject: '',
      system: '',
      topic: '',
      difficulty: '',
      question_type: '',
      vignette: '',
      option_a: '',
      option_b: '',
      option_c: '',
      option_d: '',
      option_e: '',
      option_f: '',
      options_json: '',
      correct_answer: '',
      detailed_explanation: '',
      incorrect_options_explanation: '',
      learning_objective: '',
      image_filename: '',
      image_caption: '',
      media_json: '',
      tags_json: '',
      randomize_options: '',
      clinical_vitals_json: '',
      lab_table_json: '',
      comparison_table_json: '',
      references: '',
    };

    const dynamicOptions = [];
    const seenOptionIds = new Set();
    let activeOptionId = null;

    let currentSection = null;
    const vignetteParagraphs = [];
    const explanationParagraphs = [];
    const incorrectLines = [];
    const objectiveParagraphs = [];
    const vitalsLines = [];
    const referenceLines = [];
    const explicitMediaEntries = [];
    const blockEmbeddedImages = []; // { imgId, placement, optionId, caption }
    let comparisonTableTitle = null;

    const appendToCurrentOption = (optId, extraLine) => {
      const target = dynamicOptions.find((o) => o.id === optId);
      if (target) {
        target.text = target.text ? `${target.text}\n${extraLine}` : extraLine;
      }
    };

    const registerOption = (optionId, text) => {
      if (seenOptionIds.has(optionId)) {
        parseIssues.push({
          severity: 'error',
          code: 'DUPLICATE_OPTION_LETTER',
          questionId: q.question_id || `Block #${bIdx + 1}`,
          field: 'options',
          message: `${q.question_id || `Block #${bIdx + 1}`}: duplicate option "${optionId}" found.`,
        });
      } else {
        seenOptionIds.add(optionId);
        dynamicOptions.push({
          id: optionId,
          text,
          peerPercentage: null,
        });
      }
      activeOptionId = optionId;
    };

    for (const token of blockTokens) {
      if (token.type === 'table') {
        const labelId = q.question_id || `Block #${bIdx + 1}`;
        const converted = classifyAndConvertTable(token.rows, currentSection, labelId, parseIssues);
        if (converted?.kind === 'vitals') {
          if (q.clinical_vitals_json) {
            parseIssues.push({
              severity: 'error',
              code: 'MULTIPLE_VITALS_BLOCKS',
              questionId: labelId,
              field: 'clinical_vitals_json',
              message: `${labelId}: multiple Clinical Vitals blocks found.`,
            });
          } else {
            q.clinical_vitals_json = JSON.stringify(converted.value);
          }
        } else if (converted?.kind === 'lab_table') {
          if (q.lab_table_json) {
            parseIssues.push({
              severity: 'error',
              code: 'MULTIPLE_LAB_TABLES',
              questionId: labelId,
              field: 'lab_table_json',
              message: `${labelId}: multiple Lab Findings tables found in one question.`,
            });
          } else {
            q.lab_table_json = JSON.stringify(converted.value);
          }
        } else if (converted?.kind === 'comparison_table') {
          if (q.comparison_table_json) {
            parseIssues.push({
              severity: 'error',
              code: 'MULTIPLE_COMPARISON_TABLES',
              questionId: labelId,
              field: 'comparison_table_json',
              message: `${labelId}: multiple Comparison tables found in one question.`,
            });
          } else {
            const ctObj = comparisonTableTitle
              ? { title: comparisonTableTitle, ...converted.value }
              : converted.value;
            q.comparison_table_json = JSON.stringify(ctObj);
            comparisonTableTitle = null;
          }
        }
        activeOptionId = null;
        continue;
      }

      // Extract ALL embedded images inside paragraph with placement context
      for (const imgId of token.images || []) {
        const { placement, optionId } = sectionToMediaPlacement(currentSection, activeOptionId);
        blockEmbeddedImages.push({
          imgId,
          placement,
          optionId,
          caption: null,
        });
      }

      if (!token.text) continue;

      const lines = token.text.split(/\r?\n/);
      const vignetteChunkLines = [];
      const explanationChunkLines = [];
      const objectiveChunkLines = [];

      const flushChunks = () => {
        if (vignetteChunkLines.length > 0) {
          vignetteParagraphs.push(vignetteChunkLines.join('\n'));
          vignetteChunkLines.length = 0;
        }
        if (explanationChunkLines.length > 0) {
          explanationParagraphs.push(explanationChunkLines.join('\n'));
          explanationChunkLines.length = 0;
        }
        if (objectiveChunkLines.length > 0) {
          objectiveParagraphs.push(objectiveChunkLines.join('\n'));
          objectiveChunkLines.length = 0;
        }
      };

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        const canParseOptionHere =
          currentSection === 'vignette' ||
          currentSection === 'options' ||
          currentSection === 'labs' ||
          currentSection === 'vitals' ||
          currentSection === 'image' ||
          currentSection === 'image_caption' ||
          currentSection === 'media' ||
          currentSection === 'tags' ||
          currentSection === 'question_type' ||
          currentSection === null;

        const optMatch = canParseOptionHere ? matchOptionLine(line, currentSection) : null;
        if (optMatch) {
          flushChunks();
          currentSection = 'options';
          registerOption(optMatch.optionId, optMatch.text);
          continue;
        }

        const lbl = matchLabelLine(line);
        const mappedField = lbl ? QUESTION_LABEL_MAP[lbl.rawLabel] : null;

        if (mappedField) {
          flushChunks();
          activeOptionId = null;

          if (mappedField === 'id') {
            if (q.question_id) {
              parseIssues.push({
                severity: 'error',
                code: 'MISSING_BLOCK_SEPARATOR',
                questionId: q.question_id,
                field: 'question_id',
                message: `Found a second "ID: ${lbl.rest}" inside block for "${q.question_id}" without a "---" or "===" separator between questions.`,
              });
            } else {
              q.question_id = lbl.rest;
            }
            currentSection = 'id';
          } else if (mappedField === 'step') {
            q.step = lbl.rest;
            currentSection = 'step';
          } else if (mappedField === 'subject') {
            q.subject = lbl.rest;
            currentSection = 'subject';
          } else if (mappedField === 'system') {
            q.system = lbl.rest;
            currentSection = 'system';
          } else if (mappedField === 'topic') {
            q.topic = lbl.rest;
            currentSection = 'topic';
          } else if (mappedField === 'difficulty') {
            q.difficulty = lbl.rest;
            currentSection = 'difficulty';
          } else if (mappedField === 'question_type') {
            q.question_type = lbl.rest;
            currentSection = 'question_type';
          } else if (mappedField === 'tags') {
            q.tags_json = lbl.rest;
            currentSection = 'tags';
          } else if (mappedField === 'randomize_options') {
            q.randomize_options = lbl.rest;
            currentSection = 'randomize_options';
          } else if (mappedField === 'vignette') {
            currentSection = 'vignette';
            if (lbl.rest) vignetteChunkLines.push(lbl.rest);
          } else if (mappedField === 'vitals') {
            currentSection = 'vitals';
            if (lbl.rest) vitalsLines.push(lbl.rest);
          } else if (mappedField === 'labs') {
            currentSection = 'labs';
            if (lbl.rest) {
              parseIssues.push({
                severity: 'error',
                code: 'UNPARSED_LAB_TEXT',
                questionId: q.question_id || `Block #${bIdx + 1}`,
                field: 'lab_table_json',
                message: `${q.question_id || `Block #${bIdx + 1}`}: unexpected plain text under "Lab Findings:" ("${lbl.rest}"). Use a 3-column Word table for labs.`,
              });
            }
          } else if (mappedField === 'options') {
            currentSection = 'options';
            if (lbl.rest) {
              const inlineOpt = matchOptionLine(lbl.rest, 'options');
              if (inlineOpt) {
                registerOption(inlineOpt.optionId, inlineOpt.text);
              } else {
                parseIssues.push({
                  severity: 'error',
                  code: 'UNPARSED_OPTIONS_HEADER_TEXT',
                  questionId: q.question_id || `Block #${bIdx + 1}`,
                  field: 'options',
                  message: `${q.question_id || `Block #${bIdx + 1}`}: could not parse text on Options line: "${lbl.rest}".`,
                });
              }
            }
          } else if (mappedField === 'correct_answer') {
            q.correct_answer = lbl.rest.replace(/[.)]+$/, '').trim();
            currentSection = 'correct_answer';
          } else if (mappedField === 'explanation') {
            currentSection = 'explanation';
            if (lbl.rest) explanationChunkLines.push(lbl.rest);
          } else if (mappedField === 'incorrect_options') {
            currentSection = 'incorrect_options';
            if (lbl.rest) incorrectLines.push(lbl.rest);
          } else if (mappedField === 'learning_objective') {
            currentSection = 'learning_objective';
            if (lbl.rest) objectiveChunkLines.push(lbl.rest);
          } else if (mappedField === 'comparison_table') {
            currentSection = 'comparison_table';
            comparisonTableTitle = lbl.rest || null;
          } else if (mappedField === 'image') {
            currentSection = 'image';
            if (lbl.rest) {
              if (!q.image_filename) {
                q.image_filename = lbl.rest;
              } else {
                explicitMediaEntries.push({
                  filename: lbl.rest,
                  placement: 'stem',
                });
              }
            }
          } else if (mappedField === 'image_caption') {
            currentSection = 'image_caption';
            if (lbl.rest) {
              if (blockEmbeddedImages.length > 0) {
                const lastEmb = blockEmbeddedImages[blockEmbeddedImages.length - 1];
                lastEmb.caption = lastEmb.caption ? `${lastEmb.caption} ${lbl.rest}` : lbl.rest;
              }
              if (!q.image_caption) {
                q.image_caption = lbl.rest;
              }
            }
          } else if (mappedField === 'media') {
            currentSection = 'media';
            if (lbl.rest) {
              if (lbl.rest.startsWith('[')) {
                try {
                  const arr = JSON.parse(lbl.rest);
                  if (Array.isArray(arr)) explicitMediaEntries.push(...arr);
                } catch {
                  q.media_json = lbl.rest;
                }
              } else {
                explicitMediaEntries.push({ filename: lbl.rest, placement: 'stem' });
              }
            }
          } else if (mappedField === 'references') {
            currentSection = 'references';
            if (lbl.rest) referenceLines.push(lbl.rest);
          }
          continue;
        }

        if (currentSection === 'incorrect_options') {
          incorrectLines.push(line);
        } else if (currentSection === 'vignette') {
          vignetteChunkLines.push(line);
        } else if (currentSection === 'explanation') {
          explanationChunkLines.push(line);
        } else if (currentSection === 'learning_objective') {
          objectiveChunkLines.push(line);
        } else if (currentSection === 'vitals') {
          vitalsLines.push(line);
        } else if (currentSection === 'references') {
          referenceLines.push(line);
        } else if (currentSection === 'options' && activeOptionId) {
          appendToCurrentOption(activeOptionId, line);
        } else if (currentSection === 'image_caption') {
          if (blockEmbeddedImages.length > 0) {
            const lastEmb = blockEmbeddedImages[blockEmbeddedImages.length - 1];
            lastEmb.caption = lastEmb.caption ? `${lastEmb.caption} ${line}` : line;
          } else {
            q.image_caption = q.image_caption ? `${q.image_caption} ${line}` : line;
          }
        } else {
          parseIssues.push({
            severity: 'error',
            code: 'UNPARSED_BLOCK_TEXT',
            questionId: q.question_id || `Block #${bIdx + 1}`,
            field: currentSection || 'unknown',
            message: `${q.question_id || `Block #${bIdx + 1}`}: ambiguous or unmapped line after "${currentSection || 'start'}": "${line.slice(0, 120)}". Use "Vignette:", "Explanation:", or a recognized field label.`,
          });
        }
      }

      flushChunks();
    }

    q.vignette = vignetteParagraphs.join('\n\n').trim();
    q.detailed_explanation = explanationParagraphs.join('\n\n').trim();
    q.learning_objective = objectiveParagraphs.join('\n\n').trim();
    q.incorrect_options_explanation = incorrectLines.join('\n').trim();
    if (referenceLines.length > 0) {
      q.references = referenceLines.join('\n').trim();
    }

    // Populate legacy option_a..option_f if single letters A..F match AND always serialize full dynamic options_json
    if (dynamicOptions.length > 0) {
      q.options_json = JSON.stringify(dynamicOptions);
      for (const opt of dynamicOptions) {
        if (/^[A-F]$/.test(opt.id)) {
          q[`option_${opt.id.toLowerCase()}`] = opt.text;
        }
      }
    }

    if (vitalsLines.length > 0 && !q.clinical_vitals_json) {
      const vitalsParsed = parseClinicalVitalsInput(vitalsLines.join('; '));
      if (vitalsParsed.errors.length > 0) {
        parseIssues.push({
          severity: 'error',
          code: 'INVALID_CLINICAL_VITALS',
          questionId: q.question_id || `Block #${bIdx + 1}`,
          field: 'clinical_vitals_json',
          message: `${q.question_id || `Block #${bIdx + 1}`}: ${vitalsParsed.errors.join('; ')}`,
        });
      } else if (vitalsParsed.vitals) {
        q.clinical_vitals_json = JSON.stringify(vitalsParsed.vitals);
      }
    }

    // Extract ALL embedded images inside this question block with stable deterministic filenames
    const exportedMediaList = [...explicitMediaEntries];
    if (blockEmbeddedImages.length > 0) {
      await fs.mkdir(mediaOutputDir, { recursive: true });
      for (let imgIdx = 0; imgIdx < blockEmbeddedImages.length; imgIdx++) {
        const emb = blockEmbeddedImages[imgIdx];
        const imgEntry = extractedImages.get(emb.imgId);
        if (!imgEntry) continue;

        const hash8 = crypto
          .createHash('sha256')
          .update(imgEntry.buffer)
          .digest('hex')
          .slice(0, 8);
        const safeQ = sanitizeSlug(q.question_id || `q${bIdx + 1}`) || `q${bIdx + 1}`;
        let targetName =
          imgIdx === 0 && q.image_filename
            ? path.basename(q.image_filename.trim())
            : `${safeSlugPrefix}_${safeQ}_${imgIdx + 1}_${hash8}${imgEntry.ext}`;
        if (!path.extname(targetName)) {
          targetName = `${targetName}${imgEntry.ext}`;
        }
        if (usedImageFilenames.has(targetName)) {
          targetName = `${safeSlugPrefix}_${safeQ}_${imgIdx + 1}_${hash8}_${bIdx + 1}${imgEntry.ext}`;
        }
        usedImageFilenames.add(targetName);
        await fs.writeFile(path.join(mediaOutputDir, targetName), imgEntry.buffer);

        if (emb.placement === 'stem' && !q.image_filename) {
          q.image_filename = targetName;
          if (!q.image_caption && emb.caption) {
            q.image_caption = emb.caption;
          }
        }

        exportedMediaList.push({
          filename: targetName,
          placement: emb.placement,
          optionId: emb.optionId || null,
          caption: emb.caption || (emb.placement === 'stem' && imgIdx === 0 ? q.image_caption || undefined : undefined),
          sortOrder: imgIdx,
        });
      }
    }

    if (exportedMediaList.length > 0 && !q.media_json) {
      q.media_json = JSON.stringify(exportedMediaList);
    }

    parsedQuestions.push(q);
  }

  return {
    meta,
    questions: parsedQuestions,
    parseIssues,
    extractedImagesCount: extractedImages.size,
  };
}
