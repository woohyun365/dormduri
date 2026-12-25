import type { LucideIcon } from 'lucide-react';
import { Bar, Skeleton } from '../feedback/Skeleton';
import { ItemList, ItemRow } from './ItemList';

// The rows of a list still being read, drawn from the list's own row so they stand as high as what comes. Name the
// lines the real row has. `heading` keeps the place of the title over the rows when that is read too.
export function ListSkeleton({
  rows = 4,
  icon,
  description = false,
  meta = false,
  trailing = false,
  heading = false,
}: {
  rows?: number;
  icon?: LucideIcon;
  description?: boolean;
  meta?: boolean;
  trailing?: boolean;
  heading?: boolean;
}) {
  return (
    <Skeleton className="flex flex-col gap-3">
      {heading ? (
        <div className="text-title-3">
          <Bar className="w-20" />
        </div>
      ) : null}
      <ItemList>
        {Array.from({ length: rows }, (_, at) => (
          <ItemRow
            key={at}
            icon={icon}
            title={<Bar className={at % 2 ? 'w-36' : 'w-52'} />}
            description={description ? <Bar className={at % 2 ? 'w-56' : 'w-40'} /> : undefined}
            meta={meta ? <Bar className="w-24" /> : undefined}
            trailing={trailing ? <Bar className="w-14" /> : undefined}
          />
        ))}
      </ItemList>
    </Skeleton>
  );
}
