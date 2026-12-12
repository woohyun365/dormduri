'use client';

import { useEffect } from 'react';
import { recordClientRuntimeError } from '@/observability/operational/client-runtime';
import { ErrorScreen, reloadPage } from '@/screens/error';

// A screen that could not load offers a full reload rather than Next's reset (Owner 2026-12-12 "'새로고침' 하나"):
// reset draws the segment again on the client, which does not mend an error from the server or a page still on
// code that a later release replaced. Next still passes reset; it goes unused.
export default function RouteError({
  error,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    recordClientRuntimeError({
      error,
      source: 'route_boundary',
      handled: true,
      digestPresent: Boolean(error.digest),
    });
  }, [error]);

  const handleReload = () => {
    recordClientRuntimeError({
      error,
      source: 'route_boundary',
      handled: true,
      digestPresent: Boolean(error.digest),
      recoveryAction: 'reload',
      recoveryOutcome: 'unknown',
    });
    reloadPage();
  };

  return <ErrorScreen onReload={handleReload} scope="route" />;
}
