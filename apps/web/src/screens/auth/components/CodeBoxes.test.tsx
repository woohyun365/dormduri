import { render } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { CodeBoxes } from './CodeBoxes';

const boxes = (error?: string) =>
  [
    ...render(
      <CodeBoxes
        id="code"
        label="인증 코드"
        value=""
        onChange={() => {}}
        error={error}
        readOnly={false}
        disabled={false}
        inputRef={createRef()}
      />,
    ).container.querySelectorAll('[aria-hidden="true"] > span'),
  ].map((box) => box.className);

describe('CodeBoxes', () => {
  it('틀린 동안에는 빨간 줄만 긋고, 다시 적기 시작하면 파란 줄만 긋는다', () => {
    const wrong = boxes('인증 코드가 맞지 않아요.');
    expect(wrong.every((box) => box.includes('border-danger-stroke'))).toBe(true);
    expect(wrong.join(' ')).not.toContain('stroke-focus');
    expect(wrong[0]).toContain('focus-on-danger');

    const typing = boxes();
    expect(typing.join(' ')).not.toContain('danger');
    expect(typing[0]).toContain('border-stroke-focus');
  });
});
