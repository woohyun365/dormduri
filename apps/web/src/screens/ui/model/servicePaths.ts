// The pages of the service's activity area (notifications, notices, the help center and the safety pages). The notices,
// the help center home and the FAQ open without a login (Owner OUX-Q13); the inquiry pages, the notifications and the
// safety pages need one.
export const servicePaths = {
  notifications: '/notifications',
  notices: '/notices',
  support: '/support',
  faq: '/support/faq',
  inquiries: '/support/inquiries',
  newInquiry: '/support/inquiries/new',
  records: '/account/records',
  blocks: '/account/blocks',
  // A suspended or banned member's own two pages: the restriction, and asking the operators to delete the account.
  restricted: '/restricted',
  withdrawalRequest: '/restricted/withdrawal',
  // The member's own hub (profile, activity, safety) and the settings hub, behind the bar's person icon and gear.
  me: '/me',
  settings: '/settings',
  about: '/settings/about',
} as const;

export type ServicePage = keyof typeof servicePaths;

export function inquiryPath(id: string) {
  return `${servicePaths.inquiries}/${encodeURIComponent(id)}`;
}

export function noticePath(id: string) {
  return `${servicePaths.notices}/${encodeURIComponent(id)}`;
}

/** The help center with the questions of one topic, or with none the help center itself, which shows them all. */
export function faqCategoryPath(category: string | null) {
  return category === null
    ? servicePaths.support
    : `${servicePaths.faq}?${new URLSearchParams({ category }).toString()}`;
}

// One question of the FAQ (Owner OUX-Q28): the help center opens at its topic with that question open, so a notice or an
// answer can send a member to it.
export function faqQuestionPath(articleId: string) {
  return `${servicePaths.faq}/${encodeURIComponent(articleId)}`;
}

// One report the member made and one measure on them, each a page of its own (Owner OUX-Q25, OUX-Q27): their
// notifications open them.
export function reportPath(id: string) {
  return `${servicePaths.records}/reports/${encodeURIComponent(id)}`;
}

export function measurePath(id: string) {
  return `${servicePaths.records}/measures/${encodeURIComponent(id)}`;
}

/** The appeal kinds of a measure: a sanction's, and that of content hidden while it is reviewed. */
export type MeasureAppealKind = 'SANCTION' | 'TEMPORARY_RESTRICTION';

// An appeal starts from a measure's page as an inquiry of the appeal kind about that measure. The address names the
// measure's own kind too, as the measure's page finds the appeal by it.
export function appealPath(enforcementId: string, kind: MeasureAppealKind) {
  const query = new URLSearchParams({ category: 'APPEAL', appeal: kind, related: enforcementId });
  return `${servicePaths.newInquiry}?${query.toString()}`;
}

// An appeal against a report's result (docs/policies/incident-enforcement.md: APPEAL with REPORT_RESULT) starts from
// the report's page.
export function reportAppealPath(reportId: string) {
  const query = new URLSearchParams({
    category: 'APPEAL',
    appeal: 'REPORT_RESULT',
    related: reportId,
  });
  return `${servicePaths.newInquiry}?${query.toString()}`;
}

export function loginThenPath(next: string) {
  return `/login?${new URLSearchParams({ next }).toString()}`;
}
