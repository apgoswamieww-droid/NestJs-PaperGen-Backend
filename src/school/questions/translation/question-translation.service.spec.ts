import { QuestionTranslationService } from './question-translation.service.js';
import type {
  TranslationProvider,
  TranslationProviderRequest,
} from './translation.types.js';

describe('QuestionTranslationService', () => {
  it('masks LaTeX across question, options, answer, and explanation and preserves isCorrect flags', async () => {
    const capturedRequests: TranslationProviderRequest[] = [];
    const provider: TranslationProvider = {
      id: 'mock-router',
      translateQuestion(input) {
        capturedRequests.push(input);

        return Promise.resolve({
          text: '[[MATH_0]] નો ઉકેલ શોધો',
          options: [
            { key: 'A', text: 'મૂલ્ય [[MATH_1]] છે' },
            { key: 'B', text: 'મૂલ્ય [[MATH_2]] છે' },
          ],
          answer: 'સાચો વિકલ્પ [[MATH_3]]',
          explanation: 'કારણ કે [[MATH_4]]',
          provider: 'mock-router',
          model: 'auto',
        });
      },
    };

    const service = new QuestionTranslationService(provider);
    const result = await service.translateQuestion({
      sourceLanguage: 'en',
      targetLanguage: 'gu',
      text: 'Solve $x + 2 = 5$',
      options: [
        { key: 'A', text: 'Value is $3$', isCorrect: true },
        { key: 'B', text: 'Value is $7$', isCorrect: false },
      ],
      answer: 'Correct choice $x=3$',
      explanation: 'Because $5 - 2 = 3$',
    });

    expect(capturedRequests).toHaveLength(1);
    expect(capturedRequests[0]?.maskedText).toBe('Solve [[MATH_0]]');
    expect(capturedRequests[0]?.maskedOptions).toEqual([
      { key: 'A', text: 'Value is [[MATH_1]]', isCorrect: true },
      { key: 'B', text: 'Value is [[MATH_2]]', isCorrect: false },
    ]);

    expect(result).toEqual({
      text: '$x + 2 = 5$ નો ઉકેલ શોધો',
      options: [
        { key: 'A', text: 'મૂલ્ય $3$ છે', isCorrect: true },
        { key: 'B', text: 'મૂલ્ય $7$ છે', isCorrect: false },
      ],
      answer: 'સાચો વિકલ્પ $x=3$',
      explanation: 'કારણ કે $5 - 2 = 3$',
      provider: 'mock-router',
      model: 'auto',
    });
  });

  it('returns an identical copy without calling the provider when source and target languages match', async () => {
    let called = false;
    const provider: TranslationProvider = {
      id: 'mock-router',
      translateQuestion() {
        called = true;
        throw new Error('Should not be called');
      },
    };

    const service = new QuestionTranslationService(provider);
    const result = await service.translateQuestion({
      sourceLanguage: 'gu',
      targetLanguage: 'gu',
      text: 'બળનો SI એકમ શું છે?',
      options: [],
      answer: 'ન્યૂટન',
      explanation: '',
    });

    expect(called).toBe(false);
    expect(result.text).toBe('બળનો SI એકમ શું છે?');
    expect(result.provider).toBe('identity');
  });
});
