import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  computeBlueprintMetrics,
  ruleEffectiveMarks,
  ruleRequiredPoolCount,
  validateBlueprintSections,
} from './blueprint-calculator.js';
import type { BlueprintSectionInput } from './blueprints.types.js';

describe('blueprint-calculator (Competitive & Board)', () => {
  const lookup = {
    subjects: new Map([
      ['sub-phy', 'Physics'],
      ['sub-chem', 'Chemistry'],
      ['sub-math', 'Mathematics'],
    ]),
    chapters: new Map([
      ['ch-1', 'Kinematics'],
      ['ch-2', 'Atomic Structure'],
      ['ch-3', 'Calculus'],
    ]),
    questionTypes: new Map([
      ['qt-mcq', 'MCQ (Single Choice)'],
      ['qt-num', 'Numerical Value'],
      ['qt-long', 'Long Answer'],
    ]),
    difficultyLevels: new Map([
      ['dl-easy', 'Easy'],
      ['dl-med', 'Medium'],
      ['dl-hard', 'Hard'],
    ]),
    bloomLevels: new Map([
      ['bl-apply', 'Apply'],
      ['bl-analyze', 'Analyze'],
    ]),
  };

  it('computes multi-subject JEE Main 300-mark metrics with +4/-1 negative marking and NEET/Any-N slots', () => {
    const sections: BlueprintSectionInput[] = [
      {
        sectionKey: 'P',
        title: 'Physics',
        instructions: '20 MCQ compulsory + 5/10 Numerical',
        order: 1,
        subjectId: 'sub-phy',
        choiceMode: 'attempt_any_n',
        rules: [
          {
            ruleId: 'p-mcq',
            order: 1,
            questionTypeId: 'qt-mcq',
            questionCount: 20,
            attemptCount: 20,
            marksPerQuestion: 4,
            negativeMarksPerQuestion: 1,
            partialMarking: false,
            hasInternalOr: false,
            chapterIds: ['ch-1'],
            topicIds: [],
            difficultyLevelId: 'dl-med',
            bloomLevelId: 'bl-apply',
            requireBilingualPair: false,
            notes: '',
          },
          {
            ruleId: 'p-num',
            order: 2,
            questionTypeId: 'qt-num',
            questionCount: 10,
            attemptCount: 5,
            marksPerQuestion: 4,
            negativeMarksPerQuestion: 1,
            partialMarking: false,
            hasInternalOr: false,
            chapterIds: ['ch-1'],
            topicIds: [],
            difficultyLevelId: 'dl-hard',
            bloomLevelId: 'bl-analyze',
            requireBilingualPair: false,
            notes: '',
          },
        ],
      },
      {
        sectionKey: 'C',
        title: 'Chemistry',
        instructions: '25 compulsory',
        order: 2,
        subjectId: 'sub-chem',
        choiceMode: 'all_compulsory',
        rules: [
          {
            ruleId: 'c-mcq',
            order: 1,
            questionTypeId: 'qt-mcq',
            questionCount: 25,
            attemptCount: 25,
            marksPerQuestion: 4,
            negativeMarksPerQuestion: 1,
            partialMarking: false,
            hasInternalOr: false,
            chapterIds: ['ch-2'],
            topicIds: [],
            difficultyLevelId: null,
            bloomLevelId: null,
            requireBilingualPair: false,
            notes: '',
          },
        ],
      },
      {
        sectionKey: 'M',
        title: 'Mathematics',
        instructions: '25 compulsory',
        order: 3,
        subjectId: 'sub-math',
        choiceMode: 'all_compulsory',
        rules: [
          {
            ruleId: 'm-mcq',
            order: 1,
            questionTypeId: 'qt-mcq',
            questionCount: 25,
            attemptCount: 25,
            marksPerQuestion: 4,
            negativeMarksPerQuestion: 1,
            partialMarking: false,
            hasInternalOr: false,
            chapterIds: ['ch-3'],
            topicIds: [],
            difficultyLevelId: null,
            bloomLevelId: null,
            requireBilingualPair: false,
            notes: '',
          },
        ],
      },
    ];

    expect(() =>
      validateBlueprintSections(sections, 300, 'active', 120),
    ).not.toThrow();

    const metrics = computeBlueprintMetrics(sections, 300, 'sub-phy', lookup);

    expect(metrics.computedTotalMarks).toBe(300);
    expect(metrics.marksBalanced).toBe(true);
    expect(metrics.totalPaperQuestions).toBe(80);
    expect(metrics.totalAttemptableQuestions).toBe(75);
    expect(metrics.hasNegativeMarking).toBe(true);
    expect(metrics.markingSummary).toBe('+4 / -1');
    expect(metrics.bySubject).toHaveLength(3);
  });

  it('doubles pool requirement for internal OR board exam pairs and rejects unbalanced active blueprints', () => {
    const rule = {
      ruleId: 'r-or',
      order: 1,
      questionTypeId: 'qt-long',
      questionCount: 4,
      attemptCount: 4,
      marksPerQuestion: 5,
      negativeMarksPerQuestion: 0,
      partialMarking: false,
      hasInternalOr: true,
      chapterIds: ['ch-1'],
      topicIds: [],
      difficultyLevelId: null,
      bloomLevelId: null,
      requireBilingualPair: false,
      notes: '',
    };

    expect(ruleEffectiveMarks(rule)).toBe(20);
    expect(ruleRequiredPoolCount(rule)).toBe(8);

    const sections: BlueprintSectionInput[] = [
      {
        sectionKey: 'D',
        title: 'Long Questions',
        instructions: 'Each question has an internal OR choice.',
        order: 1,
        subjectId: null,
        choiceMode: 'internal_or_pairs',
        rules: [rule],
      },
    ];

    expect(() =>
      validateBlueprintSections(sections, 25, 'draft', 10),
    ).not.toThrow();

    expect(() => validateBlueprintSections(sections, 25, 'active', 10)).toThrow(
      BadRequestException,
    );
  });
});
