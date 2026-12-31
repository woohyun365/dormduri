import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FactRows } from './FactRows';

describe('FactRows', () => {
  it('pairs each name with its fact', () => {
    render(
      <FactRows
        rows={[
          { name: '처리 기한', fact: '열흘 안에 처리합니다.' },
          { name: '다시 가입', fact: '바로 할 수 있습니다.' },
        ]}
      />,
    );

    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      '처리 기한',
      '다시 가입',
    ]);
    expect(screen.getAllByRole('definition').map((fact) => fact.textContent)).toEqual([
      '열흘 안에 처리합니다.',
      '바로 할 수 있습니다.',
    ]);
  });
});
