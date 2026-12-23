import { redirect } from 'next/navigation';
import { servicePaths } from '@/screens/ui/model/servicePaths';

// The address over one report's page has no list of its own; the record page holds them.
export default function ReportsPage() {
  redirect(servicePaths.records);
}
