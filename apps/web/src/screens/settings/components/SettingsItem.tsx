import type { ReactNode } from 'react';
import { Bar, Skeleton, WordsBar } from '@/screens/ui/feedback';
import {
  BlankPlainRow,
  LockedRow,
  PlainList,
  PlainRow,
  type PlainRowValueTone,
} from '@/screens/ui/list';
import { serviceRoute } from '@/screens/ui/nav';
import { isRead, type SettingsRow } from '../model/settingsRows';

// The rows of one section: the name, and the value at the row's end. A row whose value cannot change now is locked and
// says why when it is pressed. While a value in it is read for the first time (`first`) the section is blank as a whole,
// names and arrows included; when it is read again after a failure the names stay and only the values have bars. Leaving
// the service is in danger words, as in the settings' menu.
export function SettingsRows({
  rows,
  first = false,
  readWith = [],
  valueTone,
}: {
  rows: readonly SettingsRow[];
  first?: boolean;
  /** The rows of the same section in another list: the section is blank until theirs are read too. */
  readWith?: readonly SettingsRow[];
  /** `quiet` where the page is for the ways its rows open, not for their values. */
  valueTone?: PlainRowValueTone;
}) {
  if (!first || [...rows, ...readWith].every(isRead))
    return (
      <PlainList>
        {rows.map(({ key, label, href, tone, lock, value }) => {
          const parts = { label, value: valueOf(value), valueTone };
          if (lock) return <LockedRow key={key} lock={lock} {...parts} />;
          if (href === undefined) return <PlainRow key={key} tone={tone} {...parts} />;
          return <PlainRow key={key} tone={tone} href={serviceRoute(href)} {...parts} />;
        })}
      </PlainList>
    );
  return (
    <Skeleton>
      <PlainList>
        {rows.map(({ key, label, href, lock, value }) => (
          <BlankPlainRow
            key={key}
            valueTone={valueTone}
            label={<WordsBar of={label} />}
            value={value === undefined ? undefined : <Bar className="w-24" />}
            opens={href !== undefined || lock !== undefined}
          />
        ))}
      </PlainList>
    </Skeleton>
  );
}

/** The value of a row: a missing one is left out, and one still read (null) is a bar in its place. */
function valueOf(value: SettingsRow['value']): ReactNode {
  return value === null ? <Bar className="w-24" /> : value;
}
