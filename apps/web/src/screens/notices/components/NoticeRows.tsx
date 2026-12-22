import { StatusBadge } from '@/screens/ui/feedback';
import { ItemList, ItemRow } from '@/screens/ui/list';
import { noticePath } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { maintenanceTime, noticeSeverityLabels, noticesCopy } from '../model/noticeCopy';
import { noticeTone, type NoticeRow } from '../model/noticeRows';
import { noticeIcons } from './noticeLook';

// The notices' rows, each opening its notice. Beside a notice (compact, from 2xl) a row keeps its kind and day but not
// its summary, and the open notice's row is marked.
export function NoticeRows({
  rows,
  currentId,
  compact = false,
}: {
  rows: readonly NoticeRow[];
  currentId?: string;
  compact?: boolean;
}) {
  return (
    <ItemList label={noticesCopy.title}>
      {rows.map((row) => (
        <ItemRow
          key={row.id}
          href={serviceRoute(noticePath(row.id))}
          current={row.id === currentId}
          icon={compact ? undefined : noticeIcons[row.severity]}
          title={row.title}
          description={compact ? undefined : row.summary}
          meta={
            <>
              {row.maintenance && !compact ? (
                <span className="block">{maintenanceTime(row.maintenance)}</span>
              ) : null}
              {row.until ? `${row.publishedAt} · ${noticesCopy.until(row.until)}` : row.publishedAt}
            </>
          }
          trailing={
            row.severity === 'INFO' ? undefined : (
              <StatusBadge tone={noticeTone(row.severity)}>
                {noticeSeverityLabels[row.severity]}
              </StatusBadge>
            )
          }
        />
      ))}
    </ItemList>
  );
}
