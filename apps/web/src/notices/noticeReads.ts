import type {
  GlobalNoticeDetailResponse,
  GlobalNoticeListResponse,
  NoticeSeverity,
} from '@repo/shared/notices';
import type { AccountResult } from '@/auth/api';
import type { Keep } from '@/auth/pageMemory';
import { noticesApi } from './api/noticesApi';

/** The first page of the notices, with the kind it was read for. */
export type ListedNotices = GlobalNoticeListResponse & { readonly severity: NoticeSeverity | null };

export async function readNotices(
  severity: NoticeSeverity | null,
  signal: AbortSignal,
): Promise<AccountResult<ListedNotices>> {
  const answer = await noticesApi.list({ severity }, signal);
  return answer.ok ? { ...answer, data: { ...answer.data, severity } } : answer;
}

// What the tab keeps of the notices (auth/pageMemory.ts): everyone reads the same.
export const noticesKeep = (severity: NoticeSeverity | null): Keep<ListedNotices> => ({
  name: `notices:${severity ?? 'all'}`,
  everyone: true,
});
export const noticeKeep = (id: string): Keep<GlobalNoticeDetailResponse> => ({
  name: `notice:${id}`,
  everyone: true,
});
