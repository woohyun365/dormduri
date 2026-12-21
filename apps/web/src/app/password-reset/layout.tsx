import type { ReactNode } from 'react';
import '@/styles/authFont';

// The password reset page draws in the auth and account screens' font (styles/authFont.ts); only the
// layouts of the routes that draw in it load it.
export default function PasswordResetRouteLayout({ children }: { children: ReactNode }) {
  return children;
}
