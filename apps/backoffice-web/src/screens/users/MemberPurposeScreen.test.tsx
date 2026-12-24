import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { showSessionEnd } from '@/client/session-end';
import { MEMBER_ID } from '@/ui/__stories__/user-fixtures';
import { MemberPurposeScreen } from './MemberPurposeScreen';

afterEach(() => {
  act(() => showSessionEnd(null));
});

describe('MemberPurposeScreen', () => {
  it('opens no member while the notice of an ended session is up, as 회원 찾기 finds none', () => {
    render(<MemberPurposeScreen userId={MEMBER_ID} />);
    const purpose = screen.getByLabelText('목적');
    const open = screen.getByRole('button', { name: '회원 열기' });
    expect(purpose).toBeEnabled();
    expect(open).toBeEnabled();
    act(() => showSessionEnd('idle'));
    expect(purpose).toBeDisabled();
    expect(open).toBeDisabled();
    act(() => showSessionEnd(null));
    expect(open).toBeEnabled();
  });
});
