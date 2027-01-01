import type { ReactNode } from 'react';
import { ServiceNotices } from '@/notices/ServiceNotices';
import RecordsLayout from '@/safety/RecordsLayout';

// The record of reports and measures is a service page, so the service notices stand over it; the account layout around it loads the font.
export default function RecordsAreaLayout({ children }: { children: ReactNode }) {
  return (
    <ServiceNotices member>
      <RecordsLayout>{children}</RecordsLayout>
    </ServiceNotices>
  );
}
