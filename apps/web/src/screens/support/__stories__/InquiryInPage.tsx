import type { ComponentProps } from 'react';
import type { AuthPalette } from '@/screens/ui/form';
import type { LoadState } from '@/screens/ui/model/loadState';
import type { RestrictedBar } from '@/screens/ui/nav';
import { InquiriesScreen } from '../components/InquiriesScreen';
import { InquiryDetailScreen } from '../components/InquiryDetailScreen';
import type { InquiryDetail, InquiryPage } from '../model/supportRows';

export type InquiryInPageProps = Omit<ComponentProps<typeof InquiryDetailScreen>, 'restricted'> & {
  /** The member's inquiries beside it, read until told otherwise. */
  list?: LoadState<InquiryPage>;
  unreadCount?: number;
  /** The bar of a suspended or banned member, whose page has no list beside the inquiry. */
  restricted?: RestrictedBar;
  palette?: AuthPalette;
};

/** An inquiry where its address shows it: in the page of the member's inquiries, as the route's layout puts it. */
export function InquiryInPage({
  list = { status: 'loading' },
  unreadCount = 0,
  restricted,
  palette,
  ...detail
}: InquiryInPageProps) {
  const { inquiry } = detail;
  const open = inquiry.status === 'ready' ? inquiry.value : null;
  return (
    <InquiriesScreen
      inquiries={
        open && list.status === 'ready' ? { ...list, value: withOpen(list.value, open) } : list
      }
      openId={open?.id ?? 'unread'}
      unreadCount={unreadCount}
      restricted={restricted}
      palette={palette}
    >
      <InquiryDetailScreen {...detail} restricted={restricted !== undefined} />
    </InquiriesScreen>
  );
}

/** The list says of the open inquiry what the inquiry itself does, as the service would. */
const withOpen = ({ rows, hasMore }: InquiryPage, { id, status }: InquiryDetail): InquiryPage => ({
  rows: rows.map((row) => (row.id === id ? { ...row, status } : row)),
  hasMore,
});
