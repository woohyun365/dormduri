import type { ReactNode } from 'react';
import { ServiceNotices } from '@/notices/ServiceNotices';

// The block list is a service page, so the service notices stand over it; the account layout around it loads the font.
export default function BlocksLayout({ children }: { children: ReactNode }) {
  return <ServiceNotices member>{children}</ServiceNotices>;
}
