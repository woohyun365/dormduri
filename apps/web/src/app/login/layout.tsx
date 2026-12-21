import type { ReactNode } from 'react';
import '@/styles/authFont';

// The login page uses the auth and account screens' font (styles/authFont.ts); only the layouts of the routes that
// draw in it load it, so the landing, legal and not-found pages never fetch it.
export default function LoginRouteLayout({ children }: { children: ReactNode }) {
  return children;
}
