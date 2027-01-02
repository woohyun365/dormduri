'use client';

import { useSearchParams, useSelectedLayoutSegments } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { toRecordFilter } from '@/screens/safety';
import { measurePath, reportPath } from '@/screens/ui/model/servicePaths';
import RecordsPageClient from './RecordsPageClient';

const paths: Partial<Record<string, (id: string) => string>> = {
  reports: reportPath,
  measures: measurePath,
};

type Opened = { openPath?: string; children: ReactNode };

// What stays while the member goes between the list of their records and the records in it (/account/records): the list, with
// the tab and the year of the address. The page made at the build knows no query, so its first HTML is the page before the
// tabs, which a browser draws until it has read the address.
export default function RecordsLayout({ children }: { children: ReactNode }) {
  const [kind = '', id] = useSelectedLayoutSegments();
  const openPath = id === undefined ? undefined : paths[kind]?.(id);
  const page = { openPath, children };
  return (
    <Suspense fallback={<RecordsPageClient {...page} />}>
      <PickedRecords {...page} />
    </Suspense>
  );
}

function PickedRecords(page: Opened) {
  return <RecordsPageClient {...page} filter={toRecordFilter(useSearchParams())} />;
}
