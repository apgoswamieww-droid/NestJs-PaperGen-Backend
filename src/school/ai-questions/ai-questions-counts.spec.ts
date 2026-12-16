import { Types } from 'mongoose';
import { aggregateQuestionCounts } from './ai-questions.service.js';

describe('aggregateQuestionCounts', () => {
  it('computes school-scoped counts across Medium, Standard, Subject, Chapter, Topic, QuestionType, Difficulty and Bloom', () => {
    const medEn = new Types.ObjectId();
    const std11 = new Types.ObjectId();
    const subPhy = new Types.ObjectId();
    const ch1 = new Types.ObjectId();
    const ch2 = new Types.ObjectId();
    const topic1 = new Types.ObjectId();
    const qtMcq = new Types.ObjectId();
    const qtShort = new Types.ObjectId();
    const diffEasy = new Types.ObjectId();
    const diffHard = new Types.ObjectId();
    const bloomRemember = new Types.ObjectId();

    const result = aggregateQuestionCounts(
      [
        {
          _id: {
            chapterId: ch1,
            topicId: topic1,
            questionTypeId: qtMcq,
            difficultyLevelId: diffEasy,
            bloomLevelId: bloomRemember,
          },
          count: 12,
        },
        {
          _id: {
            chapterId: ch2,
            topicId: null,
            questionTypeId: qtShort,
            difficultyLevelId: diffHard,
            bloomLevelId: null,
          },
          count: 5,
        },
      ],
      [
        { _id: ch1, subjectId: subPhy },
        { _id: ch2, subjectId: subPhy },
      ],
      [{ _id: subPhy, standardId: std11 }],
      [{ _id: std11, mediumId: medEn }],
    );

    expect(result.total).toBe(17);
    expect(result.byMedium[medEn.toString()]).toBe(17);
    expect(result.byStandard[std11.toString()]).toBe(17);
    expect(result.bySubject[subPhy.toString()]).toBe(17);
    expect(result.byChapter[ch1.toString()]).toBe(12);
    expect(result.byChapter[ch2.toString()]).toBe(5);
    expect(result.byTopic[topic1.toString()]).toBe(12);
    expect(result.byQuestionType[qtMcq.toString()]).toBe(12);
    expect(result.byQuestionType[qtShort.toString()]).toBe(5);
    expect(result.byDifficulty[diffEasy.toString()]).toBe(12);
    expect(result.byDifficulty[diffHard.toString()]).toBe(5);
    expect(result.byBloom[bloomRemember.toString()]).toBe(12);
    expect(result.buckets).toHaveLength(2);
  });
});
