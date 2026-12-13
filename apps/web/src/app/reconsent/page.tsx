import type { Metadata } from 'next';
import { Suspense } from 'react';
import ReconsentPageClient from '@/auth/flows/reconsent/ReconsentPageClient';

export const metadata: Metadata = { title: '약관 재동의' };

// The controller reads the address's `next`, so the page renders inside a Suspense boundary; it draws nothing until
// the address is read, as the screen shows only after the documents owed are loaded.
export default function ReconsentPage() {
  return (
    <Suspense fallback={null}>
      <ReconsentPageClient />
    </Suspense>
  );
}
