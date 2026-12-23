import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HomeOperationsSurface } from '../sections/operations/HomeOperationsSurface';

describe('HomeOperationsSurface', () => {
  it('공지사항과 문의하기를 dedicated page entry로 렌더링한다', () => {
    render(<HomeOperationsSurface />);

    expect(screen.getByRole('region', { name: '공지사항' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /공지사항을 확인해요/ })).toHaveAttribute(
      'href',
      '/notices',
    );
    expect(screen.getByRole('link', { name: /문의하기/ })).toHaveAttribute('href', '/support');
  });
});
