import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FormField } from '@/screens/ui/form';
import type { LivingSceneOptions } from '@/screens/ui/livingPicture/livingScene';
import { passwordVisibilityCopy } from '@/screens/ui/model/formCopy';
import { motionCopy } from '@/screens/ui/model/motionCopy';
import { ArtPanel } from './ArtPanel';

// The picture's drawing is a stand-in (it is in landing/components/film/livingScene.test.tsx): what the auth screens ask
// of it, and when they do not ask at all.

vi.mock('./art/rug-notebook-tall.webp', () => ({
  default: { src: '/media/rug-notebook-tall.webp', width: 1122, height: 1402 },
}));

const scene = {
  setLook: vi.fn(),
  setBox: vi.fn(),
  setPaused: vi.fn(),
  setVisible: vi.fn(),
  sharpen: vi.fn(),
  destroy: vi.fn(),
};
const start = vi.hoisted(() => vi.fn());
vi.mock('@/screens/ui/livingPicture/livingScene', () => ({ startLivingScene: start }));

let seen = true;
let pictureWidth = 1122;
let reduced = false;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  seen = true;
  pictureWidth = 1122;
  reduced = false;
  start.mockReset().mockImplementation((options: LivingSceneOptions) => {
    options.onReady();
    return scene;
  });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private readonly tell: (entries: { isIntersecting: boolean }[]) => void) {}
      observe = () => this.tell([{ isIntersecting: seen }]);
      disconnect = () => {};
    },
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = () => {};
      disconnect = () => {};
    },
  );
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('reduced-motion'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockImplementation(
    () => pictureWidth,
  );
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(1402);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'connection');
  for (const call of Object.values(scene)) call.mockClear();
});

const settle = () => act(() => vi.advanceTimersByTimeAsync(3000));
const lastEyes = () => {
  const look = scene.setLook.mock.lastCall![0] as LivingSceneOptions['look'];
  return [look.eyesLeft, look.eyesRight];
};

describe('인증 화면의 살아 있는 그림', () => {
  it('화면이 선 뒤에 시작하고, 그때부터 멈춤 버튼이 있다', async () => {
    render(<ArtPanel band />);
    expect(start).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: motionCopy.pause })).not.toBeInTheDocument();

    await settle();
    expect(start).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: motionCopy.pause }));
    expect(scene.setPaused).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: motionCopy.play }));
    expect(scene.setPaused).toHaveBeenLastCalledWith(false);
  });

  it.each([
    ['움직임을 줄인 기기', () => (reduced = true)],
    [
      '데이터를 아끼는 기기',
      () =>
        Object.defineProperty(navigator, 'connection', {
          configurable: true,
          value: { saveData: true },
        }),
    ],
    ['그림이 없는 화면', () => (pictureWidth = 1)],
    ['그림이 보이지 않는 동안', () => (seen = false)],
  ])('%s에서는 시작하지 않고 멈춘 그림이다', async (_, given) => {
    given();
    const { container } = render(<ArtPanel band />);
    await settle();

    expect(start).not.toHaveBeenCalled();
    expect(container.querySelector('canvas')).not.toHaveAttribute('data-drawn');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('WebGL이 없으면 멈춘 그림이고 멈춤 버튼도 없다', async () => {
    start.mockReset().mockReturnValue(null);
    const { container } = render(<ArtPanel band />);
    await settle();

    expect(start).toHaveBeenCalled();
    expect(container.querySelector('canvas')).not.toHaveAttribute('data-drawn');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('비밀번호를 적는 동안 눈을 감고, 글자를 보이면 한 마리만 뜬다', async () => {
    render(
      <>
        <ArtPanel band />
        <FormField label="이메일" value="" onChange={() => {}} autoComplete="username" />
        <FormField
          label="비밀번호"
          value=""
          onChange={() => {}}
          type="password"
          autoComplete="current-password"
        />
      </>,
    );
    await settle();

    act(() => screen.getByLabelText('이메일').focus());
    await settle();
    expect(lastEyes()).toEqual([0, 0]);

    act(() => screen.getByLabelText('비밀번호').focus());
    await settle();
    expect(lastEyes()).toEqual([1, 1]);

    const show = screen.getByRole('button', { name: passwordVisibilityCopy.show });
    act(() => show.focus());
    fireEvent.click(show);
    await settle();
    expect(lastEyes()).toEqual([1, 0]);

    act(() => (document.activeElement as HTMLElement).blur());
    await settle();
    expect(lastEyes()).toEqual([0, 0]);
  });

  it('마지막 화면에서는 같은 그림에 아침이 온다', async () => {
    const { rerender } = render(<ArtPanel />);
    await settle();
    rerender(<ArtPanel band finished />);
    await settle();

    expect(start).toHaveBeenCalledTimes(1);
    expect(scene.setLook.mock.lastCall![0]).toMatchObject({ rise: 0.55, eyesLeft: 0 });
  });
});
