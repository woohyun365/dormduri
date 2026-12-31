import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LandingScreen } from '../../LandingScreen';
import { landingCopy, landingSectionIds, pairSheets, roomCopy } from '../../model/landingCopy';
import { LANDING_SURFACE_SECTION_IDS } from '../../model/landingPolicyCopy';
import { roomHabits } from '../../model/roomHabits';
import type { LivingSceneOptions } from './livingScene';

// The whole page with motion allowed and stand-in scenes: what the film passes to the pictures, the typed
// question and the room. The scenes themselves are in livingScene.test.tsx.

type SceneSpy = ReturnType<typeof sceneSpy>;
const sceneSpy = (options: LivingSceneOptions) => ({
  options,
  setLook: vi.fn(),
  setBox: vi.fn(),
  setPaused: vi.fn(),
  setVisible: vi.fn(),
  sharpen: vi.fn(),
  destroy: vi.fn(),
});
const scenes = vi.hoisted(() => [] as unknown[]) as SceneSpy[];

vi.mock('./livingScene', () => ({
  startLivingScene: (options: LivingSceneOptions) => {
    const scene = sceneSpy(options);
    scenes.push(scene);
    return scene;
  },
}));

type ImageSource = string | { src: string };
const srcOf = (src: ImageSource) => (typeof src === 'string' ? src : src.src);
vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
  }: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src: ImageSource }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={srcOf(src)} alt={alt} />
  ),
  getImageProps: ({ src, alt }: { src: ImageSource; alt: string }) => ({
    props: { src: srcOf(src), srcSet: srcOf(src), alt },
  }),
}));

let reduced = false;
const onSetting = new Set<() => void>();
/** The visitor turns the system's reduced motion on or off with the page open. */
function setReduced(value: boolean) {
  reduced = value;
  act(() => onSetting.forEach((listener) => listener()));
}

const screenHeight = 800;
/** Where the parts of the page stand on the screen; one not named is far below it. */
let places: Record<string, { top: number; height: number }> = {};
const box = (top: number, height: number) =>
  ({ top, height, bottom: top + height, left: 0, right: 0, width: 0, x: 0, y: top }) as DOMRect;

const part = (name: string) => document.querySelector<HTMLElement>(`[data-film="${name}"]`)!;

/** Lets a part's stage hold the screen, for a run of one more screen. */
function pin(name: string) {
  const stage = part(name).querySelector<HTMLElement>('[data-film-stage]')!;
  stage.style.position = 'sticky';
  Object.defineProperty(stage, 'clientHeight', { value: screenHeight });
  Object.defineProperty(part(name), 'clientHeight', { value: 2 * screenHeight });
}

async function wait(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

async function scroll() {
  fireEvent.scroll(window);
  await wait(50);
}

/** The page open long enough for its scenes to have started. */
async function open() {
  render(<LandingScreen />);
  await wait(3000);
  const night = scenes.find(({ options }) => options.scene === 'night')!;
  const dawn = scenes.find(({ options }) => options.scene === 'dawn')!;
  return { night, dawn };
}

const typedQuestion = () =>
  document.querySelector('#' + LANDING_SURFACE_SECTION_IDS.hero + ' button [aria-hidden]')!
    .textContent;
const shownHabit = () =>
  within(screen.getByRole('group', { name: roomCopy.pickLabel })).getByRole('button', {
    pressed: true,
  }).textContent;

const scrollTo = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  scenes.length = 0;
  onSetting.clear();
  reduced = false;
  places = { hero: { top: 0, height: screenHeight } };
  vi.stubGlobal('innerHeight', screenHeight);
  vi.stubGlobal('scrollTo', scrollTo);
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query.includes('reduce') && reduced;
    },
    media: query,
    addEventListener: (_: string, listener: () => void) => onSetting.add(listener),
    removeEventListener: (_: string, listener: () => void) => onSetting.delete(listener),
  }));
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('IntersectionObserver', NoopObserver);
  vi.stubGlobal('ResizeObserver', NoopObserver);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const name = this.dataset.film ?? (this.tagName === 'H1' ? 'title' : '');
    const place = places[name] ?? { top: 10 * screenHeight, height: screenHeight };
    return box(place.top, place.height);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  scrollTo.mockClear();
});

describe('the landing film', () => {
  it('stops the pictures, the typed question and the room with one switch', async () => {
    const { night, dawn } = await open();
    places = { room: { top: 0, height: screenHeight } };
    await scroll();
    const question = typedQuestion();
    await wait(4300);
    // All three move by themselves.
    expect(night.setPaused).toHaveBeenLastCalledWith(false);
    expect(typedQuestion()).not.toBe(question);
    expect(shownHabit()).toBe(roomHabits[1]!.label);

    fireEvent.click(screen.getAllByRole('button', { name: landingCopy.pauseLabel })[0]!);
    await wait(50);
    expect(night.setPaused).toHaveBeenLastCalledWith(true);
    expect(dawn.setPaused).toHaveBeenLastCalledWith(true);
    const stopped = typedQuestion();
    await wait(10_000);
    expect(typedQuestion()).toBe(stopped);
    expect(shownHabit()).toBe(roomHabits[1]!.label);

    fireEvent.click(screen.getAllByRole('button', { name: landingCopy.playLabel })[1]!);
    await wait(4300);
    expect(night.setPaused).toHaveBeenLastCalledWith(false);
    expect(dawn.setPaused).toHaveBeenLastCalledWith(false);
    expect(shownHabit()).toBe(roomHabits[2]!.label);
  });

  it('keeps the room as it is while the focus is on one of its habits', async () => {
    await open();
    places = { room: { top: 0, height: screenHeight } };
    await scroll();
    const pick = within(screen.getByRole('group', { name: roomCopy.pickLabel }));
    const last = pick.getByRole('button', { name: roomHabits.at(-1)!.label });
    act(() => last.focus());
    await wait(10_000);
    expect(shownHabit()).toBe(roomHabits[0]!.label);
    act(() => last.blur());
    await wait(4300);
    expect(shownHabit()).toBe(roomHabits[1]!.label);
  });

  it('draws the night only while the page shows it, and the morning only at the end', async () => {
    const { night, dawn } = await open();
    expect(night.setVisible).toHaveBeenLastCalledWith(true);
    expect(dawn.setVisible).toHaveBeenLastCalledWith(false);

    // The questions: the sky behind them stands.
    places = { notices: { top: -100, height: screenHeight } };
    await scroll();
    expect(night.setPaused).toHaveBeenLastCalledWith(true);

    places = { notices: { top: -1600, height: 800 }, closing: { top: 0, height: screenHeight } };
    await scroll();
    expect(night.setVisible).toHaveBeenLastCalledWith(false);
    expect(dawn.setVisible).toHaveBeenLastCalledWith(true);
  });

  it('darkens the moon only while words pass over it', async () => {
    const { night } = await open();
    const cloud = () => (night.setLook.mock.lastCall![0] as { cloud: number }).cloud;
    expect(cloud()).toBe(0);
    places = { hero: { top: -200, height: 900 } };
    await scroll();
    expect(cloud()).toBe(1);
    places = { hero: { top: -900, height: 900 }, room: { top: 0, height: screenHeight } };
    await scroll();
    expect(cloud()).toBe(0);
    places = { hero: { top: -1100, height: 900 }, room: { top: -200, height: screenHeight } };
    await scroll();
    expect(cloud()).toBe(1);
  });

  it('stills the pictures when the visitor asks for reduced motion with the page open', async () => {
    const { night, dawn } = await open();
    expect(night.options.still).toBe(false);

    setReduced(true);
    expect(night.destroy).toHaveBeenCalled();
    expect(dawn.destroy).toHaveBeenCalled();
    await wait(3000);
    expect(scenes.slice(2).map(({ options }) => options.still)).toEqual([true, true]);
  });

  it('gives the header its background as the first words come up to it', async () => {
    places = { hero: { top: 0, height: 900 }, title: { top: 300, height: 100 } };
    await open();
    const root = document.querySelector('[data-palette="dark"]')!;
    expect(root).toHaveAttribute('data-at-top');

    places = { hero: { top: -290, height: 900 }, title: { top: 10, height: 100 } };
    await scroll();
    expect(root).not.toHaveAttribute('data-at-top');
  });

  it('changes to one whole step at a time, in both directions and past one', async () => {
    await open();
    pin('steps');
    const steps = [...document.querySelectorAll<HTMLElement>('[data-film-step]')];
    const at = async (run: number) => {
      places = { steps: { top: -run * screenHeight, height: 2 * screenHeight } };
      await scroll();
      return steps.map((step) => step.dataset.filmStep);
    };
    expect(await at(0.25)).toEqual(['here', 'ahead', 'ahead']);
    expect(await at(0.41)).toEqual(['behind', 'here', 'ahead']);
    expect(await at(0.4)).toEqual(['here', 'ahead', 'ahead']);
    expect(await at(0.9)).toEqual(['behind', 'behind', 'here']);
  });

  it('lays the cards on one another whole or not at all as the page scrolls', async () => {
    await open();
    pin('items');
    const at = async (run: number) => {
      places = { items: { top: -run * screenHeight, height: 2 * screenHeight } };
      await scroll();
      return part('items')
        .querySelector<HTMLElement>('[style*="--overlap"]')!
        .style.getPropertyValue('--overlap');
    };
    expect(await at(0.5)).toBe('0');
    // Where the keyboard finds the button, a pixel more or less.
    expect(await at(0.605)).toBe('0');
    expect(await at(0.67)).toBe('1');
    expect(within(part('items')).getByRole('button', { name: pairSheets.part })).toBeVisible();
    expect(await at(0.5)).toBe('0');
  });

  it('opens a stage for the control the keyboard reaches, not for a link to the section', async () => {
    await open();
    pin('items');
    pin('room');
    // The cards are only coming; the room has gone up and its words with it.
    places = {
      items: { top: 0, height: 2 * screenHeight },
      room: { top: -1200, height: 2 * screenHeight },
    };

    act(() => document.getElementById(landingSectionIds.items)!.focus());
    expect(scrollTo).not.toHaveBeenCalled();

    act(() => part('items').querySelector('button')!.focus());
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0.6 * screenHeight, behavior: 'instant' });

    act(() => part('room').querySelector('button')!.focus());
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: -1200 + 0.4 * screenHeight,
      behavior: 'instant',
    });

    // A scroll under way that carries the page past the room is taken back; a later one is the visitor's.
    scrollTo.mockClear();
    await scroll();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    await wait(600);
    await scroll();
    expect(scrollTo).toHaveBeenCalledTimes(1);

    // In the open room the focus moves nothing.
    places = { room: { top: -300, height: 2 * screenHeight } };
    scrollTo.mockClear();
    act(() => part('room').querySelectorAll('button')[1]!.focus());
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
