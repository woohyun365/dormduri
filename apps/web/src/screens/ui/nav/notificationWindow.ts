'use client';

import { createContext, type ComponentType } from 'react';

/** What stands in the window under the bell; it draws itself in a NotificationWindowFrame. */
export type NotificationWindowContent = ComponentType<{ onClose: () => void }>;

/**
 * Gets that content with the first press of the bell. Null where no provider stands: the bell is then a link to the
 * notifications at every width.
 */
export const NotificationWindowContext = createContext<
  (() => Promise<NotificationWindowContent>) | null
>(null);
