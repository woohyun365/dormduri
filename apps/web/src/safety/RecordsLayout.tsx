'use client';

import { useSelectedLayoutSegments } from 'next/navigation';
import type { ReactNode } from 'react';
import { measurePath, reportPath } from '@/screens/ui/model/servicePaths';
import RecordsPageClient from './RecordsPageClient';

const paths: Partial<Record<string, (id: string) => string>> = {
  reports: reportPath,
  measures: measurePath,
};

// What stays while the member goes between the list of their records and the records in it (/account/records): the list.
export default function RecordsLayout({ children }: { children: ReactNode }) {
  const [kind = '', id] = useSelectedLayoutSegments();
  const openPath = id === undefined ? undefined : paths[kind]?.(id);
  return <RecordsPageClient openPath={openPath}>{children}</RecordsPageClient>;
}
