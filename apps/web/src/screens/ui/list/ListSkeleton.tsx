import { Bar, Skeleton } from '../feedback/Skeleton';
import { BlankRow, ItemList } from './ItemList';

// The rows of a list still being read, as high as what comes. Name the parts the real row has, and as many rows as
// come. Only for a list that is never empty: one that may be shows WaitingMark (fe.ds.loading-skeleton).
export function ListSkeleton({
  rows = 4,
  icon = false,
  description = false,
  meta = false,
  trailing = false,
}: {
  rows?: number;
  icon?: boolean;
  description?: boolean;
  meta?: boolean;
  trailing?: boolean;
}) {
  return (
    <Skeleton>
      <ItemList>
        {Array.from({ length: rows }, (_, at) => (
          <BlankRow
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
