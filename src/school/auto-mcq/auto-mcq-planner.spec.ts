import { planAutoMcqSlots } from './auto-mcq-planner.js';

describe('planAutoMcqSlots', () => {
  it('picks under-covered chapters/topics first and balances difficulty & bloom levels', () => {
    const result = planAutoMcqSlots({
      totalQuestions: 10,
      cursorIndex: 0,
      textbooks: [
        {
          id: 'tb1',
          title: 'NCERT Physics 11',
          language: 'en',
          standardOrder: 11,
          subjectName: 'Physics',
          subjectKey: 'physics',
          chaptersMap: [
            {
              chapterOrder: 1,
              title: 'Units and Measurements',
              equivalenceKey: null,
              startPage: 1,
              endPage: 18,
            },
            {
              chapterOrder: 2,
              title: 'Motion in a Straight Line',
              equivalenceKey: null,
              startPage: 19,
              endPage: 40,
            },
          ],
        },
      ],
      mediums: [{ id: 'm1', name: 'English', language: 'en' }],
      standards: [{ id: 's1', name: 'Std 11', mediumId: 'm1', order: 11 }],
      subjects: [
        {
          id: 'sub1',
          name: 'Physics',
          nameKey: 'physics',
          standardId: 's1',
          order: 1,
        },
      ],
      chapters: [
        {
          id: 'ch1',
          name: 'Units',
          subjectId: 'sub1',
          order: 1,
          equivalenceKey: null,
        },
        {
          id: 'ch2',
          name: 'Motion',
          subjectId: 'sub1',
          order: 2,
          equivalenceKey: null,
        },
      ],
      topics: [
        { id: 't1', name: 'SI Units', chapterId: 'ch1', order: 1 },
        { id: 't2', name: 'Dimensional Analysis', chapterId: 'ch1', order: 2 },
        { id: 't3', name: 'Velocity', chapterId: 'ch2', order: 1 },
      ],
      difficulties: [
        { id: 'd-easy', name: 'Easy', order: 1 },
        { id: 'd-med', name: 'Medium', order: 2 },
        { id: 'd-hard', name: 'Hard', order: 3 },
      ],
      blooms: [
        { id: 'b-rem', name: 'Remember', order: 1 },
        { id: 'b-app', name: 'Apply', order: 2 },
      ],
      difficultyWeights: [
        { id: 'd-easy', weight: 20 },
        { id: 'd-med', weight: 50 },
        { id: 'd-hard', weight: 30 },
      ],
      bloomWeights: [
        { id: 'b-rem', weight: 40 },
        { id: 'b-app', weight: 60 },
      ],
      existingCounts: [
        {
          chapterId: 'ch1',
          topicId: 't1',
          difficultyLevelId: 'd-easy',
          bloomLevelId: 'b-rem',
          count: 15,
        },
      ],
    });

    expect(result.matchedChapterCount).toBe(2);
    expect(result.slots.reduce((sum, s) => sum + s.count, 0)).toBe(10);

    // Zero-question topics (t2 and t3) should come before t1 (which already has 15 questions)
    expect(['t2', 't3']).toContain(result.slots[0].topicId);
    expect(['t2', 't3']).toContain(result.slots[1].topicId);

    // Since b-rem already has 15/15 (100%) and d-easy has 15/15, deficit picker prioritizes missing levels
    const diffs = new Set(result.slots.map((s) => s.difficultyName));
    const blooms = new Set(result.slots.map((s) => s.bloomName));
    expect(diffs.size).toBeGreaterThanOrEqual(2);
    expect([...blooms]).toEqual(['Apply']);
  });

  it('distributes across all difficulty and bloom levels when starting balanced', () => {
    const result = planAutoMcqSlots({
      totalQuestions: 10,
      cursorIndex: 0,
      textbooks: [
        {
          id: 'tb1',
          title: 'NCERT Physics 11',
          language: 'en',
          standardOrder: 11,
          subjectName: 'Physics',
          subjectKey: 'physics',
          chaptersMap: [],
        },
      ],
      mediums: [{ id: 'm1', name: 'English', language: 'en' }],
      standards: [{ id: 's1', name: 'Std 11', mediumId: 'm1', order: 11 }],
      subjects: [
        {
          id: 'sub1',
          name: 'Physics',
          nameKey: 'physics',
          standardId: 's1',
          order: 1,
        },
      ],
      chapters: [
        {
          id: 'ch1',
          name: 'Units',
          subjectId: 'sub1',
          order: 1,
          equivalenceKey: null,
        },
      ],
      topics: [],
      difficulties: [
        { id: 'd-easy', name: 'Easy', order: 1 },
        { id: 'd-med', name: 'Medium', order: 2 },
        { id: 'd-hard', name: 'Hard', order: 3 },
      ],
      blooms: [
        { id: 'b-rem', name: 'Remember', order: 1 },
        { id: 'b-und', name: 'Understand', order: 2 },
        { id: 'b-app', name: 'Apply', order: 3 },
      ],
      difficultyWeights: [],
      bloomWeights: [],
      existingCounts: [],
    });

    expect(new Set(result.slots.map((s) => s.difficultyName)).size).toBe(3);
    expect(new Set(result.slots.map((s) => s.bloomName)).size).toBe(3);
  });

  it('matches textbooks when standard display order differs from grade number and subject uses prefixed keys or synonyms', () => {
    const result = planAutoMcqSlots({
      totalQuestions: 5,
      cursorIndex: 0,
      textbooks: [
        {
          id: 'tb-maths',
          title: 'NCERT Class 12 Mathematics',
          language: 'en',
          standardOrder: 12,
          subjectName: 'Mathematics',
          subjectKey: 'std-12-mathematics',
          chaptersMap: [],
        },
      ],
      mediums: [{ id: 'm1', name: 'English', language: 'en' }],
      standards: [
        { id: 's1', name: 'Class 12 Science', mediumId: 'm1', order: 1 },
      ],
      subjects: [
        {
          id: 'sub1',
          name: 'Maths (JEE)',
          nameKey: 'maths (jee)',
          standardId: 's1',
          order: 1,
        },
      ],
      chapters: [
        {
          id: 'ch1',
          name: 'Matrices',
          subjectId: 'sub1',
          order: 1,
          equivalenceKey: null,
        },
      ],
      topics: [],
      difficulties: [{ id: 'd-med', name: 'Medium', order: 2 }],
      blooms: [{ id: 'b-app', name: 'Apply', order: 3 }],
      difficultyWeights: [],
      bloomWeights: [],
      existingCounts: [],
    });

    expect(result.matchedSubjectCount).toBe(1);
    expect(result.matchedChapterCount).toBe(1);
    expect(result.slots.reduce((sum, s) => sum + s.count, 0)).toBe(5);
    expect(result.slots[0].textbookId).toBe('tb-maths');
  });
});
