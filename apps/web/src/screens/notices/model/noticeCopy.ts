import type { NoticeSeverity } from '@repo/shared/notices';
import { loadCopy } from '../../ui/model/loadCopy';

// The words of the notice pages, the band and the window.
export const noticeSeverityLabels: Record<NoticeSeverity, string> = {
  INFO: '공지',
  WARNING: '확인 필요',
  CRITICAL: '중요',
  MAINTENANCE: '점검',
};

export const noticesCopy = {
  title: '공지사항',
  description: '서비스 운영 소식과 점검 일정을 알려 드려요.',
  kindsName: '공지 종류',
  all: '전체',
  load: loadCopy('공지를'),
  empty: {
    title: '아직 올라온 공지가 없어요',
    detail: '운영 소식이나 점검 일정이 생기면 여기에 올라와요.',
  },
  emptyKind: {
    title: '이 종류의 공지가 없어요',
    detail: '다른 종류를 고르거나 전체 공지를 보세요.',
    action: '전체 공지 보기',
  },
  until: (label: string) => `${label}까지`,
  more: '더 보기',
  loadingMore: '불러오는 중',
  moreFailed: {
    title: '공지를 더 불러오지 못했어요',
    detail: '잠시 뒤 다시 눌러 주세요.',
  },
} as const;

/** The maintenance's time, in the list, the notice and the band. */
export const maintenanceTime = (label: string) => `점검 시간 ${label}`;

export const noticeDetailCopy = {
  back: '공지사항',
  title: '공지',
  published: (label: string) => `${label} 게시`,
  updated: (label: string) => `${label}에 고쳤어요.`,
  until: (label: string) => `${label}까지 보여요`,
  load: loadCopy('공지를'),
  missing: {
    title: '공지를 찾을 수 없어요',
    detail: '게시 기간이 끝났거나 내려간 공지예요.',
    action: '공지 목록 보기',
  },
} as const;

export const noticeBandCopy = {
  regionName: '공지',
  open: '자세히 보기',
  more: (count: number) => `공지 ${count}개 더 보기`,
  close: '이 공지 닫기',
} as const;

export const noticeWindowCopy = {
  eyebrow: (index: number, total: number) =>
    total > 1 ? `중요 공지 ${index}/${total}` : '중요 공지',
  next: '다음 공지',
  previous: '이전 공지',
  close: '닫기',
  hide: '다시 보지 않기',
  open: '공지 보기',
} as const;
