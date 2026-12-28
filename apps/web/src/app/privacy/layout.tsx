import type { ReactNode } from 'react';
import '@/styles/authFont';

// The legal documents draw in the auth and service screens' font (styles/authFont.ts), as the window that opens them
// over signup does (Owner 2026-12-28); only the layouts of the routes that draw in it load it.
export default function PrivacyRouteLayout({ children }: { children: ReactNode }) {
  return children;
}
