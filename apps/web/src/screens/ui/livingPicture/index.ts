// A picture that lives: lamps, steam, leaves and blinking eyes over the image the page has already shown. The drawing
// itself (livingScene) is not here, so that a page does not load it with its own code: ask loadLivingScene for it.
export { PauseButton } from './PauseButton';
export { nowhere, pointInBox, type SceneLayout } from './sceneLayout';
export { clamp, restingLook, type SceneLook } from './sceneLook';
export { loadLivingScene, savesData, whenQuiet } from './start';
export { prefersReducedMotion, usePrefersReducedMotion } from './useReducedMotion';
