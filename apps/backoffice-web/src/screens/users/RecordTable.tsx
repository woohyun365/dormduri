import type { ReactNode } from 'react';
import { TableRegion, TD, TH } from '@/ui/table';

export type RecordRow = { readonly key: string; readonly cells: readonly ReactNode[] };

/** A read-only table of one kind of record, or one sentence when there is none. */
export function RecordTable({
  label,
  columns,
  rows,
  empty,
  truncated = false,
  minWidth = 'min-w-140',
}: {
  readonly label: string;
  readonly columns: readonly string[];
  readonly rows: readonly RecordRow[];
  readonly empty: string;
  /** Older rows of the period are left out. */
  readonly truncated?: boolean;
  readonly minWidth?: string;
}) {
  if (!rows.length) return <p className="px-card pb-card text-body text-fg-description">{empty}</p>;
  return (
    <>
      <TableRegion label={label}>
        <table className={`w-full ${minWidth} border-t border-stroke-subtle lg:max-xl:min-w-0`}>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} scope="col" className={TH}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-stroke-row">
            {rows.map((row) => (
              <tr key={row.key}>
                {row.cells.map((cell, index) => (
                  <td key={columns[index]} className={`${TD} tabular-nums`}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableRegion>
      {truncated ? (
        <p className="border-t border-stroke-subtle px-card py-3 text-caption text-fg-muted">
          최근 {rows.length}건만 보입니다. 더 오래된 기록이 있습니다.
        </p>
      ) : null}
    </>
  );
}
