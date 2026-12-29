import type { ReactNode } from 'react';
import { Bar, Skeleton, WordsBar } from '@/screens/ui/feedback';
import { BlankPlainRow, PlainList, PlainRow, type PlainRowValueTone } from '@/screens/ui/list';
import { serviceRoute } from '@/screens/ui/nav';
import { isRead, type SettingsRow } from '../model/settingsRows';

// The rows of one section: the name with a line about it, and the value at the row's end. While a value in it is read for
// the first time (`first`) the section is blank as a whole, names and arrows included; when it is read again after a
// failure the names stay and only the values have bars. Leaving the service is in danger words, as in the settings' menu.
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
  const parts = rows.map((row) => ({ row, ...partsOf(row), valueTone }));
  if (!first || [...rows, ...readWith].every(isRead))
    return (
      <PlainList>
        {parts.map(({ row: { key, label, href, tone }, ...rest }) =>
          href === undefined ? (
            <PlainRow key={key} label={label} tone={tone} {...rest} />
          ) : (
            <PlainRow key={key} label={label} tone={tone} href={serviceRoute(href)} {...rest} />
          ),
        )}
      </PlainList>
    );
  return (
    <Skeleton>
      <PlainList>
        {parts.map(({ row, note, ...rest }) => (
          <BlankPlainRow
            key={row.key}
            {...rest}
            label={<WordsBar of={row.label} />}
            note={note ? <WordsBar of={row.note ?? row.usualNote ?? ''} /> : undefined}
            value={row.value === undefined ? undefined : <Bar className="w-24" />}
            opens={row.href !== undefined}
          />
        ))}
      </PlainList>
    </Skeleton>
  );
}

/** The line and the value of a row: a missing one is left out, and one still read (null) is a bar in its place. */
function partsOf({ value, note, usualNote }: SettingsRow): { value: ReactNode; note: ReactNode } {
  return {
    value: value === null ? <Bar className="w-24" /> : value,
    note: note === null ? <WordsBar of={usualNote ?? ''} /> : note,
  };
}
