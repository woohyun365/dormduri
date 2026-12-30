import { render } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { CodeBoxes } from './CodeBoxes';

const boxes = (value: string, error?: string) =>
  [
    ...render(
      <CodeBoxes
        id="code"
        label="인증 코드"
        value={value}
        onChange={() => {}}
        error={error}
        readOnly={false}
        disabled={false}
        inputRef={createRef()}
      />,
    ).container.querySelectorAll('[aria-hidden="true"] > span'),
  ].map((box) => box.className);

describe('CodeBoxes', () => {
  it('틀린 동안에는 모든 칸이 같은 빨간 줄이고, 다시 적기 시작하면 적은 칸만 파란 줄이다', () => {
    const wrong = boxes('', '인증 코드가 맞지 않아요.');
    expect(wrong.every((box) => box.includes('border-danger-stroke'))).toBe(true);
    expect(wrong.join(' ')).not.toMatch(/stroke-focus|focus-line/);

    const blue = (value: string) =>
      boxes(value).flatMap((box, at) => (box.includes('border-stroke-focus') ? [at] : []));
    expect(boxes('1').join(' ')).not.toContain('danger');
    expect(blue('')).toEqual([0]);
    expect(blue('1')).toEqual([0]);
    expect(blue('12')).toEqual([1]);
    expect(blue('123456')).toEqual([5]);
  });

  it('틀린 동안에는 초점이 있는 첫 칸에 글자 커서를 그린다', () => {
    const carets = (value: string, error?: string) =>
      [
        ...render(
          <CodeBoxes
            id="code"
            label="인증 코드"
            value={value}
            onChange={() => {}}
            error={error}
            readOnly={false}
            disabled={false}
            inputRef={createRef()}
          />,
        ).container.querySelectorAll('[aria-hidden="true"] > span'),
      ].flatMap((box, at) => (box.querySelector('[data-caret]') ? [at] : []));
    expect(carets('', '인증 코드가 맞지 않아요.')).toEqual([0]);
    expect(carets('')).toEqual([]);
    expect(carets('12')).toEqual([]);
  });
});
