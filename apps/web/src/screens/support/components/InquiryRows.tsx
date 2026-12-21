import { StatusBadge } from '@/screens/ui/feedback';
import { ItemList, ItemRow } from '@/screens/ui/list';
import { inquiryPath } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { supportCategoryLabels, supportCopy, supportStatusLabels } from '../model/supportCopy';
import { inquiryTone, type InquiryRow } from '../model/supportRows';

// The member's inquiries as rows that open them: on the home, the list page and beside an open inquiry.
export function InquiryRows({
  rows,
  label,
  currentId,
}: {
  rows: readonly InquiryRow[];
  label: string;
  /** The inquiry open beside the list (from 2xl). */
  currentId?: string;
}) {
  return (
    <ItemList label={label}>
      {rows.map((row) => (
        <ItemRow
          key={row.id}
          href={serviceRoute(inquiryPath(row.id))}
          current={row.id === currentId}
          title={row.subject}
          meta={`${supportCategoryLabels[row.category]} · ${supportCopy.lastMessage(row.lastAt)}`}
          trailing={
            <StatusBadge tone={inquiryTone(row.status)}>
              {supportStatusLabels[row.status]}
            </StatusBadge>
          }
        />
      ))}
    </ItemList>
  );
}
