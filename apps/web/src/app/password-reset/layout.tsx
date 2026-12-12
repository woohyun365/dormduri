import type { ReactNode } from 'react';
import '@/styles/authFont';

// The password reset page draws in the auth and account screens' font (styles/authFont.ts); only their route layouts
// load it.
export default function PasswordResetRouteLayout({ children }: { children: ReactNode }) {
  return children;
}
