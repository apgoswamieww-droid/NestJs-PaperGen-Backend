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

  it('includes SVG instructions when includeDiagrams is enabled and sanitizes returned SVG', () => {
    const messages = buildGenerationMessages({
      mode: 'syllabus',
      language: 'en',
      mediumName: 'English',
      standardName: 'Std 10',
      subjectName: 'Mathematics',
      chapterName: 'Triangles',
      topicName: null,
      questionTypeName: 'MCQ',
      format: 'mcq',
      difficultyName: 'Medium',
      bloomName: null,
      count: 1,
      customPrompt: '',
      contextText: '',
      sourceQuestion: null,
      avoidStems: [],
      includeDiagrams: true,
    });

    expect(messages[0]?.content).toContain('DIAGRAM REQUIREMENT');

    const raw = JSON.stringify({
      questions: [
        {
          text: 'Find angle C in the given triangle.',
          figureSvg:
            '<svg viewBox="0 0 200 120" onload="alert(1)"><script>bad()</script><polygon points="20,100 180,100 100,20" fill="none" stroke="#0f172a"/></svg>',
          options: [
            { key: 'A', text: '60°', isCorrect: true },
            { key: 'B', text: '45°', isCorrect: false },
          ],
          answer: '60°',
          explanation: 'Equilateral triangle.',
          tags: ['geometry'],
        },
      ],
    });

    const parsed = parseAndNormalizeGeneratedQuestions(raw, 'mcq', 1, 'en');
    expect(parsed[0]?.figureSvg).toContain(
      '<polygon points="20,100 180,100 100,20"',
    );
    expect(parsed[0]?.figureSvg).not.toContain('<script');
    expect(parsed[0]?.figureSvg).not.toContain('onload');
  });

  it('builds multimodal image_url payload in figure_vision mode', () => {
    const messages = buildGenerationMessages({
      mode: 'figure_vision',
      language: 'en',
      mediumName: 'English',
      standardName: 'Std 10',
      subjectName: 'Science',
      chapterName: 'Life Processes',
      topicName: null,
      questionTypeName: 'MCQ',
      format: 'mcq',
      difficultyName: 'Medium',
      bloomName: null,
      count: 2,
      customPrompt: '',
      contextText: '',
      sourceQuestion: null,
      avoidStems: [],
      figureUrl: '/api/questions/figures/507f1f77bcf86cd799439011/abc.png',
      figureImageDataUri: 'data:image/png;base64,iVBORw0KGgo=',
    });

    expect(messages[0]?.content).toContain('FIGURE-BASED GENERATION');
    expect(Array.isArray(messages[1]?.content)).toBe(true);
    const parts = messages[1]!.content as Array<{ type: string }>;
    expect(parts.map((p) => p.type)).toEqual(['text', 'image_url']);
  });
});
