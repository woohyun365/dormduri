import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FactRows } from './FactRows';

describe('FactRows', () => {
  it('pairs each name with its fact, and keeps an unknown one from being read', () => {
    const { container } = render(
      <FactRows
        rows={[
          { name: '처리 기한', fact: '열흘 안에 처리합니다.' },
          { name: '다시 가입', fact: '아직 모릅니다.', blank: true },
        ]}
      />,
    );

    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual(['처리 기한']);
    expect(screen.getAllByRole('definition').map((fact) => fact.textContent)).toEqual([
      '열흘 안에 처리합니다.',
    ]);
    // Its place is kept, and its words are nowhere.
    expect(container.querySelectorAll('dl > div')).toHaveLength(2);
    expect(container).not.toHaveTextContent('다시 가입');
    expect(container).not.toHaveTextContent('아직 모릅니다.');
  });
});
