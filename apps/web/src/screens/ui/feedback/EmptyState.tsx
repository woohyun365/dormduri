import type { ReactNode } from 'react';
import { NothingHere } from './NothingHere';
import type { PictureName } from './pictures';

// A page or a list with nothing in it: a picture, one line of what is empty, a line of what will appear here, and an action
// when there is a next step (`secondaryButton`). It has no box (Owner 2026-12-29).
export function EmptyState({
  picture = 'tray',
  title,
  description,
  role,
  action,
}: {
  picture?: Exclude<PictureName, 'unplugged'>;
  title: string;
  description?: ReactNode;
  /** `alert` when it takes the place of what the member just pressed. */
  role?: 'alert';
  action?: ReactNode;
}) {
  return (
    <NothingHere
      picture={picture}
      title={title}
      description={description}
      role={role}
      action={action}
    />
  );
}
