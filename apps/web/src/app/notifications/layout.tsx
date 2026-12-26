import type { ReactNode } from 'react';
import '@/styles/authFont';
import { RestrictedMark } from '@/auth/RestrictedMark';
import { ServiceNotices } from '@/notices/ServiceNotices';

// The notification inbox uses the auth and account screens' font (styles/authFont.ts); only the layouts of the routes
// that draw in it load it.
export default function NotificationsLayout({ children }: { children: ReactNode }) {
  return (
    <RestrictedMark>
      <ServiceNotices member>{children}</ServiceNotices>
    </RestrictedMark>
  );
}
