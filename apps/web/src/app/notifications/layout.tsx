import type { ReactNode } from 'react';
import '@/styles/authFont';

// The notification inbox uses the auth and account screens' font (styles/authFont.ts); only the layouts of the routes
// that draw in it load it.
export default function NotificationsLayout({ children }: { children: ReactNode }) {
  return children;
}
