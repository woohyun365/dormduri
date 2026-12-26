import type {
  NicknameEnforceResponse,
  ModerationTerm,
  ModerationTermListResponse,
  ModerationTermWriteResponse,
  NicknameRecheckResponse,
  NicknameReviewDismissResponse,
  NicknameReviewListResponse,
} from '@repo/shared/backoffice';
import { MEMBER_ID, REVIEW_ITEM_ID } from './user-fixtures';

// Word list and nickname review story fixtures (design guide ⑨): made-up words only (public repository).

const term = (
  head: string,
  value: Partial<ModerationTerm> & Pick<ModerationTerm, 'term'>,
): ModerationTerm => ({
  id: `${head}-0000-4000-8000-00000000f001`,
  category: 'BLOCKED_TEXT',
  matchMode: 'INCLUDES',
  surface: 'ALL',
  source: 'OPERATIONS',
  isActive: true,
  createdAt: '2026-12-10T02:00:00.000Z',
  updatedAt: '2026-12-10T02:00:00.000Z',
  ...value,
});

export const operationsTerm = term('f1000001', { term: '예시금칙어' });
export const terms: ModerationTermListResponse = {
  terms: [
    operationsTerm,
    term('f1000002', {
      term: '예시사칭',
      category: 'RESERVED_NICKNAME',
      matchMode: 'PREFIX',
      surface: 'NICKNAME',
    }),
    term('f1000003', {
      term: '예시광고',
      surface: 'INTRO',
      isActive: false,
      updatedAt: '2026-12-18T07:30:00.000Z',
    }),
    term('f1000004', { term: '기본예시하나', source: 'REFERENCE' }),
    term('f1000005', {
      term: '운영자',
      category: 'RESERVED_NICKNAME',
      matchMode: 'EXACT',
      surface: 'NICKNAME',
      source: 'REFERENCE',
    }),
  ],
  nextPage: {
    beforeTime: '2026-12-10T02:00:00.000Z',
    beforeId: 'f1000005-0000-4000-8000-00000000f001',
  },
};
export const noTerms: ModerationTermListResponse = { terms: [], nextPage: null };

const recheck = {
  checkedAt: '2026-12-23T01:10:00.000Z',
  checkedCount: 1_284,
  openedCount: 2,
  clearedCount: 1,
};
export const recheckAnswer: NicknameRecheckResponse = { recheck };
export const termSaved: ModerationTermWriteResponse = { term: operationsTerm, recheck };
export const termSavedUnchecked: ModerationTermWriteResponse = {
  term: operationsTerm,
  recheck: null,
};

export const openReviews: NicknameReviewListResponse = {
  items: [
    {
      id: REVIEW_ITEM_ID,
      userId: MEMBER_ID,
      status: 'OPEN',
      detectedAt: '2026-12-23T01:10:00.000Z',
      closedAt: null,
    },
    {
      id: '92e4c8f3-0000-4000-8000-00000000d102',
      userId: '8e4b3ca2-0000-4000-8000-00000000d003',
      status: 'OPEN',
      detectedAt: '2026-12-21T04:00:00.000Z',
      closedAt: null,
    },
  ],
  nextPage: null,
  openCount: 2,
  lastRecheck: recheck,
};
export const dismissedReviews: NicknameReviewListResponse = {
  ...openReviews,
  items: openReviews.items.map((item) => ({
    ...item,
    status: 'DISMISSED' as const,
    closedAt: '2026-12-23T02:00:00.000Z',
  })),
};
export const noReviews: NicknameReviewListResponse = {
  items: [],
  nextPage: null,
  openCount: 0,
  lastRecheck: null,
};
export const reviewDismissed: NicknameReviewDismissResponse = { item: dismissedReviews.items[0]! };
export const nicknameEnforced: NicknameEnforceResponse = {
  temporaryNickname: '회원038214',
  contentMeasureId: 'e2000002-0000-4000-8000-00000000f202',
  enforcedAt: '2026-12-23T02:00:00.000Z',
};
