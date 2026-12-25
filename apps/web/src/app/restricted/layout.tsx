import type { ReactNode } from 'react';
import '@/styles/authFont';
import { ServiceNotices } from '@/notices/ServiceNotices';

// The restricted member's pages are service pages, so the service notices stand over them.
export default function RestrictedLayout({ children }: { children: ReactNode }) {
  return <ServiceNotices member>{children}</ServiceNotices>;
}
