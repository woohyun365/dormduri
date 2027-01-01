import type { ReactNode } from 'react';
import type { AuthPalette } from '@/screens/ui/form';
import type { LoadState } from '@/screens/ui/model/loadState';
import type { RestrictedBar } from '@/screens/ui/nav';
import { RecordsScreen } from '../components/RecordsScreen';
import type { SafetyRecords } from '../model/safetyRows';
import { records } from './fixtures';

export type RecordPageProps = {
  /** The member's records beside it. */
  list?: LoadState<SafetyRecords>;
  unreadCount?: number;
  /** The bar of a suspended or banned member, whose page has no list beside the measure. */
  restricted?: RestrictedBar;
  palette?: AuthPalette;
};

/** A report or measure where its address shows it: in the page of the member's records, as the route's layout puts it. */
export function RecordInPage({
  path,
  list = { status: 'ready', value: records },
  unreadCount = 0,
  restricted,
  palette,
  children,
}: RecordPageProps & { path: string; children: ReactNode }) {
  return (
    <RecordsScreen
      records={list}
      openPath={path}
      unreadCount={unreadCount}
      restricted={restricted}
      palette={palette}
    >
      {children}
    </RecordsScreen>
  );
}
