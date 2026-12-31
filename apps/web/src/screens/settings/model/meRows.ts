import { activityCopy } from '../../ui/model/activityCopy';
import { servicePaths } from '../../ui/model/servicePaths';
import { meCopy } from './settingsCopy';

export type MeRow = {
  readonly key: 'blocks' | 'request';
  readonly label: string;
  readonly href: string;
  readonly note?: string;
};

/**
 * The pages the member's hub opens under the profile: those with no other way in (Owner 2026-12-28). The notifications
 * open from the bell, the notices from the arrival screen, and the reports and measures from the help center.
 */
export const meRows: readonly MeRow[] = [
  { key: 'blocks', label: activityCopy.blocks, href: servicePaths.blocks },
  {
    key: 'request',
    label: meCopy.request,
    href: `${servicePaths.newInquiry}?${new URLSearchParams({ category: 'PRIVACY_REQUEST' }).toString()}`,
    note: meCopy.requestNote,
  },
];
