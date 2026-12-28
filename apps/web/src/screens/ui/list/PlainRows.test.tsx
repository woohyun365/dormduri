import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { servicePaths } from '../model/servicePaths';
import { PlainList, PlainRow, PlainSection } from './PlainRows';

describe('PlainRows', () => {
  it('makes a row that opens a page one link with its name and value', () => {
    render(
      <PlainList label="설정">
        <PlainRow label="복구 이메일" value="등록하지 않음" href={servicePaths.settings} />
      </PlainList>,
    );

    const row = within(screen.getByRole('list', { name: '설정' })).getByRole('listitem');
    const link = within(row).getByRole('link', { name: /복구 이메일.*등록하지 않음/ });
    expect(link).toHaveAttribute('href', servicePaths.settings);
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
  });

  it('makes a row that acts in place one button, which takes no press while it runs', () => {
    const onPress = vi.fn();
    const { rerender } = render(<PlainRow label="로그아웃" onPress={onPress} />);
    fireEvent.click(screen.getByRole('button', { name: '로그아웃' }));
    expect(onPress).toHaveBeenCalledTimes(1);

    rerender(<PlainRow label="로그아웃" onPress={onPress} holding />);
    const held = screen.getByRole('button', { name: '로그아웃' });
    fireEvent.click(held);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(held).toHaveAttribute('aria-disabled', 'true');
    // It keeps the focus, so it is not disabled for the browser.
    expect(held).toBeEnabled();
  });

  it('draws a row that only says a value with nothing to press', () => {
    render(<PlainRow label="버전" value="1234567" valueTone="quiet" />);

    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('1234567')).toBeInTheDocument();
  });

  it('names a section also when its title is only for a screen reader', () => {
    render(
      <PlainSection id="basic" title="기본 정보" titleHidden>
        content
      </PlainSection>,
    );

    const section = screen.getByRole('region', { name: '기본 정보' });
    expect(within(section).getByRole('heading', { name: '기본 정보' })).toHaveClass('sr-only');
  });
});
