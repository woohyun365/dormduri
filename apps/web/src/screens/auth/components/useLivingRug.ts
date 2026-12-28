import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  loadLivingScene,
  savesData,
  usePrefersReducedMotion,
  whenQuiet,
} from '@/screens/ui/livingPicture';
import type { LivingScene } from '@/screens/ui/livingPicture/livingScene';
import { coveredHeight, passwordInHand, rugLayout, rugLook } from './livingRug';

/** The part of the way the picture goes in each 60th of a second: an eye closes in about a third of one. */
const pace = 0.14;

/**
 * Draws the split frame's picture alive over its image. The image is there first and stays: nothing starts, and the
 * drawing's code is not fetched, under reduced motion, on a device that saves data, and on a screen that has no picture
 * (a phone's sign-up questions). Without WebGL the image is what the visitor sees.
 */
export function useLivingRug(finished: boolean) {
  const pictureRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<LivingScene | null>(null);
  const [living, setLiving] = useState(false);
  const [paused, setPaused] = useState(false);
  const still = usePrefersReducedMotion();

  const look = useEffectEvent(() => rugLook(passwordInHand(document.activeElement), finished));
  const isPaused = useEffectEvent(() => paused);

  useEffect(() => {
    const picture = pictureRef.current;
    const canvas = canvasRef.current;
    if (!picture || !canvas || still || savesData() || !('IntersectionObserver' in window)) return;
    let seen = false;
    let asked = false;
    let ended = false;
    let request = 0;
    let cancelStart = () => {};

    // Where the picture is not drawn its place holds one empty pixel.
    const hasPicture = () => picture.complete && picture.naturalWidth > 1;

    async function start(from: HTMLImageElement, onto: HTMLCanvasElement) {
      const { startLivingScene } = await loadLivingScene();
      if (ended) return;
      sceneRef.current = startLivingScene({
        canvas: onto,
        picture: from,
        layouts: { wide: rugLayout, tall: rugLayout },
        flicker: true,
        still: false,
        paused: isPaused(),
        look: look(),
        box: coveredHeight(from),
        onReady: () => setLiving(true),
        onLost: () => {
          sceneRef.current = null;
          setLiving(false);
        },
      });
      follow();
    }

    function follow() {
      const drawable = seen && hasPicture();
      if (drawable && !asked) {
        asked = true;
        // A failed download leaves the image as it stands.
        cancelStart = whenQuiet(() => void start(picture!, canvas!).catch(() => {}));
      }
      if (drawable) sceneRef.current?.setBox(coveredHeight(picture!));
      sceneRef.current?.setVisible(drawable);
    }

    // After the page has taken the event in: a press on the field's button turns its letters over.
    const onFocus = () => {
      cancelAnimationFrame(request);
      request = requestAnimationFrame(() => sceneRef.current?.setLook(look(), pace));
    };
    const sight = new IntersectionObserver((entries) => {
      seen = entries.at(-1)!.isIntersecting;
      follow();
    });
    const size = new ResizeObserver(follow);
    sight.observe(canvas);
    size.observe(canvas);
    picture.addEventListener('load', follow);
    for (const name of ['focusin', 'focusout', 'click'] as const) {
      document.addEventListener(name, onFocus);
    }
    return () => {
      ended = true;
      cancelStart();
      cancelAnimationFrame(request);
      sight.disconnect();
      size.disconnect();
      picture.removeEventListener('load', follow);
      for (const name of ['focusin', 'focusout', 'click'] as const) {
        document.removeEventListener(name, onFocus);
      }
      sceneRef.current?.destroy();
      sceneRef.current = null;
      setLiving(false);
    };
  }, [still]);

  useEffect(() => sceneRef.current?.setLook(look(), pace), [finished]);
  useEffect(() => sceneRef.current?.setPaused(paused), [paused]);

  return { pictureRef, canvasRef, living, paused, togglePaused: () => setPaused(!paused) };
}
