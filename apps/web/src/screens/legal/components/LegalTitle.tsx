import type { ReactNode } from 'react';
import { BackButton } from '@/screens/ui/controls';
import { legalDocumentPaths } from '@/screens/ui/model/legalAddress';
import { legalScreenCopy } from '../model/legalScreenCopy';

// The way back treats both documents as one place: after switching between them, opening another version or
// reopening one, it goes to the page before the Legal pages, or home.
const legalPlacePaths: readonly string[] = Object.values(legalDocumentPaths);

// The one h1 of a Legal page with the way back before it, close enough on a phone that '돔두리 개인정보 처리방침' stays on
// one line at 390px: many pages lead here, so no page is above it (Owner
// 2026-12-26).
export function LegalTitle({
  size,
  children,
}: {
  size: 'document' | 'message';
  children: ReactNode;
}) {
  const document = size === 'document';
  return (
    <div className="relative flex items-start">
      <BackButton
        label={legalScreenCopy.backLabel}
        samePlacePaths={legalPlacePaths}
        className={document ? '-mt-0.5 sm:mt-0.5 xl:mt-1' : '-mt-1 xl:-mt-0.5'}
      />
      <h1
        className={`min-w-0 text-balance break-keep ${document ? '-ml-1 text-display-3 sm:ml-0 sm:text-display-2' : 'text-title-1 font-bold'}`}
      >
        {children}
      </h1>
    </div>
  );
}
