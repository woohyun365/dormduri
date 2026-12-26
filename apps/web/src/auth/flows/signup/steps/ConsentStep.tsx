'use client';

import { useEffect, useState } from 'react';
import { afterSkeleton } from '@/hooks/skeletonRest';
import { SLOW_READ_MS } from '@/hooks/usePageRead';
import { getSignupLegalDocumentsBundle } from '@/legal/api/legal-documents-bundle.api';
import { SignupConsentStep, type SignupLegalDocuments } from '@/screens/auth/signup';
import type { SignupFlow } from '../hooks/useSignupFlow';

// Step 2: reads the documents in effect each time the step opens, so the member agrees to the versions shown now.
export function ConsentStep({ flow }: { flow: SignupFlow }) {
  const { readDocuments, dropConsent } = flow;
  const [documents, setDocuments] = useState<SignupLegalDocuments>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let closed = false;
    const slow = setTimeout(
      () =>
        setDocuments((current) => (current.status === 'loading' ? { status: 'slow' } : current)),
      SLOW_READ_MS,
    );
    void getSignupLegalDocumentsBundle().then((result) => {
      clearTimeout(slow);
      afterSkeleton(() => {
        if (closed) return;
        if (result.status === 'unavailable') {
          // The checks were given for versions that cannot be told any more, so none of them is kept.
          dropConsent();
          setDocuments({ status: 'unavailable' });
          return;
        }
        readDocuments(result.bundle);
        setDocuments({ status: 'ready', bundle: result.bundle });
      });
    });
    return () => {
      closed = true;
      clearTimeout(slow);
    };
  }, [attempt, dropConsent, readDocuments]);

  return (
    <SignupConsentStep
      documents={documents}
      checks={flow.consent.checks}
      stale={flow.state.requiresLegalReconfirmation}
      onChecksChange={flow.changeChecks}
      onRetry={() => {
        setDocuments({ status: 'loading' });
        setAttempt((current) => current + 1);
      }}
      onNext={flow.goNext}
      onBack={flow.goBack}
      arrived={flow.state.hasMoved}
    />
  );
}
