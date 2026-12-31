import { overscan, type SceneLayout } from './sceneLayout';
import { clamp, type SceneLook } from './sceneLook';
import { sceneFragmentShader, sceneVertexShader } from './sceneShader';

// Draws a picture alive on a canvas (sceneShader). It takes the picture file the page
// has already shown, so nothing more is loaded, and it draws only while the canvas can be seen: at the
// screen's rate while the page scrolls or a light changes, at 30 a second while only the room breathes,
// and not at all when nothing moves. Loaded on its own after the page (loadLivingScene), never with it.

export interface LivingScene {
  /** The state to ease to; `pace` is the part of the way taken each 60th of a second. */
  setLook(look: SceneLook, pace?: number): void;
  /** The height from the canvas's top that the picture covers, in CSS pixels. */
  setBox(height: number): void;
  setPaused(paused: boolean): void;
  /** Another spell, where the picture moves in `spells`; one under way goes on. */
  stir(): void;
  setVisible(visible: boolean): void;
  /** Fetch the original file for the drawing: lit up, the page's smaller image shows its blocks. */
  sharpen(): void;
  destroy(): void;
}

export interface LivingSceneOptions {
  canvas: HTMLCanvasElement;
  /** The page's own image element of the same picture. */
  picture: HTMLImageElement;
  /** The original files, for `sharpen`. */
  originals?: Readonly<Record<'wide' | 'tall', string>>;
  /** Where things are in the picture's wide and tall cut; the image's own shape picks one. */
  layouts: Readonly<Record<'wide' | 'tall', SceneLayout>>;
  /** The lamps flicker (a night picture). */
  flicker: boolean;
  /** Reduced motion: every change lands at once and nothing moves by itself. */
  still: boolean;
  /** It moves by itself for a spell of under five seconds and rests until `stir`; without it, it never rests. */
  spells?: boolean;
  paused: boolean;
  look: SceneLook;
  box: number;
  /** The first frame is on the canvas. */
  onReady: () => void;
  /** The browser took the drawing context away; the canvas shows nothing any more. */
  onLost: () => void;
}

// Above this many pixels a frame costs more and shows nothing new: the picture files are 1,672 wide.
const mostPixels = 2_200_000;
const mostDensity = 1.75;
const quietFrame = 1000 / 31;
// A screen that cannot keep about 22 frames a second gets a coarser canvas, then a still picture.
// Low power mode's 30 a second stays.
const slowFrame = 45;
const slowFrames = 40;
// A picture that moves in spells stands beside a form: a few slow frames and it rests for good, before typing lags.
const slowFramesInSpells = 6;
const coarserSteps = [1, 0.7, 0.5];
// Where a still picture stands in its turn: no blink, the steam up.
const stillTime = 0.5;
// A spell runs at full pace and slows to a rest: under the five seconds past which moving things need a stop button
// (WCAG 2.2.2). It takes the picture's time on by 4 seconds, and no blink is under way at a multiple of that.
const spellFull = 3200;
const spellSlowing = 1600;
const spellEnd = spellFull + spellSlowing;

/** How far a spell has taken the picture's time, after `spent` of its own. */
function spellTime(spent: number) {
  const slowing = clamp((spent - spellFull) / spellSlowing);
  return Math.min(spent, spellFull) + spellSlowing * (slowing - (slowing * slowing) / 2);
}

type LayoutPoint = Exclude<keyof SceneLayout, 'unit' | 'eyes'>;
const layoutUniforms: Record<LayoutPoint, string> = {
  size: 'uSize',
  lampLeft: 'uLampLeft',
  lampRight: 'uLampRight',
  moon: 'uMoon',
  earLeft: 'uEarLeft',
  earRight: 'uEarRight',
  mug: 'uMug',
  windowFrom: 'uWindowFrom',
  windowTo: 'uWindowTo',
  floor: 'uFloor',
  sides: 'uSides',
  headLeft: 'uHeadLeft',
  headRight: 'uHeadRight',
  leavesLeft: 'uLeavesLeft',
  leavesRight: 'uLeavesRight',
  center: 'uCenter',
  book: 'uBook',
};

const lookUniforms: Record<Exclude<keyof SceneLook, 'eyesLeft' | 'eyesRight'>, string> = {
  zoom: 'uZoom',
  sky: 'uSky',
  lampLeft: 'uOnLeft',
  lampRight: 'uOnRight',
  sound: 'uSound',
  scrim: 'uScrim',
  dim: 'uDim',
  cloud: 'uCloud',
  dawn: 'uDawn',
  screen: 'uScreen',
  snow: 'uSnow',
  rise: 'uRise',
};

/** How closed the eyes are at a time of the turn: a quick blink at each of `starts`. */
function blink(time: number, starts: readonly number[]) {
  const closest = Math.min(...starts.map((start) => Math.abs(time - start - 0.11)));
  return clamp(1 - Math.max(0, closest - 0.035) / 0.075);
}

function buildProgram(gl: WebGLRenderingContext) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, sceneVertexShader],
    [gl.FRAGMENT_SHADER, sceneFragmentShader],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return program;
}

/** Null where the browser has no WebGL of its own graphics chip; the page then keeps its image. */
export function startLivingScene(options: LivingSceneOptions): LivingScene | null {
  const {
    canvas,
    picture,
    originals,
    layouts,
    flicker,
    still,
    spells = false,
    onReady,
    onLost,
  } = options;
  // Software drawing would hold the page up: such a browser counts as having none.
  const context = canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: true,
  });
  if (!context) return null;
  const gl = context;
  const program = buildProgram(gl);
  if (!program) return null;
  const compiling = gl.getExtension('KHR_parallel_shader_compile');

  const locations = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
    return locations.get(name) ?? null;
  };

  const look = { ...options.look };
  let target = options.look;
  let pace = 0.07;
  let box = options.box;
  let boxTarget = options.box;
  // Starts at the image's own size, so the canvas can take its place unseen.
  let over = 1;
  let paused = options.paused;
  let visible = true;
  let ended = false;
  let linked = false;
  let drawable = false;
  let shown = false;
  let changed = true;
  let request = 0;
  let last = 0;
  let drawn = 0;
  let time = still ? stillTime * 1000 : 0;
  let slow = 0;
  let coarser = 0;
  let resting = still;
  let spent = 0;
  const moves = () => !resting && !paused && (!spells || spent < spellEnd);
  const pointer = { x: 0, y: 0, toX: 0, toY: 0 };

  const cut = () => (picture.naturalWidth > picture.naturalHeight ? 'wide' : 'tall');

  function applyLayout() {
    const layout = layouts[cut()];
    for (const [key, name] of Object.entries(layoutUniforms) as [LayoutPoint, string][]) {
      gl.uniform2f(at(name), layout[key][0], layout[key][1]);
    }
    gl.uniform1f(at('uUnit'), layout.unit);
    gl.uniform4fv(at('uEyes[0]'), layout.eyes.flat());
    gl.uniform1f(at('uFlicker'), flicker ? 1 : 0);
  }

  let loading = 0;
  let sharp = false;
  async function loadPicture() {
    if (!linked || !picture.complete || !picture.naturalWidth) return;
    const turn = ++loading;
    // Decoded off the main thread; an old browser decodes at the upload.
    const source = await createImageBitmap(picture).catch(() => picture);
    if (ended || turn !== loading) return;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
    if ('close' in source) source.close();
    applyLayout();
    drawable = true;
    changed = true;
    schedule();
    if (sharp) void loadOriginal(turn);
  }

  // The same picture again from its original file; without it the drawing stays as it is.
  async function loadOriginal(turn: number) {
    const file = originals?.[cut()];
    if (!file) return;
    const original = new Image();
    original.fetchPriority = 'low';
    original.src = file;
    try {
      await original.decode();
      const source = await createImageBitmap(original);
      if (!ended && turn === loading) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
        changed = true;
        schedule();
      }
      source.close();
    } catch {
      // Offline, or an old browser.
    }
  }

  function finishProgram() {
    if (ended) return;
    if (compiling && !gl.getProgramParameter(program!, compiling.COMPLETION_STATUS_KHR)) {
      window.setTimeout(finishProgram, 30);
      return;
    }
    if (!gl.getProgramParameter(program!, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    // One triangle that covers the canvas.
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program!, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ] as const) {
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    }
    linked = true;
    void loadPicture();
  }

  /** One step toward the target; true while something is still on its way. */
  function ease(elapsed: number) {
    const part = still ? 1 : 1 - (1 - pace) ** (elapsed / (1000 / 60));
    let moving = false;
    for (const key of Object.keys(look) as (keyof SceneLook)[]) {
      const rest = target[key] - look[key];
      if (Math.abs(rest) < 0.001) {
        look[key] = target[key];
        continue;
      }
      look[key] += rest * part;
      moving = true;
    }
    const boxRest = boxTarget - box;
    if (Math.abs(boxRest) < 0.5) box = boxTarget;
    else {
      box += boxRest * part;
      moving = true;
    }
    if (over < overscan && !(spells && resting)) {
      over = still ? overscan : Math.min(overscan, over + (elapsed / 2000) * (overscan - 1));
      moving = true;
    }
    if (!resting && !paused) {
      pointer.x += (pointer.toX - pointer.x) * 0.05;
      pointer.y += (pointer.toY - pointer.y) * 0.05;
      // Between spells the picture still leans after the mouse, and needs frames for that alone.
      if (!moves() && Math.hypot(pointer.toX - pointer.x, pointer.toY - pointer.y) > 0.004) {
        moving = true;
      }
    }
    return moving;
  }

  function draw() {
    const { clientWidth, clientHeight } = canvas;
    if (!clientWidth || !clientHeight) return;
    const density =
      Math.min(
        window.devicePixelRatio || 1,
        mostDensity,
        Math.sqrt(mostPixels / (clientWidth * clientHeight)),
      ) * coarserSteps[coarser]!;
    const width = Math.round(clientWidth * density);
    const height = Math.round(clientHeight * density);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    const seconds = time / 1000;
    const turn = seconds % 12;
    gl.uniform2f(at('uCanvas'), width, height);
    gl.uniform1f(at('uBox'), box * density);
    gl.uniform1f(at('uOverscan'), over);
    gl.uniform1f(at('uTime'), turn);
    gl.uniform1f(at('uSnowTime'), seconds % 600);
    gl.uniform2f(at('uPointer'), pointer.x, pointer.y * 0.6);
    gl.uniform2f(
      at('uBlink'),
      Math.max(blink(turn, [2.1, 7.4]), look.eyesLeft),
      Math.max(blink(turn, [4, 4.38, 9.6]), look.eyesRight),
    );
    for (const [key, name] of Object.entries(lookUniforms) as [
      keyof typeof lookUniforms,
      string,
    ][]) {
      gl.uniform1f(at(name), key === 'zoom' ? look.zoom * look.zoom : look[key]);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!shown) {
      shown = true;
      onReady();
    }
  }

  /** Coarser, then still, when the screen cannot keep up. */
  function watchPace(elapsed: number) {
    slow = elapsed > slowFrame ? slow + 1 : Math.max(0, slow - 2);
    if (slow < (spells ? slowFramesInSpells : slowFrames)) return;
    slow = 0;
    if (spells) resting = true;
    else if (coarser < coarserSteps.length - 1) coarser += 1;
    else resting = true;
    changed = true;
  }

  function frame(now: number) {
    request = 0;
    if (ended || !visible || document.hidden || !drawable) {
      last = 0;
      return;
    }
    const passed = last ? now - last : 1000 / 60;
    const elapsed = Math.min(passed, 100);
    if (last) watchPace(passed);
    last = now;
    const alive = moves();
    if (alive && spells) {
      const before = spellTime(spent);
      spent += passed;
      time += spellTime(spent) - before;
    } else if (alive) time += elapsed;
    const moving = ease(elapsed);
    if (moving || changed || (alive && now - drawn >= quietFrame - 4)) {
      changed = false;
      drawn = now;
      draw();
    }
    if (moving || alive) schedule();
    else last = 0;
  }

  function schedule() {
    if (!request && !ended && drawable && visible && !document.hidden) {
      request = requestAnimationFrame(frame);
    }
  }

  const wake = () => {
    changed = true;
    schedule();
  };
  const onPointer = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    pointer.toX = (event.clientX / window.innerWidth) * 2 - 1;
    pointer.toY = (event.clientY / window.innerHeight) * 2 - 1;
    if (spells) schedule();
  };
  const onPicture = () => void loadPicture();
  const lose = (event: Event) => {
    event.preventDefault();
    scenery.destroy();
    onLost();
  };
  canvas.addEventListener('webglcontextlost', lose);
  picture.addEventListener('load', onPicture);
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('resize', wake, { passive: true });
  if (!still) window.addEventListener('pointermove', onPointer, { passive: true });

  const scenery: LivingScene = {
    setLook(next, nextPace = 0.07) {
      target = next;
      pace = nextPace;
      schedule();
    },
    setBox(height) {
      boxTarget = height;
      schedule();
    },
    setPaused(value) {
      paused = value;
      schedule();
    },
    stir() {
      if (!spells || spent < spellEnd) return;
      spent = 0;
      schedule();
    },
    setVisible(value) {
      visible = value;
      schedule();
    },
    sharpen() {
      if (sharp) return;
      sharp = true;
      if (drawable) void loadOriginal(loading);
    },
    destroy() {
      ended = true;
      cancelAnimationFrame(request);
      canvas.removeEventListener('webglcontextlost', lose);
      picture.removeEventListener('load', onPicture);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('resize', wake);
      window.removeEventListener('pointermove', onPointer);
    },
  };
  finishProgram();
  return scenery;
}
