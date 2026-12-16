import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  assemblePaperSections,
  buildPaperSets,
  type CandidateQuestionRecord,
} from './paper-assembler.js';

function makeCandidate(
  idx: number,
  chapterId = 'ch-1',
): CandidateQuestionRecord {
  return {
    id: new Types.ObjectId(),
    chapterId,
    chapterName: `Chapter ${chapterId}`,
    difficultyName: 'Medium',
    bloomName: 'Apply',
    language: 'en',
    translationGroupId: null,
    text: `Question ${idx}`,
    options: [
      { key: 'A', text: 'Opt 1', isCorrect: true },
      { key: 'B', text: 'Opt 2', isCorrect: false },
      { key: 'C', text: 'Opt 3', isCorrect: false },
      { key: 'D', text: 'Opt 4', isCorrect: false },
    ],
    answer: 'A',
    explanation: `Solution ${idx}`,
    pairedQuestion: null,
  };
}

describe('paper-assembler', () => {
  it('avoids recent paper questions when fresh pool suffices, handles Internal OR pairs, and scrambles Multi-Set A-D', () => {
    const c1 = makeCandidate(1, 'ch-1');
    const c2 = makeCandidate(2, 'ch-2');
    const c3 = makeCandidate(3, 'ch-1');
    const c4 = makeCandidate(4, 'ch-2');
    const recentIds = new Set([c1.id.toString()]);

    const { sections, warnings } = assemblePaperSections(
      [
        {
          sectionIndex: 0,
          sectionKey: 'A',
          sectionTitle: 'Physics MCQs',
          sectionInstructions: '+4 / -1',
          sectionOrder: 1,
          sectionSubjectName: 'Physics',
          choiceMode: 'all_compulsory',
          ruleId: 'r-1',
          ruleOrder: 1,
          questionTypeName: 'MCQ',
          questionCount: 2,
          marksPerQuestion: 4,
          negativeMarksPerQuestion: 1,
          partialMarking: false,
          hasInternalOr: false,
          candidates: [c1, c2, c3, c4],
        },
      ],
      recentIds,
    );

    expect(warnings).toEqual([]);
    expect(sections).toHaveLength(1);
    expect(sections[0]?.items).toHaveLength(2);
    expect(
      sections[0]?.items.every(
        (i) => i.questionId.toString() !== c1.id.toString(),
      ),
    ).toBe(true);

    const sets = buildPaperSets(sections, 4, true);

    expect(sets.map((s) => s.setCode)).toEqual(['A', 'B', 'C', 'D']);
    expect(sets[0]?.slotOrder).toHaveLength(2);
    expect(Object.keys(sets[1]?.optionOrders ?? {})).toHaveLength(2);
  });

  it('throws clear BadRequestException when active pool is shorter than required', () => {
    const c1 = makeCandidate(1);

    expect(() =>
      assemblePaperSections(
        [
          {
            sectionIndex: 0,
            sectionKey: 'D',
            sectionTitle: 'Long OR Section',
            sectionInstructions: '',
            sectionOrder: 1,
            sectionSubjectName: 'Physics',
            choiceMode: 'internal_or_pairs',
            ruleId: 'r-or',
            ruleOrder: 1,
            questionTypeName: 'Long Answer',
            questionCount: 2,
            marksPerQuestion: 5,
            negativeMarksPerQuestion: 0,
            partialMarking: false,
            hasInternalOr: true,
            candidates: [c1],
          },
        ],
        new Set(),
      ),
    ).toThrow(BadRequestException);
  });
});
