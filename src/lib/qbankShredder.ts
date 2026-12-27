/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ExamQuestion,
  Flashcard,
  FlashcardDeck,
  FlashcardSourceQuestion,
  FlashcardType,
} from '../types';
import { formatOptionLabel, getDisplayOptions } from './questionHelpers';
import { hasValidPeerStatistics } from './peerStats';

export type ShredMode = 'shred' | 'full-questions' | 'both';
export type DeckGrouping = 'single' | 'by-system' | 'by-topic';

export interface ShredIncludeOptions {
  nuggets: boolean;
  buzzwords: boolean;
  cloze: boolean;
  tables: boolean;
}

export interface GeneratedFlashcardDraft {
  questionId: string;
  sourceQuestion?: FlashcardSourceQuestion;
  deckId: string;
  deckName: string;
  cardType: FlashcardType;
  front: string;
  back: string;
  extra?: string;
  imageUrl?: string;
  tableData?: { headers: string[]; rows: string[][] };
  topic: string;
  tags: string[];
  difficulty: 'easy' | 'medium' | 'hard';
  kindLabel: 'Full Question' | 'Nugget' | 'Buzzwords' | 'Cloze' | 'Table';
}

export interface ShredResult {
  drafts: GeneratedFlashcardDraft[];
  newDecks: FlashcardDeck[];
  skippedDuplicates: number;
}

const CLASSIC_BUZZWORD_REGEX =
  /\b(\d{1,3}-year-old\s+(?:man|woman|male|female|boy|girl|infant|child|neonate)|thunderclap|worst headache|tearing chest pain|retrosternal|pleuritic|orthopnea|paroxysmal nocturnal|pulsus paradoxus|beck(?:'s)? triad|kussmaul|cheyne-stokes|murmur|holosystolic|crescendo-decrescendo|opening snap|machinery|friction rub|s3 gallop|s4 gallop|jvd|jugular venous|splinter hemorrhages|osler|janeway|roth spots|butterfly rash|malar rash|heliotrope|gottron|target lesion|nikolsky|herald patch|bull'?s-eye|petechiae|purpura|kayser-fleischer|asterixis|courvoisier|murphy(?:'s)? sign|mcburney|rebound tenderness|guarding|rigidity|currant jelly|coffee-ground|rice-water|olive-shaped mass|double bubble|apple-core|bird'?s beak|string sign|lead pipe|steeple sign|thumbprint|honeycombing|ground-glass|bat-wing|kerley b|soap bubble|onion skin|sunburst|codman|bamboo spine|pencil-in-cup|punched-out|bence jones|auer rods|rouleaux|schistocytes|bite cells|heinz bodies|howell-jolly|owl'?s eye|reed-sternberg|starry sky|signet ring|negri bodies|lewy bodies|pick bodies|hirano|psammoma|call-exner|schiller-duval|koilocyt|trench|chancre|gummas|argyll robertson|barber'?s pole|satellitism|swarming|currant|blue-green|rose spots|black eschar|sulfur granules|apple-green birefringence|wire loop|crescents|tram-track|subepithelial humps|foot process|delta wave|sawtooth|torsades|st-segment elevation|t-wave inversion|u wave|peaked t|shortened pr|widened qrs|low voltage|electrical alternans|s1q3t3|hyponatremia|hyperkalemia|hypokalemia|hypercalcemia|metabolic acidosis|anion gap|respiratory alkalosis|ketones|lactate|troponin|d-dimer|bnp|pancytopenia|thrombocytopenia|leukocytosis|hemolysis|elevated ldh|low haptoglobin|positive coombs)\b/gi;

function slugifyDeckId(prefix: string, name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${prefix}-${clean || 'general'}`;
}

function mapDifficulty(diff?: string): 'easy' | 'medium' | 'hard' {
  const d = (diff || '').toLowerCase();
  if (d === 'easy') return 'easy';
  if (d === 'hard') return 'hard';
  return 'medium';
}

function extractSentences(text: string): string[] {
  return (text || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 12);
}

/**
 * Extracts hallmark clinical clues, vitals/labs abnormalities, and buzzwords from a question.
 */
export function extractBuzzwords(question: ExamQuestion): string[] {
  const pool: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (raw: string) => {
    const cleaned = raw.trim().replace(/[.,;:]+$/, '');
    if (!cleaned || cleaned.length < 3 || cleaned.length > 80) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    pool.push(cleaned);
  };

  // Match classic medical buzzwords from stem & objective
  const scanText = `${question.stem}\n${question.educationalObjective || ''}`;
  const matches = scanText.match(CLASSIC_BUZZWORD_REGEX) || [];
  for (const m of matches) {
    pushUnique(m);
    if (pool.length >= 6) break;
  }

  // Pull salient tags
  if (Array.isArray(question.tags)) {
    for (const t of question.tags) {
      if (pool.length >= 8) break;
      pushUnique(t);
    }
  }

  // Pull notable vitals summary if still light on clues
  if (pool.length < 5 && question.clinicalVitals) {
    const v = question.clinicalVitals;
    const vitalParts = [
      v.temp ? `Temp ${v.temp}` : '',
      v.bp ? `BP ${v.bp}` : '',
      v.hr ? `HR ${v.hr}` : '',
      v.rr ? `RR ${v.rr}` : '',
      v.spo2 ? `SpO2 ${v.spo2}` : '',
    ].filter(Boolean);
    if (vitalParts.length > 0) {
      pushUnique(vitalParts.slice(0, 3).join(', '));
    }
  }

  // Pull first lab value highlights if still sparse
  if (pool.length < 6 && question.labTable && question.labTable.length > 0) {
    for (const lab of question.labTable.slice(0, 2)) {
      pushUnique(`${lab.test}: ${lab.value}`);
    }
  }

  // Fallback to concise leading stem phrase
  if (pool.length === 0) {
    const first = extractSentences(question.stem)[0];
    if (first) {
      pushUnique(first.length > 76 ? `${first.slice(0, 74).trim()}…` : first);
    }
  }

  return pool.slice(0, 7);
}

/**
 * Generates an Anki-style cloze deletion sentence from the educational objective or explanation.
 */
function buildAutoCloze(
  question: ExamQuestion,
  correctOptionText: string
): { clozeFront: string; plainBack: string } | null {
  const source =
    (question.educationalObjective || '').trim() ||
    extractSentences(question.explanation || '')[0] ||
    '';

  if (!source || source.length < 18) return null;

  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let clozeFront = source;
  let maskedCount = 0;

  // 1. Try masking the exact correct answer text if it appears inside the objective
  const cleanCorrect = correctOptionText.trim().replace(/[.]+$/, '');
  if (cleanCorrect.length >= 4 && cleanCorrect.length <= 65) {
    const re = new RegExp(`(${esc(cleanCorrect)})`, 'i');
    if (re.test(clozeFront)) {
      clozeFront = clozeFront.replace(re, '{{c1::$1}}');
      maskedCount += 1;
    }
  }

  // 2. Try masking the high-yield topic phrase if still unmasked (or add c2)
  const topic = (question.highYieldTopic || '').trim();
  if (topic.length >= 4 && topic.length <= 50 && maskedCount < 2) {
    const re = new RegExp(`(${esc(topic)})`, 'i');
    if (re.test(clozeFront) && !clozeFront.includes(`::${topic}`)) {
      const idx = maskedCount + 1;
      clozeFront = clozeFront.replace(re, `{{c${idx}::$1}}`);
      maskedCount += 1;
    }
  }

  // 3. Fallback: mask the key buzzword or diagnostic term appearing in the sentence
  if (maskedCount === 0) {
    const buzzMatch = source.match(CLASSIC_BUZZWORD_REGEX);
    if (buzzMatch && buzzMatch[0] && buzzMatch[0].length >= 4) {
      const re = new RegExp(`(${esc(buzzMatch[0])})`, 'i');
      clozeFront = clozeFront.replace(re, '{{c1::$1}}');
      maskedCount += 1;
    }
  }

  // 4. Last fallback: mask the predicate after "is / caused by / treated with / due to / characterized by"
  if (maskedCount === 0) {
    const cueRe =
      /\b(is caused by|is treated with|is characterized by|presents with|due to|most likely diagnosis is|first-line treatment is|best next step is)\s+([^.,;]{4,48})/i;
    const m = cueRe.exec(source);
    if (m && m[2]) {
      clozeFront = source.replace(m[2], `{{c1::${m[2].trim()}}}`);
      maskedCount += 1;
    }
  }

  // 5. Final fallback: append crisp answer cloze cue
  if (maskedCount === 0 && cleanCorrect.length >= 2) {
    clozeFront = `${source}\n\nBest answer: {{c1::${cleanCorrect}}}`;
    maskedCount = 1;
  }

  if (maskedCount === 0) return null;

  return {
    clozeFront,
    plainBack: source,
  };
}

/**
 * Generates high-yield flashcards from a batch of ExamQuestions.
 */
export function generateFlashcardsFromQuestions(params: {
  questions: ExamQuestion[];
  mode: ShredMode;
  includes: ShredIncludeOptions;
  deckGrouping: DeckGrouping;
  targetDeckId?: string;
  targetDeckName?: string;
  existingDecks: FlashcardDeck[];
  existingFlashcards: Flashcard[];
  skipDuplicates?: boolean;
  qbankSessionId?: string;
}): ShredResult {
  const {
    questions,
    mode,
    includes,
    deckGrouping,
    targetDeckId,
    targetDeckName,
    existingDecks,
    existingFlashcards,
    skipDuplicates = true,
    qbankSessionId = 'qbank-shred',
  } = params;

  const deckMap = new Map<string, FlashcardDeck>();
  for (const d of existingDecks) deckMap.set(d.id, d);

  const newDecks: FlashcardDeck[] = [];
  const resolveDeck = (q: ExamQuestion): { deckId: string; deckName: string } => {
    if (deckGrouping === 'single') {
      const id = targetDeckId || 'deck-qbank-import';
      const name =
        targetDeckName?.trim() ||
        deckMap.get(id)?.name ||
        'QBank Flashcards';
      if (!deckMap.has(id)) {
        const created: FlashcardDeck = {
          id,
          name,
          description: 'Questions and high-yield nuggets converted from QBank.',
          category: 'QBank',
          isPrebuilt: false,
          createdAt: new Date().toISOString(),
        };
        deckMap.set(id, created);
        newDecks.push(created);
      }
      return { deckId: id, deckName: name };
    }

    const groupLabel =
      deckGrouping === 'by-system'
        ? (q.system || q.subject || 'General').trim()
        : (q.highYieldTopic || q.subject || q.system || 'General').trim();

    // Reuse an existing deck with the same name (case-insensitive)
    for (const existing of deckMap.values()) {
      if (existing.name.toLowerCase() === groupLabel.toLowerCase()) {
        return { deckId: existing.id, deckName: existing.name };
      }
    }

    const id = slugifyDeckId(
      deckGrouping === 'by-system' ? 'deck-sys' : 'deck-topic',
      groupLabel
    );
    if (!deckMap.has(id)) {
      const created: FlashcardDeck = {
        id,
        name: groupLabel,
        description:
          deckGrouping === 'by-system'
            ? `Converted QBank cards and high-yield nuggets for ${groupLabel}.`
            : `High-yield topic deck for ${groupLabel}.`,
        category: q.system || 'QBank',
        isPrebuilt: false,
        createdAt: new Date().toISOString(),
      };
      deckMap.set(id, created);
      newDecks.push(created);
    }
    return { deckId: id, deckName: deckMap.get(id)!.name };
  };

  // Deduplication signature set
  const existingSigs = new Set<string>();
  for (const c of existingFlashcards) {
    const qid = c.questionId || c.sourceQuestion?.questionId || '';
    if (qid) {
      const kind = c.sourceQuestion
        ? 'full'
        : c.cardType === 'cloze'
        ? 'cloze'
        : c.front.toLowerCase().includes('buzzword')
        ? 'buzz'
        : c.tableData
        ? 'table'
        : 'nugget';
      existingSigs.add(`${qid}::${kind}`);
    }
  }

  const drafts: GeneratedFlashcardDraft[] = [];
  let skippedDuplicates = 0;

  const tryPush = (sig: string, draft: GeneratedFlashcardDraft) => {
    if (skipDuplicates && existingSigs.has(sig)) {
      skippedDuplicates += 1;
      return;
    }
    existingSigs.add(sig);
    drafts.push(draft);
  };

  for (const q of questions) {
    const displayOptions = getDisplayOptions(q, qbankSessionId);
    const showPeerStats = hasValidPeerStatistics(q.options);
    const correctEntry = displayOptions.find(
      ({ option }) => option.id === q.correctOptionId
    );
    const correctLabel =
      correctEntry?.label ||
      formatOptionLabel(q, q.correctOptionId, undefined, qbankSessionId);
    const correctText =
      correctEntry?.option.text ||
      q.options.find((o) => o.id === q.correctOptionId)?.text ||
      '';

    const { deckId, deckName } = resolveDeck(q);
    const topic = q.highYieldTopic || q.system || 'High-Yield Concept';
    const baseTags = [q.system, q.subject, q.difficulty]
      .filter(Boolean)
      .filter((v, idx, arr) => arr.indexOf(v) === idx);
    const difficulty = mapDifficulty(q.difficulty);

    // 1. Full Interactive Question Card
    if (mode === 'full-questions' || mode === 'both') {
      const incorrectList = displayOptions
        .filter(
          ({ option }) =>
            option.id !== q.correctOptionId &&
            Boolean(q.incorrectExplanations?.[option.id]?.trim())
        )
        .map(({ option, label }) => ({
          label,
          text: option.text,
          explanation: q.incorrectExplanations[option.id].trim(),
        }));

      const sourceQuestion: FlashcardSourceQuestion = {
        questionId: q.id,
        stem: q.stem,
        options: displayOptions.map(({ option, label }) => ({
          label,
          text: option.text,
          isCorrect: option.id === q.correctOptionId,
          peerPercentage: showPeerStats ? option.peerPercentage : null,
          incorrectExplanation:
            option.id !== q.correctOptionId
              ? q.incorrectExplanations?.[option.id]?.trim() || undefined
              : undefined,
        })),
        correctOptionLabel: correctLabel,
        correctOptionText: correctText,
        vitals: q.clinicalVitals,
        labTable: q.labTable,
        imageUrl: q.imageUrl,
        imageCaption: q.imageCaption,
        educationalObjective: q.educationalObjective || undefined,
        explanation: q.explanation || undefined,
        incorrectExplanations: incorrectList.length > 0 ? incorrectList : undefined,
        comparisonTable: q.comparisonTable,
        system: q.system,
        subject: q.subject,
        difficulty: q.difficulty,
        highYieldTopic: q.highYieldTopic,
      };

      const fullBackSections = [
        `**${correctLabel}. ${correctText}**`,
        q.explanation ? `**Explanation**\n${q.explanation}` : '',
        incorrectList.length > 0
          ? `**Incorrect Choice Rationales**\n${incorrectList
              .map((ie) => `- **Choice ${ie.label} (${ie.text}):** ${ie.explanation}`)
              .join('\n')}`
          : '',
        q.educationalObjective ? `**Educational Objective**\n${q.educationalObjective}` : '',
      ].filter(Boolean);

      tryPush(`${q.id}::full`, {
        questionId: q.id,
        sourceQuestion,
        deckId,
        deckName,
        cardType: 'basic',
        front: q.stem,
        back: fullBackSections.join('\n\n'),
        imageUrl: q.imageUrl,
        tableData: q.comparisonTable
          ? {
              headers: q.comparisonTable.headers,
              rows: q.comparisonTable.rows,
            }
          : undefined,
        topic,
        tags: [...baseTags, 'Question'],
        difficulty,
        kindLabel: 'Full Question',
      });
    }

    // 2. Shredded High-Yield Cards
    if (mode === 'shred' || mode === 'both') {
      // 2a. High-Yield Nugget / Takeaway
      if (includes.nuggets && (q.educationalObjective || correctText)) {
        const objective = (q.educationalObjective || '').trim();
        const leadSentence = extractSentences(q.explanation || '')[0] || '';
        const nuggetFront = `**${topic}**\n\nWhat is the key clinical takeaway or best answer for this ${q.system || 'medical'} vignette?`;
        const nuggetBack = [
          `**${correctText}**`,
          objective ? `\n${objective}` : '',
          leadSentence && leadSentence !== objective ? `\n\n- ${leadSentence}` : '',
        ]
          .filter(Boolean)
          .join('');

        tryPush(`${q.id}::nugget`, {
          questionId: q.id,
          deckId,
          deckName,
          cardType: 'basic',
          front: nuggetFront,
          back: nuggetBack,
          imageUrl: q.imageUrl,
          topic,
          tags: [...baseTags, 'Nugget'],
          difficulty,
          kindLabel: 'Nugget',
        });
      }

      // 2b. Buzzwords & Clinical Clues Card
      if (includes.buzzwords) {
        const clues = extractBuzzwords(q);
        if (clues.length > 0) {
          const buzzFront = `Identify the diagnosis or answer from these **buzzwords & clues**:\n\n${clues
            .map((c) => `- ${c}`)
            .join('\n')}`;
          const buzzBack = `==${correctText}==${
            q.educationalObjective ? `\n\n${q.educationalObjective}` : ''
          }`;

          tryPush(`${q.id}::buzz`, {
            questionId: q.id,
            deckId,
            deckName,
            cardType: 'basic',
            front: buzzFront,
            back: buzzBack,
            topic,
            tags: [...baseTags, 'Buzzwords'],
            difficulty,
            kindLabel: 'Buzzwords',
          });
        }
      }

      // 2c. Cloze Deletion Card
      if (includes.cloze) {
        const cloze = buildAutoCloze(q, correctText);
        if (cloze) {
          tryPush(`${q.id}::cloze`, {
            questionId: q.id,
            deckId,
            deckName,
            cardType: 'cloze',
            front: cloze.clozeFront,
            back: cloze.plainBack,
            extra: `**Topic:** ${topic}  ·  **Answer:** ${correctText}`,
            topic,
            tags: [...baseTags, 'Cloze'],
            difficulty,
            kindLabel: 'Cloze',
          });
        }
      }

      // 2d. Comparison Table Card
      if (
        includes.tables &&
        q.comparisonTable &&
        q.comparisonTable.headers.length > 0 &&
        q.comparisonTable.rows.length > 0
      ) {
        const tblTitle =
          q.comparisonTable.title || `${topic} — High-Yield Comparison`;
        tryPush(`${q.id}::table`, {
          questionId: q.id,
          deckId,
          deckName,
          cardType: 'basic',
          front: `Compare the key distinguishing features for **${tblTitle}**:`,
          back: q.educationalObjective || `Key differentiation table for **${topic}**.`,
          tableData: {
            headers: q.comparisonTable.headers,
            rows: q.comparisonTable.rows,
          },
          topic,
          tags: [...baseTags, 'Table'],
          difficulty,
          kindLabel: 'Table',
        });
      }
    }
  }

  return { drafts, newDecks, skippedDuplicates };
}
