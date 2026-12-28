import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { restingLook } from './filmLook';
import { startLivingScene, type LivingScene, type LivingSceneOptions } from './livingScene';

// jsdom has no WebGL: a stand-in context that takes every call and counts the frames drawn.
const drawArrays = vi.fn();
function fakeContext() {
  const answers: Record<string, unknown> = {
    drawArrays,
    getProgramParameter: () => true,
    getExtension: () => null,
    getAttribLocation: () => 0,
  };
  return new Proxy(answers, {
    get: (target, name: string) => target[name] ?? (/^[A-Z_0-9]+$/.test(name) ? 1 : () => ({})),
  });
}

let frames: FrameRequestCallback[] = [];
let now = 0;
/** Runs what is scheduled, frame after frame, and returns how many frames were asked for. */
function run(count: number) {
  let ran = 0;
  for (let index = 0; index < count && frames.length > 0; index += 1) {
    const [next] = frames.splice(0, 1);
    now += 1000 / 60;
    next!(now);
    ran += 1;
  }
  return ran;
}

let scene: LivingScene | null = null;
const onReady = vi.fn();
const onLost = vi.fn();
let canvas: HTMLCanvasElement;

async function start(options: Partial<LivingSceneOptions> = {}) {
  const picture = document.createElement('img');
  Object.defineProperties(picture, {
    complete: { value: true },
    naturalWidth: { value: 1672 },
    naturalHeight: { value: 941 },
  });
  scene = startLivingScene({
    canvas,
    picture,
    scene: 'night',
    still: false,
    paused: false,
    look: restingLook,
    box: 900,
    onReady,
    onLost,
    ...options,
  });
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  return scene;
}

beforeEach(() => {
  frames = [];
  now = 0;
  canvas = document.createElement('canvas');
  Object.defineProperties(canvas, { clientWidth: { value: 1440 }, clientHeight: { value: 900 } });
  vi.spyOn(canvas, 'getContext').mockReturnValue(fakeContext() as never);
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ close: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal('cancelAnimationFrame', () => {
    frames = [];
  });
});

afterEach(() => {
  scene?.destroy();
  scene = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  drawArrays.mockClear();
  onReady.mockClear();
  onLost.mockClear();
});

describe('startLivingScene', () => {
  it('leaves the page its image where the browser gives no WebGL of its own', async () => {
    const getContext = vi.spyOn(canvas, 'getContext').mockReturnValue(null);
    expect(await start()).toBeNull();
    // Software drawing counts as none: it would hold the page up.
    expect(getContext).toHaveBeenCalledWith(
      'webgl',
      expect.objectContaining({ failIfMajorPerformanceCaveat: true }),
    );
    expect(frames).toHaveLength(0);
  });

  it('draws at half the rate while only the room breathes', async () => {
    await start();
    // The canvas first grows to its own size over two seconds.
    run(150);
    drawArrays.mockClear();
    expect(run(60)).toBe(60);
    expect(drawArrays.mock.calls.length).toBeGreaterThan(20);
    expect(drawArrays.mock.calls.length).toBeLessThanOrEqual(31);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('asks for no frame while it is out of sight', async () => {
    const living = await start();
    run(5);
    living!.setVisible(false);
    run(5);
    expect(frames).toHaveLength(0);
    drawArrays.mockClear();
    living!.setVisible(true);
    run(5);
    expect(drawArrays).toHaveBeenCalled();
  });

  it('comes to rest when the visitor pauses, and still follows the page', async () => {
    const living = await start();
    living!.setPaused(true);
    run(400);
    expect(frames).toHaveLength(0);
    drawArrays.mockClear();
    living!.setLook({ ...restingLook, dim: 0.6 });
    run(400);
    expect(drawArrays).toHaveBeenCalled();
    expect(frames).toHaveLength(0);
  });

  it('draws one frame for each change under reduced motion', async () => {
    const living = await start({ still: true });
    run(10);
    expect(frames).toHaveLength(0);
    drawArrays.mockClear();
    living!.setLook({ ...restingLook, lampLeft: 0 });
    run(10);
    expect(drawArrays.mock.calls.length).toBeLessThanOrEqual(2);
    expect(frames).toHaveLength(0);
  });

  it('fetches the original file only when asked, once, for the cut on the page', async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      'Image',
      class {
        set src(file: string) {
          asked.push(file);
        }
        decode = () => Promise.resolve();
      },
    );
    const living = await start({ originals: { wide: '/wide.webp', tall: '/tall.webp' } });
    run(150);
    expect(asked).toEqual([]);
    living!.sharpen();
    living!.sharpen();
    expect(asked).toEqual(['/wide.webp']);
  });

  it('gives the page its image back when the browser takes the context away', async () => {
    await start();
    run(3);
    canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(frames).toHaveLength(0);
  });
});
