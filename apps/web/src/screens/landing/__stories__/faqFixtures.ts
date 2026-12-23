import type { FaqItem } from '../components/FaqAccordion';

// Story questions of the landing; the page draws the ones the operators publish for it.
export const landingFaqs: readonly FaqItem[] = [
  {
    id: 'f1',
    question: '누가 가입할 수 있나요?',
    answer: '학교 이메일로 인증한 재학생이면 가입할 수 있어요.\n가입은 1년 내내 할 수 있어요.',
  },
  {
    id: 'f2',
    question: '매칭은 어떻게 정해지나요?',
    answer:
      '같은 기숙사 후보에게 매칭을 신청하고 상대가 수락하면 매칭돼요.\n매칭 신청은 시즌 매칭 기간에 열려요.',
  },
  {
    id: 'f3',
    question: '다음 시즌에도 다시 등록해야 하나요?',
    answer:
      '네. 시즌 등록은 시즌마다 새로 해요.\n지난 시즌 프로필은 다음 시즌으로 넘어가지 않아요.',
  },
];
