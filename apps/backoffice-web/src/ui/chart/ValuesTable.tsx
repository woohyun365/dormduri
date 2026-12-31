import { TableRegion, TD, TH } from '../table';

export type ValueRow = {
  readonly key: string;
  readonly name: string;
  readonly values: readonly string[];
};

/** The values of the chart above it as a table, closed until the operator opens it. */
export function ValuesTable({
  label,
  head,
  rows,
}: {
  readonly label: string;
  /** The name of the first column, then one name per value. */
  readonly head: readonly string[];
  readonly rows: readonly ValueRow[];
}) {
  return (
    <details>
      <summary className="w-fit cursor-pointer rounded-control text-label font-semibold text-fg-brand focus-ring">
        표로 보기<span className="sr-only"> ({label})</span>
      </summary>
      <div className="mt-3">
        <TableRegion label={label}>
          <table className="w-full border-t border-stroke-subtle">
            <thead>
              <tr>
                {head.map((name, index) => (
                  <th key={name} scope="col" className={index ? `${TH} text-right` : TH}>
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-stroke-row">
              {rows.map((row) => (
                <tr key={row.key}>
                  <th
                    scope="row"
                    className={`${TD} text-left font-normal whitespace-nowrap tabular-nums`}
                  >
                    {row.name}
                  </th>
                  {row.values.map((value, index) => (
                    <td
                      key={head[index + 1]}
                      className={`${TD} text-right whitespace-nowrap tabular-nums`}
                    >
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableRegion>
      </div>
    </details>
  );
}
