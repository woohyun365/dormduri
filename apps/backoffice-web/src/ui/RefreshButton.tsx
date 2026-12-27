import type { ButtonHTMLAttributes } from 'react';
import { Button } from './Button';
import { Icon } from './icons';

/** Reads what the screen shows again, at the end of the page's head. Its icon turns until the answer is here. */
export function RefreshButton({
  reading,
  disabled = false,
  ...props
}: Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'id' | 'disabled' | 'onClick'> & {
  readonly reading: boolean;
}) {
  return (
    <Button
      tone="secondary"
      size="sm"
      aria-busy={reading}
      disabled={reading || disabled}
      {...props}
    >
      <Icon name="refresh" className={reading ? 'size-4 motion-safe:animate-spin' : 'size-4'} />
      새로고침
    </Button>
  );
}
