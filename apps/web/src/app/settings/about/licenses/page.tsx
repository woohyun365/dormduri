import type { Metadata } from 'next';
import { LicensesScreen, settingsPaths } from '@/screens/settings';
import { readOpenSourceLicenses } from '@/settings/server/openSourceLicenses';
import SignedInGate from '@/settings/SignedInGate';

export const metadata: Metadata = { title: '오픈소스 라이선스' };

// Drawn once at build time: the list is the one the build wrote.
export const dynamic = 'force-static';

export default async function LicensesPage() {
  const entries = await readOpenSourceLicenses();
  return (
    <SignedInGate path={settingsPaths.licenses}>
      <LicensesScreen entries={entries} />
    </SignedInGate>
  );
}
