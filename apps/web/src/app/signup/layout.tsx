import type { ReactNode } from 'react';
import '@/styles/authFont';

// The signup page draws in the auth and account screens' font (styles/authFont.ts); only their route layouts load it.
export default function SignupRouteLayout({ children }: { children: ReactNode }) {
  return children;
}
