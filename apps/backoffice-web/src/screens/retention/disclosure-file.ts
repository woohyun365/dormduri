import type { RetentionDisclosureResponse } from '@repo/shared/backoffice';
import { formatKstDetail, formatKstSeconds, shortId } from '@/ui/format';

/** `retention-1a2b3c4d-20261223-004501.json`: the request and the time only, never whose data it is. */
export function disclosureFileName(disclosure: RetentionDisclosureResponse): string {
  const stamp = formatKstSeconds(disclosure.openedAt).replaceAll(/[-:]/gu, '').replace(' ', '-');
  return `retention-${shortId(disclosure.requestId)}-${stamp}.json`;
}

export function disclosureFileText(
  disclosure: RetentionDisclosureResponse,
  openedBy: string,
): string {
  const { requestId, openedAt, identities, vaultObjects, unavailable } = disclosure;
  return JSON.stringify(
    {
      requestId,
      openedAt: formatKstDetail(openedAt),
      openedBy,
      identities,
      vaultObjects,
      unavailable,
    },
    null,
    2,
  );
}

/** Saves the file from the browser's memory: nothing goes back to a server for it. */
export function downloadDisclosure(disclosure: RetentionDisclosureResponse, openedBy: string) {
  const url = URL.createObjectURL(
    new Blob([disclosureFileText(disclosure, openedBy)], { type: 'application/json' }),
  );
  // Not attached to the page, so the click does not reach the leave question of the open result.
  const link = document.createElement('a');
  link.href = url;
  link.download = disclosureFileName(disclosure);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
