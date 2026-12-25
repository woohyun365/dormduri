import type { ReactNode } from 'react';
import { Bar } from '@/screens/ui/feedback';
import { ItemRow } from '@/screens/ui/list';
import { serviceRoute } from '@/screens/ui/nav';
import type { SettingsRow } from '../model/settingsRows';

export function SettingsSectionHeading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="px-1 text-body-sm font-medium text-fg-muted">
      {children}
    </h2>
  );
}

// One row: its name, its value under it or the value's place while it is read, and a line about it. Leaving the service is in danger words, as in
// the account menu.
export function SettingsItem({ row }: { row: SettingsRow }) {
  const name = row.label ?? <Bar className="w-14" />;
  const title = row.tone === 'danger' ? <span className="text-fg-danger">{name}</span> : name;
  const lines =
    row.value !== undefined || row.note !== undefined ? (
      <>
        {row.value !== undefined ? (
          <span className="block break-all text-fg-neutral">
            {row.value ?? <Bar className="w-40" />}
          </span>
        ) : null}
        {row.note !== undefined ? (
          <span className="block">{row.note ?? <Bar className="w-52" />}</span>
        ) : null}
      </>
    ) : undefined;
  return row.href === undefined ? (
    <ItemRow title={title} description={lines} />
  ) : (
    <ItemRow href={serviceRoute(row.href)} title={title} description={lines} />
  );
}
