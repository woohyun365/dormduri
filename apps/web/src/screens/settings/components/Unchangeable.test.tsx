import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Unchangeable } from './Unchangeable';

const page = (pressed: boolean) =>
  render(
    <main>
      <h1 tabIndex={-1}>단과대 정정</h1>
      <Unchangeable title="지금은 정정할 수 없어요" detail="나중에 다시." pressed={pressed} />
    </main>,
  );

describe('Unchangeable', () => {
  it('stands in the place of the form as a picture and words, without an alert, when it was read', () => {
    const { container } = page(false);
    expect(container.querySelector('img')).toHaveAttribute('alt', '');
    expect(screen.getByText('지금은 정정할 수 없어요')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.body).toHaveFocus();
  });

  it('is read out when the pressed button came to it', () => {
    page(true);
    expect(screen.getByRole('alert')).toHaveTextContent('지금은 정정할 수 없어요');
  });
});
