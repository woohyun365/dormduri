import {
  startLivingScene as startScene,
  type LivingSceneOptions as SceneOptions,
} from '@/screens/ui/livingPicture/livingScene';
import { sceneLayouts, type SceneName } from './sceneLayouts';

// The landing's two living pictures. Drawing them is shared (ui/livingPicture); here is which picture it is. Loaded on
// its own after the page (landingFilm), never with it.

export type { LivingScene } from '@/screens/ui/livingPicture/livingScene';

export interface LivingSceneOptions extends Omit<SceneOptions, 'layouts' | 'flicker'> {
  scene: SceneName;
}

export const startLivingScene = ({ scene, ...options }: LivingSceneOptions) =>
  startScene({ ...options, layouts: sceneLayouts[scene], flicker: scene === 'night' });
