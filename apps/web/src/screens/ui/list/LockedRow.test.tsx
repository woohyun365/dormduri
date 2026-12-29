import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { servicePaths } from '../model/servicePaths';
import { LockedRow } from './LockedRow';
import { PlainList } from './PlainRows';

const CAMPUS = '고객센터에 문의하면 바꿀 수 있어요.';
const NICKNAME = '1월 14일부터 다시 바꿀 수 있어요.';

function renderRows() {
  render(
    <>
      <PlainList label="프로필">
        <LockedRow label="닉네임" value="새벽의룸메" lock={{ reason: NICKNAME }} />
        <LockedRow label="캠퍼스" value="춘천" lock={{ reason: CAMPUS, ask: true }} />
      </PlainList>
      <button type="button">다음</button>
    </>,
  );
  return {
    nickname: screen.getByRole('button', { name: /닉네임.*새벽의룸메.*바꿀 수 없음/ }),
    campus: screen.getByRole('button', { name: /캠퍼스.*춘천.*바꿀 수 없음/ }),
  };
}

describe('LockedRow', () => {
  it('says why only after a press, in words a screen reader hears, and hides them at the next', () => {
    const { campus } = renderRows();
    expect(campus).toHaveAttribute('aria-expanded', 'false');
    fireEvent.pointerOver(campus);
    expect(screen.queryByText(CAMPUS)).not.toBeInTheDocument();

    fireEvent.click(campus);
    expect(campus).toHaveAttribute('aria-expanded', 'true');
    const reason = screen.getByText(CAMPUS);
    expect(document.getElementById(campus.getAttribute('aria-controls')!)).toContainElement(reason);
    expect(reason.closest('[aria-live="polite"]')).not.toBeNull();

    fireEvent.click(campus);
    expect(campus).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(CAMPUS)).not.toBeInTheDocument();
  });

  it('has the way to the help center only where the help center can change the value', () => {
    const { nickname, campus } = renderRows();
    fireEvent.click(nickname);
    expect(screen.getByText(NICKNAME)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    fireEvent.click(nickname);

    fireEvent.click(campus);
    const row = campus.closest('li')!;
    expect(within(row).getByRole('link', { name: '문의하기' })).toHaveAttribute(
      'href',
      servicePaths.newInquiry,
    );
  });

  it('closes at Esc with the focus on the row, also from the link in the bubble', () => {
    const { campus } = renderRows();
    fireEvent.click(campus);
    screen.getByRole('link', { name: '문의하기' }).focus();
    expect(screen.getByText(CAMPUS)).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText(CAMPUS)).not.toBeInTheDocument();
    expect(campus).toHaveFocus();
  });

  it('closes at a press outside and stays at one inside', () => {
    const { campus, nickname } = renderRows();
    fireEvent.click(campus);
    fireEvent.pointerDown(screen.getByText(CAMPUS));
    expect(screen.getByText(CAMPUS)).toBeInTheDocument();

    fireEvent.pointerDown(nickname);
    fireEvent.click(nickname);
    expect(screen.queryByText(CAMPUS)).not.toBeInTheDocument();
    expect(screen.getByText(NICKNAME)).toBeInTheDocument();
  });

  it('closes when the focus moves on', () => {
    const { campus } = renderRows();
    campus.focus();
    fireEvent.click(campus);
    fireEvent.blur(campus, { relatedTarget: screen.getByRole('button', { name: '다음' }) });
    expect(screen.queryByText(CAMPUS)).not.toBeInTheDocument();
  });
});
