import type { ReactNode } from 'react';
import '@/styles/authFont';

// The account pages use the auth and account screens' font (styles/authFont.ts); only the auth and account route
// layouts load it, so the landing, legal and not-found pages never fetch it.
export default function AccountLayout({ children }: { children: ReactNode }) {
  return children;
}
