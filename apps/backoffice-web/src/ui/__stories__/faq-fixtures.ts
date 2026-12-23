import type {
  BackofficeFaqArticleDetailResponse,
  BackofficeFaqArticleListResponse,
  BackofficeSupportInquiryStatsResponse,
} from '@repo/shared/backoffice';
import { supportTicketCategorySchema } from '@repo/shared/support';

// FAQ story fixtures (design guide ⑨): texts in the words of the member screens, and made up counts.

type FaqDetail = BackofficeFaqArticleDetailResponse['article'];
type FaqRow = BackofficeFaqArticleListResponse['articles'][number];

/** One of the first articles, with the word id its migration gave it. */
export const faqPublished: FaqDetail = {
  id: 'support-signup-eligibility',
  category: 'ACCOUNT',
  question: '누가 가입할 수 있나요?',
  answer: '학교 이메일로 인증한 재학생이면 가입할 수 있어요.\n가입은 1년 내내 할 수 있어요.',
  placements: [
    { surface: 'SUPPORT_CENTER', sortOrder: 10 },
    { surface: 'LANDING', sortOrder: 10 },
  ],
  published: true,
  createdAt: '2026-11-20T01:00:00.000Z',
  updatedAt: '2026-11-28T05:20:00.000Z',
};

export const faqSupportOnly: FaqDetail = {
  ...faqPublished,
  id: 'support-season-capability-boundary',
  category: 'SEASON',
  question: '시즌에 따라 어떤 기능이 달라지나요?',
  answer:
    '시즌 단계에 따라 프로필 작성, 후보 찾기, 매칭 신청, 결과 확인이 열리고 닫혀요.\n매칭 신청은 시즌 매칭 기간에 열려요.',
  placements: [{ surface: 'SUPPORT_CENTER', sortOrder: 90 }],
};

export const faqDraft: FaqDetail = {
  id: '5a1f3c20-0000-4000-8000-00000000c001',
  category: 'MATCHING',
  question: '매칭을 취소할 수 있나요?',
  answer: '상대가 수락하기 전에는 신청을 거둘 수 있어요.',
  placements: [{ surface: 'SUPPORT_CENTER', sortOrder: 45 }],
  published: false,
  createdAt: '2026-11-30T08:00:00.000Z',
  updatedAt: '2026-11-30T09:12:00.000Z',
};

/** A draft that shows nowhere yet: it cannot be published. */
export const faqUnplacedDraft: FaqDetail = {
  ...faqDraft,
  id: '5a1f3c20-0000-4000-8000-00000000c002',
  question: '친구와 함께 등록할 수 있나요?',
  placements: [],
};

/** The longest question the contract takes, without a space to break at. */
export const faqLong: FaqDetail = {
  ...faqPublished,
  id: '5a1f3c20-0000-4000-8000-00000000c003',
  question: '공백없이이어지는아주긴질문입니다'.repeat(12),
  answer: '공백없이이어지는아주긴답입니다'.repeat(60),
  placements: [
    { surface: 'SUPPORT_CENTER', sortOrder: 9_999 },
    { surface: 'LANDING', sortOrder: 9_999 },
  ],
};

function listed({ answer: _answer, ...article }: FaqDetail): FaqRow {
  return article;
}

export const faqArticles: FaqRow[] = [faqPublished, faqDraft, faqSupportOnly, faqUnplacedDraft].map(
  listed,
);

export const longFaqArticles: FaqRow[] = [listed(faqLong)];

const COUNTS = [6, 4, 11, 2, 0, 1, 5, 3];

export const inquiryStats: BackofficeSupportInquiryStatsResponse = {
  days: 30,
  from: '2026-11-01T01:00:00.000Z',
  to: '2026-12-01T01:00:00.000Z',
  categories: supportTicketCategorySchema.options.map((category, index) => ({
    category,
    ticketCount: COUNTS[index]!,
  })),
  faqArticles: [faqSupportOnly, faqPublished].map((article, index) => ({
    articleId: article.id,
    category: article.category,
    question: article.question,
    published: article.published,
    ticketCount: 5 - index * 3,
  })),
};

/** A period without inquiries: every category stays with a zero. */
export const quietInquiryStats: BackofficeSupportInquiryStatsResponse = {
  ...inquiryStats,
  days: 7,
  from: '2026-11-24T01:00:00.000Z',
  categories: inquiryStats.categories.map(({ category }) => ({ category, ticketCount: 0 })),
  faqArticles: [],
};
