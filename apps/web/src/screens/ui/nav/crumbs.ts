import type { Crumb } from '../frame/PageTrail';
import { activityCopy } from '../model/activityCopy';
import { servicePaths } from '../model/servicePaths';

/** The hubs that the trails over the pages' titles start from, by the names the menus give them. */
export const crumbs = {
  me: { href: servicePaths.me, label: activityCopy.me },
  settings: { href: servicePaths.settings, label: activityCopy.settings },
  support: { href: servicePaths.support, label: activityCopy.support },
} as const satisfies Record<string, Crumb>;
