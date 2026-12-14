import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { Callout, FormMessage } from './Callout';

describe('Callout', () => {
  // The tone is told by its own icon as well as color.
  it('gives each tone its own icon', () => {
    const { container } = render(
      <>
        <Callout tone="danger" title="막힘" />
        <Callout tone="caution" title="주의" />
        <Callout tone="positive" title="완료" />
        <Callout tone="info" title="안내" />
      </>,
    );

    // The icon's lucide name (it differs between lucide versions); each box has one, and no two tones share it.
    const icons = [...container.querySelectorAll('div > svg')].map((icon) =>
      [...icon.classList].find((name) => name.startsWith('lucide-') && name !== 'lucide'),
    );
    expect(icons).toHaveLength(4);
    expect(icons.every(Boolean)).toBe(true);
    expect(new Set(icons).size).toBe(4);
  });

  it('reads the title, the detail and the action', () => {
    render(
      <Callout
        tone="info"
        role="status"
        title="안내"
        detail="자세한 내용"
        action={<a href="/x">열기</a>}
      />,
    );

    const box = screen.getByRole('status');
    expect(box).toHaveTextContent('안내자세한 내용열기');
    expect(screen.getByRole('link', { name: '열기' })).toBeInTheDocument();
  });

  it('announces a form result as an alert', () => {
    render(<FormMessage id="login-result">이메일 또는 비밀번호를 확인해 주세요.</FormMessage>);

    expect(screen.getByRole('alert')).toHaveTextContent('이메일 또는 비밀번호를 확인해 주세요.');
    expect(screen.getByRole('alert')).toHaveAttribute('id', 'login-result');
  });

  it('takes the focus a screen moves to it without joining the Tab order', () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <>
        <FormMessage focusRef={ref}>이메일 또는 비밀번호를 확인해 주세요.</FormMessage>
        <Callout tone="info" role="status" title="안내" />
      </>,
    );

    ref.current?.focus();
    expect(screen.getByRole('alert')).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('status')).not.toHaveAttribute('tabindex');
  });
});
