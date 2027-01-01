import type { Metadata } from 'next';
import { RecordUnchosen } from '@/screens/safety';

export const metadata: Metadata = { title: '신고·제재 기록' };

/** The list itself is the layout's, which stays while a record of it is opened. */
export default function RecordsPage() {
  return <RecordUnchosen />;
}
