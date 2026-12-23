import type { ReactNode } from 'react';
import '@/styles/authFont';
import { ServiceNotices } from '@/notices/ServiceNotices';

// The settings pages use the auth and account screens' font (styles/authFont.ts); only the layouts of the routes that
// draw in it load it, so the landing, legal and not-found pages never fetch it.
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return <ServiceNotices member>{children}</ServiceNotices>;
}
