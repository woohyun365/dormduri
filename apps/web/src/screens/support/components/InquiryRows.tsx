import { StatusWord } from '@/screens/ui/feedback';
import { PlainList, SideRow } from '@/screens/ui/list';
import { inquiryPath } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { supportCategoryLabels, supportCopy, supportStatusLabels } from '../model/supportCopy';
import { inquiryTone, type InquiryRow } from '../model/supportRows';

// The member's inquiries as rows that open them, beside the open one from lg with its row marked. There the state opens the
// line under the subject. A long subject shows its first two lines; the inquiry itself shows all of it.
export function InquiryRows({
  rows,
  label,
  openId,
}: {
  rows: readonly InquiryRow[];
  label: string;
  /** The inquiry open beside the list. */
  openId?: string;
}) {
  return (
    <PlainList label={label}>
      {rows.map((row) => (
        <SideRow
          key={row.id}
          href={serviceRoute(inquiryPath(row.id))}
          current={row.id === openId}
          label={<Subject row={row} />}
          note={<About row={row} />}
          value={<State row={row} />}
          valueFirst
        />
      ))}
    </PlainList>
  );
}

// Whose time it is, the last message's, is for a screen reader.
function About({ row }: { row: InquiryRow }) {
  return (
    <>
      {supportCategoryLabels[row.category]} ·{' '}
      <span className="sr-only">{supportCopy.lastMessage} </span>
      {row.lastAt}
    </>
  );
}

function Subject({ row }: { row: InquiryRow }) {
  return <span className="line-clamp-2 break-words">{row.subject}</span>;
}

function State({ row }: { row: InquiryRow }) {
  return <StatusWord tone={inquiryTone(row.status)}>{supportStatusLabels[row.status]}</StatusWord>;
}
