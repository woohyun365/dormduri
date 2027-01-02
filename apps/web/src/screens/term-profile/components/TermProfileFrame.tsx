import type { ReactNode } from 'react';
import { authRootProps, type AuthPalette } from '@/screens/ui/form';
import { DocumentBackground } from '@/screens/ui/frame';

// The page root of the registration: no service bar and no tabs, as one thing is done here from its start to its end.
export function TermProfileFrame({
  palette = 'auto',
  children,
}: {
  palette?: AuthPalette;
  children: ReactNode;
}) {
  const { className, ...root } = authRootProps(palette, 'basement');
  return (
    <div {...root} className={`${className} flex min-h-svh flex-col overflow-x-clip`}>
      {children}
      <DocumentBackground />
    </div>
  );
}
