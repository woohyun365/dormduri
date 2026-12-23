import type { ReactNode } from 'react';
import { ServiceNotices } from '@/notices/ServiceNotices';

// The record of reports and measures is a service page, so the service notices stand over it; the account layout around it loads the font.
export default function RecordsLayout({ children }: { children: ReactNode }) {
  return <ServiceNotices member>{children}</ServiceNotices>;
}
