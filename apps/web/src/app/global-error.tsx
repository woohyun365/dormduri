'use client';

import { useEffect } from 'react';
import { recordClientRuntimeError } from '@/observability/operational/client-runtime';
import { ErrorScreen, errorCopy } from '@/screens/error';
import { fontVariablesClassName } from '@/styles/fonts';
import { SITE_NAME } from './metadata';
// This file replaces the root layout when it shows and does not get the root layout's styles and fonts (Next.js
// error file convention, "Global Error"), so it brings the same global styles and font variables itself.
import './globals.css';
import '../styles/knu.css';

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    recordClientRuntimeError({
      error,
      source: 'global_boundary',
      severity: 'fatal',
      handled: true,
      digestPresent: Boolean(error.digest),
    });
  }, [error]);

  const handleReload = () => {
    recordClientRuntimeError({
      error,
      source: 'global_boundary',
      severity: 'fatal',
      handled: true,
      digestPresent: Boolean(error.digest),
      recoveryAction: 'reload',
      recoveryOutcome: 'unknown',
    });
    window.location.reload();
  };

  // metadata exports do not apply here, so the tab title is a React title element.
  return (
    <html lang="ko" className={fontVariablesClassName}>
      <body className="antialiased">
        <title>{`${SITE_NAME} | ${errorCopy.global.title}`}</title>
        <ErrorScreen onRecover={handleReload} scope="global" />
      </body>
    </html>
  );
}
