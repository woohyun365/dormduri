// The words around a legal document's own text, the same on the public pages (/privacy, /terms) and in the window that
// opens over signup and reconsent. 합니다체, like the documents (fe.ds.copy-style). No import: the Legal e2e reads it.
export const legalDocumentCopy = {
  summaryLabel: '주요 내용',
  tocLabel: '목차',
  effectiveOn: (date: string) => `${date} 시행`,
  // Read before a callout's text.
  noticeLabel: { INFO: '안내', WARNING: '주의' },
  // Read after a link that opens a new tab.
  newTab: '새 탭에서 열기',
} as const;
