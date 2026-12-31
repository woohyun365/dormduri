import { redirect } from 'next/navigation';
import { settingsPaths } from '@/screens/settings';

// The licenses are on the service's information page (Owner 2026-12-28); their old address leads there.
export default function LicensesPage() {
  redirect(settingsPaths.about);
}
