import type { ReactNode } from 'react';
import '@/styles/authFont';

// The reconsent page uses the auth screens' font (styles/authFont.ts), as the other auth route layouts.
export default function ReconsentLayout({ children }: { children: ReactNode }) {
  return children;
}
