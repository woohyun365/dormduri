import type { ReactNode } from 'react';
import { Bar, Skeleton, WordsBar } from '@/screens/ui/feedback';
import { BlankRow, ItemList, ItemRow } from '@/screens/ui/list';
import { serviceRoute } from '@/screens/ui/nav';
import { isRead, type SettingsRow } from '../model/settingsRows';

export function SettingsSectionHeading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="px-1 text-body-sm font-medium text-fg-muted">
      {children}
    </h2>
  );
}

// The rows of one section in their box. While a value in it is read for the first time (`first`) the box is blank as a
// whole, names and arrows included; when it is read again after a failure the names stay and only the values have bars.
export function SettingsRows({
  rows,
  first = false,
}: {
  rows: readonly SettingsRow[];
  first?: boolean;
}) {
  if (!first || rows.every(isRead))
    return (
      <ItemList>
        {rows.map((row) => (
          <SettingsItem key={row.key} row={row} />
        ))}
      </ItemList>
    );
  return (
    <Skeleton>
      <ItemList>
        {rows.map(({ key, label, value, note, usualNote }) => (
          <BlankRow
            key={key}
            title={<WordsBar of={label} />}
            description={lines({
              value: value && null,
              note: note && null,
              usualNote: note ?? usualNote,
            })}
          />
        ))}
      </ItemList>
    </Skeleton>
  );
}

// One row: its name, its value under it and a line about it, each with a bar while it is read. Leaving the service is in
// danger words, as in the account menu.
export function SettingsItem({ row }: { row: SettingsRow }) {
  const parts = {
    title: row.tone === 'danger' ? <span className="text-fg-danger">{row.label}</span> : row.label,
    description: lines(row),
  };
  return row.href === undefined ? (
    <ItemRow {...parts} />
  ) : (
    <ItemRow href={serviceRoute(row.href)} {...parts} />
  );
}

/** The lines under a name: a missing one is left out, and null keeps its place. */
function lines({ value, note, usualNote }: Pick<SettingsRow, 'value' | 'note' | 'usualNote'>) {
  if (value === undefined && note === undefined) return undefined;
  return (
    <>
      {value !== undefined ? (
        <span className="block break-all text-fg-neutral">{value ?? <Bar className="w-40" />}</span>
      ) : null}
      {note !== undefined ? (
        <span className="block">{note ?? <WordsBar of={usualNote ?? ''} />}</span>
      ) : null}
    </>
  );
}
