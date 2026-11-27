import { maskMathSegments, restoreMathSegments } from './math-placeholder.js';

describe('math-placeholder', () => {
  it('masks inline and display LaTeX expressions with indexed tokens and restores them exactly', () => {
    const tokens: string[] = [];
    const prompt = maskMathSegments(
      'Find the value of $x^2 + \\frac{1}{2}$ when $$a = b$$.',
      tokens,
    );
    const opt = maskMathSegments('\\(x = 4\\)', tokens);

    expect(prompt.masked).toBe('Find the value of [[MATH_0]] when [[MATH_1]].');
    expect(opt.masked).toBe('[[MATH_2]]');
    expect(tokens).toEqual([
      '$x^2 + \\frac{1}{2}$',
      '$$a = b$$',
      '\\(x = 4\\)',
    ]);

    const gujaratiTranslated =
      'જ્યારે [[ MATH_1 ]] હોય ત્યારે [[MATH_0]] નું મૂલ્ય શોધો.';

    expect(restoreMathSegments(gujaratiTranslated, tokens)).toBe(
      'જ્યારે $$a = b$$ હોય ત્યારે $x^2 + \\frac{1}{2}$ નું મૂલ્ય શોધો.',
    );
    expect(restoreMathSegments(opt.masked, tokens)).toBe('\\(x = 4\\)');
  });

  it('leaves plain text unchanged when no math segments exist', () => {
    const tokens: string[] = [];
    const result = maskMathSegments('What is Newton second law?', tokens);

    expect(result.masked).toBe('What is Newton second law?');
    expect(tokens).toEqual([]);
    expect(restoreMathSegments('ન્યૂટનનો બીજો નિયમ શું છે?', tokens)).toBe(
      'ન્યૂટનનો બીજો નિયમ શું છે?',
    );
  });
});
