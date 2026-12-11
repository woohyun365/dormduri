import { fireEvent, render, screen } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { sessionRecoveryCopy } from '../model/frameCopy';
import { SessionRecoveryScreen } from './SessionRecoveryScreen';

type ImageSource = string | { src: string };
const srcOf = (src: ImageSource) => (typeof src === 'string' ? src : src.src);

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    className,
  }: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src: ImageSource }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={srcOf(src)} alt={alt} className={className} />
  ),
  getImageProps: ({ src, alt }: { src: ImageSource; alt: string }) => ({
    props: { src: srcOf(src), alt },
  }),
}));

// VL-14, the service's part: the login state could not be confirmed on a service or account page. '다시 확인'
// asks the controller to check the session again; the screen has no way to log out.
describe('SessionRecoveryScreen', () => {
  it('asks to check the session again with 다시 확인', () => {
    const onRetry = vi.fn();
    render(<SessionRecoveryScreen onRetry={onRetry} />);

    expect(
      screen.getByRole('heading', { level: 1, name: sessionRecoveryCopy.title }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: sessionRecoveryCopy.retry }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('offers no logout and no other action than checking again', () => {
    render(<SessionRecoveryScreen onRetry={vi.fn()} />);

    expect(screen.queryByRole('button', { name: /로그아웃/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /로그아웃/ })).toBeNull();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      sessionRecoveryCopy.retry,
    ]);
  });

  it('follows the OS palette, keeps the picture panel dark and names no internal wording', () => {
    const { container } = render(<SessionRecoveryScreen onRetry={vi.fn()} />);

    expect(container.firstElementChild).toHaveAttribute('data-palette', 'auto');
    expect(container.querySelector('aside')).toHaveAttribute('data-palette', 'dark');
    expect(container).not.toHaveTextContent(INTERNAL_COPY_PATTERN);
  });
});
