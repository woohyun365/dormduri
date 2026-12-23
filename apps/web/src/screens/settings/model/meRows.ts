import { activityCopy } from '../../ui/model/activityCopy';
import { servicePaths } from '../../ui/model/servicePaths';
import { meCopy } from './settingsCopy';

/** The pages the member's hub can open under the profile (Owner 2026-12-16). */
export type MeRowKey = 'notifications' | 'notices' | 'support' | 'request' | 'records' | 'blocks';

export type MeRow = {
  readonly key: MeRowKey;
  readonly label: string;
  readonly href: string;
  readonly note?: string;
};

export type MeSection = {
  readonly key: 'activity' | 'safety';
  readonly heading: string;
  readonly rows: readonly MeRow[];
};

/**
 * The rows the hub shows today. A page's row joins in the change that adds the page, so no row opens a page that is not
 * there; the order is the sections' below.
 */
export const openMeRows: readonly MeRowKey[] = [
  'notifications',
  'notices',
  'support',
  'request',
  'records',
  'blocks',
];

const sections: readonly MeSection[] = [
  {
    key: 'activity',
    heading: meCopy.sections.activity,
    rows: [
      {
        key: 'notifications',
        label: activityCopy.notifications,
        href: servicePaths.notifications,
      },
      { key: 'notices', label: activityCopy.notices, href: servicePaths.notices },
      { key: 'support', label: activityCopy.support, href: servicePaths.support },
      {
        key: 'request',
        label: meCopy.request,
        href: `${servicePaths.newInquiry}?${new URLSearchParams({ category: 'PRIVACY_REQUEST' }).toString()}`,
        note: meCopy.requestNote,
      },
    ],
  },
  {
    key: 'safety',
    heading: meCopy.sections.safety,
    rows: [
      { key: 'records', label: activityCopy.records, href: servicePaths.records },
      { key: 'blocks', label: activityCopy.blocks, href: servicePaths.blocks },
    ],
  },
];

/** The hub's sections with the open rows only; a section without one is not drawn. */
export function meSections(open: readonly MeRowKey[]): readonly MeSection[] {
  return sections
    .map((section) => ({ ...section, rows: section.rows.filter((row) => open.includes(row.key)) }))
    .filter((section) => section.rows.length > 0);
}
