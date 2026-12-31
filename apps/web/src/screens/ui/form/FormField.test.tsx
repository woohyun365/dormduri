import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { passwordVisibilityCopy } from '../model/formCopy';
import { FormField } from './FormField';
import { TextAreaField } from './TextAreaField';

function Controlled(props: Omit<Parameters<typeof FormField>[0], 'value' | 'onChange'>) {
  const [value, setValue] = useState('');
  return <FormField {...props} value={value} onChange={setValue} />;
}

describe('FormField', () => {
  // Red and blue lines never stand together (Owner 2026-12-29).
  it.each(['box', 'tall', 'line'] as const)(
    '틀린 %s 칸은 초점도 빨간색이고, 고치면 파란색으로 돌아온다',
    (look) => {
      const field = (error?: string) => (
        <FormField label="닉네임" value="" onChange={() => {}} look={look} error={error} />
      );
      const { rerender } = render(field('이미 쓰는 닉네임이에요.'));
      expect(screen.getByLabelText('닉네임')).toHaveClass('focus-on-danger');
      expect(screen.getByLabelText('닉네임').className).not.toContain('stroke-focus');

      rerender(field());
      expect(screen.getByLabelText('닉네임')).toHaveClass('focus-visible:border-stroke-focus');
      expect(screen.getByLabelText('닉네임').className).not.toContain('danger');
    },
  );

  it('ties the error and the hint to the field', () => {
    render(
      <FormField
        label="이메일"
        type="email"
        value=""
        onChange={vi.fn()}
        error="이메일을 입력해주세요."
        hint="학교 이메일을 써요."
      />,
    );

    const field = screen.getByRole('textbox', { name: '이메일' });
    expect(field).toBeInvalid();
    expect(field).toHaveAccessibleDescription('이메일을 입력해주세요. 학교 이메일을 써요.');
  });

  it('is not invalid without an error and reads a passed check', () => {
    render(<FormField label="닉네임" value="돔두리" onChange={vi.fn()} done="사용할 수 있어요." />);

    const field = screen.getByRole('textbox', { name: '닉네임' });
    expect(field).toBeValid();
    expect(field).toHaveAccessibleDescription('사용할 수 있어요.');
  });

  it('adds the description ids the screen passes', () => {
    render(
      <>
        <FormField
          label="새 비밀번호"
          type="password"
          value=""
          onChange={vi.fn()}
          describedBy="rules"
        />
        <p id="rules">비밀번호 조건</p>
      </>,
    );

    expect(screen.getByLabelText('새 비밀번호')).toHaveAccessibleDescription('비밀번호 조건');
  });

  it('empties the field with a named control that is there only while it holds something', () => {
    function Emptied() {
      const [value, setValue] = useState('돔두리');
      const clear = { label: '지우기', onClear: () => setValue('') };
      return <FormField label="닉네임" value={value} onChange={setValue} clear={clear} />;
    }
    render(<Emptied />);

    const field = screen.getByRole('textbox', { name: '닉네임' });
    fireEvent.click(screen.getByRole('button', { name: '지우기' }));
    expect(field).toHaveValue('');
    expect(screen.queryByRole('button', { name: '지우기' })).not.toBeInTheDocument();

    fireEvent.change(field, { target: { value: '새 이름' } });
    expect(screen.getByRole('button', { name: '지우기' })).toBeInTheDocument();
  });

  it('keeps the name of a field whose label only a screen reader hears', () => {
    render(<Controlled label="새 닉네임" labelHidden look="line" />);

    expect(screen.getByRole('textbox', { name: '새 닉네임' })).toBeInTheDocument();
    expect(screen.getByText('새 닉네임')).toHaveClass('sr-only');
  });

  it('gives an invalid field its edge also in the look that has none', () => {
    render(<Controlled label="현재 비밀번호" type="password" look="tall" error="맞지 않아요." />);

    const field = screen.getByLabelText('현재 비밀번호');
    expect(field).toBeInvalid();
    expect(field).toHaveClass('border-danger-stroke');
    expect(field).not.toHaveClass('border-transparent');
    expect(field).toHaveAccessibleDescription('맞지 않아요.');
  });

  it('shows and hides a password with a named button', () => {
    render(<Controlled label="비밀번호" type="password" autoComplete="current-password" />);

    const field = screen.getByLabelText('비밀번호');
    expect(field).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getByRole('button', { name: passwordVisibilityCopy.show }));
    expect(field).toHaveAttribute('type', 'text');
    fireEvent.click(screen.getByRole('button', { name: passwordVisibilityCopy.hide }));
    expect(field).toHaveAttribute('type', 'password');
  });

  it('keeps the show button off while the field is off', () => {
    render(
      <FormField label="비밀번호" type="password" value="secret" onChange={vi.fn()} disabled />,
    );

    expect(screen.getByRole('button', { name: passwordVisibilityCopy.show })).toBeDisabled();
  });

  // Password managers save and fill the field, and a pasted password goes in.
  it('lets a password manager fill and paste into a password field', () => {
    render(
      <Controlled
        label="새 비밀번호"
        type="password"
        name="new-password"
        autoComplete="new-password"
      />,
    );

    const field = screen.getByLabelText('새 비밀번호');
    expect(field).toHaveAttribute('autocomplete', 'new-password');
    expect(field).toHaveAttribute('name', 'new-password');
    expect(field).toHaveAttribute('autocapitalize', 'none');
    expect(field).toHaveAttribute('spellcheck', 'false');
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    field.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(false);
    fireEvent.change(field, { target: { value: 'pasted-password-123' } });
    expect(field).toHaveValue('pasted-password-123');
  });

  it('gives the several-line box one min-height, its own', () => {
    render(<TextAreaField label="내용" value="" onChange={vi.fn()} />);

    const heights = screen
      .getByRole('textbox', { name: '내용' })
      .className.split(' ')
      .filter((name) => name.startsWith('min-h-'));
    expect(heights).toEqual(['min-h-36']);
  });

  it('a short box says its hint and its count under it', () => {
    render(
      <TextAreaField
        label="내용"
        value="쓴 글"
        onChange={vi.fn()}
        short
        hint="안내"
        count="4/200"
      />,
    );

    const box = screen.getByRole('textbox', { name: '내용' });
    expect(box).toHaveClass('min-h-26');
    expect(box).toHaveAccessibleDescription('안내 4/200');
    const { DOCUMENT_POSITION_FOLLOWING } = Node;
    for (const words of ['안내', '4/200'])
      expect(box.compareDocumentPosition(screen.getByText(words))).toBe(
        DOCUMENT_POSITION_FOLLOWING,
      );
  });
});
