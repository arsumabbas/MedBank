/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ExamQuestion } from '../types';
import {
  shuffleArray,
  type BubbleRound,
  type DrillSystem,
  type GuessDxDrill,
  type MatchPairSet,
  type OrderStepsDrill,
  type TrueFalseDrill,
  type WordRecallDrill,
} from '../data/drillsData';

export interface GeneratedDrillsPack {
  systems: DrillSystem[];
  trueFalse: TrueFalseDrill[];
  guessDx: GuessDxDrill[];
  bubbles: BubbleRound[];
  matchPairs: MatchPairSet[];
  wordRecall: WordRecallDrill[];
  orderSteps: OrderStepsDrill[];
}

function cleanText(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(text: string, maxLen: number): string {
  const c = cleanText(text);
  if (c.length <= maxLen) return c;
  return `${c.slice(0, maxLen - 1).trimEnd()}…`;
}

function normalizeSystem(raw?: string | null): Exclude<DrillSystem, 'All'> {
  const s = cleanText(raw).toLowerCase();
  if (s.includes('cardio') || s.includes('heart') || s.includes('cv')) return 'Cardiology';
  if (s.includes('neuro') || s.includes('brain') || s.includes('psych')) return 'Neurology';
  if (s.includes('pharm') || s.includes('drug') || s.includes('tox')) return 'Pharmacology';
  if (s.includes('micro') || s.includes('infect') || s.includes('bact') || s.includes('viral')) return 'Microbiology';
  if (s.includes('renal') || s.includes('kidney') || s.includes('nephro')) return 'Renal';
  if (s.includes('endo') || s.includes('thyroid') || s.includes('diabet') || s.includes('adrenal')) return 'Endocrine';
  return 'Cardiology';
}

function splitSentences(raw: string): string[] {
  const cleaned = cleanText(raw);
  if (!cleaned) return [];
  const parts = cleaned
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((p) => p.trim())
    .filter((p) => p.length > 10);
  return parts.length > 0 ? parts : [cleaned];
}

function pickSingleWordAnswer(q: ExamQuestion): { word: string; display: string } | null {
  const correctOpt = q.options.find((o) => o.id === q.correctOptionId);
  const candidates = [
    correctOpt?.text || '',
    q.highYieldTopic || '',
  ];
  for (const cand of candidates) {
    const cleaned = cleanText(cand);
    const words = cleaned
      .split(/[\s,;/()]+/)
      .map((w) => w.replace(/[^a-zA-Z]/g, ''))
      .filter((w) => w.length >= 5 && w.length <= 12);
    // Prefer single-word option answers first
    if (cleaned.split(/\s+/).length === 1 && words.length === 1) {
      return { word: words[0].toUpperCase(), display: words[0] };
    }
    const longest = [...words].sort((a, b) => b.length - a.length)[0];
    if (longest && longest.length >= 6) {
      return { word: longest.toUpperCase(), display: longest };
    }
  }
  return null;
}

/**
 * Generates live, playable drill pools for all 6 mini-games directly from
 * any selected QBank's real ExamQuestion records.
 */
export function generateDrillsFromQuestions(
  questions: ExamQuestion[]
): GeneratedDrillsPack {
  const valid = questions.filter(
    (q) =>
      cleanText(q.stem).length > 12 &&
      Array.isArray(q.options) &&
      q.options.length >= 2 &&
      q.options.some((o) => o.id === q.correctOptionId)
  );

  const systemSet = new Set<Exclude<DrillSystem, 'All'>>();
  const trueFalse: TrueFalseDrill[] = [];
  const guessDx: GuessDxDrill[] = [];
  const bubbles: BubbleRound[] = [];
  const wordRecall: WordRecallDrill[] = [];
  const orderSteps: OrderStepsDrill[] = [];

  for (let i = 0; i < valid.length; i++) {
    const q = valid[i];
    const sys = normalizeSystem(q.system || q.subject);
    systemSet.add(sys);

    const correctOpt = q.options.find((o) => o.id === q.correctOptionId);
    const distractors = q.options.filter((o) => o.id !== q.correctOptionId);
    if (!correctOpt) continue;

    const correctText = truncate(correctOpt.text, 90);
    const topicLabel = truncate(q.highYieldTopic || q.subject || sys, 42);
    const pearl = truncate(
      q.educationalObjective || q.explanation || `Correct answer: ${correctText}.`,
      220
    );

    // 1. True / False statement derived from stem + either correct or distractor answer
    if (distractors.length > 0) {
      const makeTrue = i % 2 === 0;
      const chosenOpt = makeTrue ? correctOpt : distractors[i % distractors.length];
      const stemShort = truncate(q.stem, 155);
      trueFalse.push({
        id: `qtf-${q.id}`,
        system: sys,
        statement: `${stemShort} → Most likely answer: "${truncate(chosenOpt.text, 72)}".`,
        answer: makeTrue,
        pearl: `${makeTrue ? 'Correct!' : `The right answer is "${correctText}".`} ${pearl}`,
      });
    }

    // 2. Rapid Diagnose (progressive 1→4 clue reveal)
    if (q.options.length >= 3) {
      const sentences = splitSentences(q.stem);
      const cluePool: string[] = [];
      for (const s of sentences) {
        if (cluePool.length < 3) cluePool.push(truncate(s, 175));
      }
      if (q.clinicalVitals && cluePool.length < 4) {
        const vitals = [
          q.clinicalVitals.bp && `BP ${q.clinicalVitals.bp}`,
          q.clinicalVitals.hr && `HR ${q.clinicalVitals.hr}`,
          q.clinicalVitals.rr && `RR ${q.clinicalVitals.rr}`,
          q.clinicalVitals.temp && `Temp ${q.clinicalVitals.temp}`,
          q.clinicalVitals.spo2 && `SpO₂ ${q.clinicalVitals.spo2}`,
        ]
          .filter(Boolean)
          .join(' · ');
        if (vitals) cluePool.push(`Vitals: ${vitals}`);
      }
      if (q.highYieldTopic && cluePool.length < 4) {
        cluePool.push(`High-yield focus: ${q.highYieldTopic}`);
      }
      while (cluePool.length < 4) {
        cluePool.push(
          cluePool.length === 3
            ? truncate(`System: ${q.system || sys} · Subject: ${q.subject || 'Clinical Medicine'}`, 140)
            : truncate(q.stem, 175)
        );
      }

      const topFour = [correctOpt, ...distractors.slice(0, 3)];
      while (topFour.length < 4) {
        topFour.push({
          id: `pad-${topFour.length}`,
          text: 'None of the above',
          peerPercentage: 0,
        });
      }
      const shuffledOpts = shuffleArray(topFour);
      const correctIdx = shuffledOpts.findIndex((o) => o.id === correctOpt.id);

      guessDx.push({
        id: `qgdx-${q.id}`,
        system: sys,
        clues: [cluePool[0], cluePool[1], cluePool[2], cluePool[3]],
        options: [
          truncate(shuffledOpts[0].text, 64),
          truncate(shuffledOpts[1].text, 64),
          truncate(shuffledOpts[2].text, 64),
          truncate(shuffledOpts[3].text, 64),
        ],
        correctIndex: Math.max(0, correctIdx),
        pearl,
      });
    }

    // 3. Bubble Pop wave (1 correct bubble from this question + real distractors)
    if (distractors.length >= 2) {
      bubbles.push({
        id: `qbub-${q.id}`,
        system: sys,
        prompt: `Pop the correct answer: ${truncate(q.educationalObjective || q.stem, 120)}`,
        correct: [truncate(correctOpt.text, 34)],
        distractors: distractors.slice(0, 4).map((d) => truncate(d.text, 34)),
        pearl,
      });
    }

    // 4. Word Recall (single-word clinical terms)
    const recallPick = pickSingleWordAnswer(q);
    if (recallPick && wordRecall.length < 18) {
      const maskedClue = truncate(q.stem, 170).replace(
        new RegExp(recallPick.display, 'gi'),
        '______'
      );
      wordRecall.push({
        id: `qwr-${q.id}`,
        system: sys,
        answer: recallPick.word,
        displayAnswer: recallPick.display,
        clue: maskedClue,
        hint: `${recallPick.word.length} letters · starts with "${recallPick.word[0]}" (${topicLabel}).`,
        pearl,
      });
    }
  }

  // 5. Match Pairs boards grouped into chunks of 4–5 distinct questions
  const matchPairs: MatchPairSet[] = [];
  const shuffledForMatch = shuffleArray(valid);
  for (let i = 0; i < shuffledForMatch.length; i += 4) {
    const chunk = shuffledForMatch.slice(i, i + 4);
    if (chunk.length < 3) break;
    const seenLeft = new Set<string>();
    const pairs: Array<{ left: string; right: string }> = [];
    for (const q of chunk) {
      const correctOpt = q.options.find((o) => o.id === q.correctOptionId);
      if (!correctOpt) continue;
      let left = truncate(q.highYieldTopic || q.subject || splitSentences(q.stem)[0] || 'Case', 36);
      if (seenLeft.has(left)) {
        left = truncate(splitSentences(q.stem)[0] || `${left} #${pairs.length + 1}`, 36);
      }
      if (seenLeft.has(left)) continue;
      seenLeft.add(left);
      pairs.push({
        left,
        right: truncate(correctOpt.text, 38),
      });
    }
    if (pairs.length >= 3) {
      const leadSys = normalizeSystem(chunk[0].system || chunk[0].subject);
      matchPairs.push({
        id: `qmp-${matchPairs.length + 1}`,
        system: leadSys,
        title: `${leadSys} Match Set ${matchPairs.length + 1}`,
        pairs,
      });
    }
  }

  // 6. Order the Steps derived from comparison tables or multi-step stems (where available)
  for (const q of valid) {
    if (q.comparisonTable && q.comparisonTable.rows.length >= 3 && orderSteps.length < 6) {
      const sys = normalizeSystem(q.system || q.subject);
      const rows = q.comparisonTable.rows.slice(0, 4);
      const steps = rows.map((r) => truncate(r.filter(Boolean).join(' — '), 64));
      if (new Set(steps).size >= 3) {
        orderSteps.push({
          id: `qos-${q.id}`,
          system: sys,
          title: q.comparisonTable.title || q.highYieldTopic || `${sys} Sequence`,
          prompt: 'Arrange these comparison points in table order:',
          steps,
          pearl: truncate(q.educationalObjective || q.explanation, 190),
        });
      }
    }
  }

  // Fallback Order Steps from question clues if no comparison table exists
  if (orderSteps.length === 0) {
    for (const q of valid.slice(0, 4)) {
      const parts = splitSentences(q.explanation || q.stem);
      if (parts.length >= 3) {
        const sys = normalizeSystem(q.system || q.subject);
        const steps = parts.slice(0, 4).map((p) => truncate(p, 72));
        if (new Set(steps).size >= 3) {
          orderSteps.push({
            id: `qos-exp-${q.id}`,
            system: sys,
            title: truncate(q.highYieldTopic || `${sys} Reasoning Flow`, 44),
            prompt: 'Order these clinical reasoning steps from first to last:',
            steps,
            pearl: truncate(q.educationalObjective || q.explanation, 190),
          });
        }
      }
    }
  }

  const systems: DrillSystem[] = ['All', ...Array.from(systemSet)];

  return {
    systems,
    trueFalse,
    guessDx,
    bubbles,
    matchPairs,
    wordRecall,
    orderSteps,
  };
}
