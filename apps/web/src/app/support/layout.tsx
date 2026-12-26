import type { ReactNode } from 'react';
import '@/styles/authFont';
import { RestrictedMark } from '@/auth/RestrictedMark';
import { ServiceNotices } from '@/notices/ServiceNotices';
import { mayBeSignedIn } from '@/support/server/mayBeSignedIn';

// The help center uses the auth and account screens' font (styles/authFont.ts); only the layouts of the routes that draw
// in it load it, so the landing, legal and not-found pages never fetch it.
export default async function SupportLayout({ children }: { children: ReactNode }) {
  return (
    <RestrictedMark>
      <ServiceNotices member={await mayBeSignedIn()}>{children}</ServiceNotices>
    </RestrictedMark>
  );
}
