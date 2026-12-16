import { describe, expect, it } from 'vitest';
import {
  buildGenerationMessages,
  classifyQuestionFormat,
  findDuplicateWarning,
  parseAndNormalizeGeneratedQuestions,
} from './question-prompt.builder.js';

describe('question-prompt.builder', () => {
  it('classifies MCQ, True/False and descriptive question types accurately', () => {
    expect(classifyQuestionFormat('MCQ')).toBe('mcq');
    expect(classifyQuestionFormat('Multiple Choice Question')).toBe('mcq');
    expect(classifyQuestionFormat('બહુવિકલ્પ પ્રશ્ન')).toBe('mcq');
    expect(classifyQuestionFormat('True / False')).toBe('true_false');
    expect(classifyQuestionFormat('Short Answer')).toBe('descriptive');
    expect(classifyQuestionFormat('Long Answer')).toBe('descriptive');
  });

  it('builds syllabus and context generation messages preserving language and count', () => {
    const messages = buildGenerationMessages({
      mode: 'context',
      language: 'gu',
      mediumName: 'Gujarati',
      standardName: 'ધોરણ ૧૧',
      subjectName: 'ભૌતિક વિજ્ઞાન',
      chapterName: 'ગતિના નિયમો',
      topicName: 'જડત્વનો નિયમ',
      questionTypeName: 'MCQ',
      format: 'mcq',
      difficultyName: 'Medium',
      bloomName: 'Apply',
      count: 5,
      customPrompt: 'Include numerical examples',
      contextText: 'ન્યુટનનો પ્રથમ નિયમ જડત્વ દર્શાવે છે.',
      sourceQuestion: null,
      avoidStems: ['જડત્વ એટલે શું?'],
    });

    expect(messages).toHaveLength(2);
    expect(messages[0]?.content).toContain('EXACTLY 5 distinct');
    expect(messages[0]?.content).toContain('Gujarati (ગુજરાતી)');
    expect(messages[1]?.content).toContain('referenceContext');
    expect(messages[1]?.content).toContain('જડત્વ એટલે શું?');
  });

  it('parses fenced JSON, normalizes MCQ keys/answers, and trims fields', () => {
    const raw = [
      '```json',
      JSON.stringify({
        questions: [
          {
            text: 'Find the derivative of $x^2$.',
            options: [
              { key: '1', text: '$x$', isCorrect: false },
              { key: '2', text: '$2x$', isCorrect: true },
              { key: '3', text: '$x^2$', isCorrect: false },
              { key: '4', text: '$2$', isCorrect: false },
            ],
            answer: '',
            explanation: 'Power rule gives $2x$.',
            tags: ['Calculus', 'Derivative', 'calculus'],
          },
        ],
      }),
      '```',
    ].join('\n');

    const result = parseAndNormalizeGeneratedQuestions(raw, 'mcq', 5, 'en');

    expect(result).toHaveLength(1);
    expect(result[0]?.options.map((o) => o.key)).toEqual(['A', 'B', 'C', 'D']);
    expect(result[0]?.options[1]?.isCorrect).toBe(true);
    expect(result[0]?.answer).toBe('$2x$');
    expect(result[0]?.tags).toEqual(['calculus', 'derivative']);
  });

  it('flags exact and high-overlap duplicate stems in the chapter', () => {
    const existing = [
      'What is Newton second law of motion in inertial reference frame?',
    ];

    expect(
      findDuplicateWarning(
        'What is Newton second law of motion in inertial reference frame?',
        existing,
      ),
    ).toBe('Exact match found in this chapter');

    expect(
      findDuplicateWarning(
        'State Newton second law of motion in inertial reference frame',
        existing,
      ),
    ).toBe('Very similar to an existing question in this chapter');

    expect(
      findDuplicateWarning(
        'Calculate work done when displacement is zero.',
        existing,
      ),
    ).toBeNull();
  });
});
