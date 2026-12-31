import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startLivingScene, type LivingScene } from './livingScene';
import { nowhere, type SceneLayout } from './sceneLayout';
import { restingLook } from './sceneLook';

// A picture that moves in spells (the auth screens'). What every living picture does is in
// landing/components/film/livingScene.test.tsx.

const drawArrays = vi.fn();
const context = new Proxy({} as Record<string, unknown>, {
  get: (_, name: string) => {
    if (name === 'drawArrays') return drawArrays;
    if (name === 'getProgramParameter') return () => true;
    if (name === 'getExtension') return () => null;
    if (name === 'getAttribLocation') return () => 0;
    return /^[A-Z_0-9]+$/.test(name) ? 1 : () => ({});
  },
});

const layout: SceneLayout = {
  size: [1122, 1402],
  unit: 1,
  lampLeft: nowhere,
  lampRight: nowhere,
  moon: nowhere,
  earLeft: nowhere,
  earRight: nowhere,
  mug: nowhere,
  windowFrom: nowhere,
  windowTo: nowhere,
  floor: nowhere,
  sides: nowhere,
  headLeft: nowhere,
  headRight: nowhere,
  leavesLeft: nowhere,
  leavesRight: nowhere,
  center: nowhere,
  book: nowhere,
  eyes: [
    [0, 0, 1, 1],
    [0, 0, 1, 1],
    [0, 0, 1, 1],
    [0, 0, 1, 1],
  ],
};

let frames: FrameRequestCallback[] = [];
let now = 0;
/** Runs frames until none is asked for or `limit` ms went by; the ms it took. */
function runOut(limit = 20_000) {
  const from = now;
  while (frames.length > 0 && now - from < limit) {
    now += 1000 / 60;
    frames.shift()!(now);
  }
  return now - from;
}

let scene: LivingScene;

beforeEach(async () => {
  frames = [];
  now = 0;
  const canvas = document.createElement('canvas');
  Object.defineProperties(canvas, { clientWidth: { value: 640 }, clientHeight: { value: 800 } });
  vi.spyOn(canvas, 'getContext').mockReturnValue(context as never);
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ close: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []));
  const picture = document.createElement('img');
  Object.defineProperties(picture, {
    complete: { value: true },
    naturalWidth: { value: 1122 },
    naturalHeight: { value: 1402 },
  });
  scene = startLivingScene({
    canvas,
    picture,
    layouts: { wide: layout, tall: layout },
    flicker: true,
    still: false,
    spells: true,
    paused: false,
    look: restingLook,
    box: 800,
    onReady: () => {},
    onLost: () => {},
  })!;
  await vi.waitFor(() => expect(frames).toHaveLength(1));
});

afterEach(() => {
  scene.destroy();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  drawArrays.mockClear();
});

describe('저절로 멎는 그림', () => {
  it('5초 안에 멎고, 부르기 전에는 다시 그리지 않는다', () => {
    const took = runOut();
    expect(took).toBeGreaterThan(4000);
    expect(took).toBeLessThan(5000);
    drawArrays.mockClear();

    scene.stir();
    const again = runOut();
    expect(again).toBeGreaterThan(4000);
    expect(again).toBeLessThan(5000);
    expect(drawArrays).toHaveBeenCalled();
  });

  it('움직이는 동안 불러도 길어지지 않는다', () => {
    const before = runOut(3000);
    scene.stir();
    expect(before + runOut()).toBeLessThan(5000);
  });

  it('화면이 따라오지 못하면 곧 멎고, 불러도 다시 움직이지 않는다', () => {
    const slowly = () => {
      const from = now;
      while (frames.length > 0 && now - from < 20_000) {
        now += 70;
        frames.shift()!(now);
      }
      return now - from;
    };
    expect(slowly()).toBeLessThan(1000);

    scene.stir();
    expect(slowly()).toBeLessThan(200);
  });

  it('멎은 뒤에도 바뀐 모습과 마우스는 따라가고 다시 멎는다', () => {
    runOut();
    drawArrays.mockClear();
    scene.setLook({ ...restingLook, eyesLeft: 1 }, 0.14);
    expect(runOut()).toBeLessThan(2000);
    expect(drawArrays).toHaveBeenCalled();

    drawArrays.mockClear();
    // jsdom has no PointerEvent of a mouse.
    window.dispatchEvent(
      Object.assign(new MouseEvent('pointermove', { clientX: 900, clientY: 40 }), {
        pointerType: 'mouse',
      }),
    );
    expect(runOut()).toBeLessThan(5000);
    expect(drawArrays).toHaveBeenCalled();
  });
});
