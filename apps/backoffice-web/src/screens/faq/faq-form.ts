import type {
  BackofficeFaqArticleCreateRequest,
  BackofficeFaqArticleDetailResponse,
} from '@repo/shared/backoffice';
import type { SupportFaqSurface } from '@repo/shared/support';

export type FaqArticle = BackofficeFaqArticleDetailResponse['article'];

/** The fields as the screen holds them: an order is what the operator typed, empty where the article is not shown. */
export interface FaqForm {
  readonly category: FaqArticle['category'];
  readonly question: string;
  readonly answer: string;
  readonly supportCenterOrder: string;
  readonly landingOrder: string;
}

export const EMPTY_FAQ_FORM: FaqForm = {
  category: 'ACCOUNT',
  question: '',
  answer: '',
  supportCenterOrder: '',
  landingOrder: '',
};

export function orderOn(
  { placements }: Pick<FaqArticle, 'placements'>,
  surface: SupportFaqSurface,
): number | null {
  return placements.find((placement) => placement.surface === surface)?.sortOrder ?? null;
}

export function faqForm(article: FaqArticle): FaqForm {
  return {
    category: article.category,
    question: article.question,
    answer: article.answer,
    supportCenterOrder: String(orderOn(article, 'SUPPORT_CENTER') ?? ''),
    landingOrder: String(orderOn(article, 'LANDING') ?? ''),
  };
}

const orders = (form: FaqForm): readonly (readonly [SupportFaqSurface, string])[] => [
  ['SUPPORT_CENTER', form.supportCenterOrder.trim()],
  ['LANDING', form.landingOrder.trim()],
];

/** What a new draft and every save send; a surface without an order is left out. */
export function faqContent(form: FaqForm): BackofficeFaqArticleCreateRequest {
  return {
    category: form.category,
    question: form.question.trim(),
    answer: form.answer.trim(),
    placements: orders(form)
      .filter(([, order]) => order !== '')
      .map(([surface, order]) => ({ surface, sortOrder: Number(order) })),
  };
}

/** What the API would refuse, in words that name the field. */
export function draftProblems(form: FaqForm): string[] {
  const problems: string[] = [];
  if (!form.question.trim()) problems.push('질문을 입력하세요.');
  if (!form.answer.trim()) problems.push('답을 입력하세요.');
  if (orders(form).some(([, order]) => order !== '' && !/^\d{1,4}$/u.test(order))) {
    problems.push('순서는 0부터 9999까지의 숫자로 적으세요.');
  }
  return problems;
}

export const NOWHERE = '고객센터나 랜딩 순서를 하나 이상 정하세요.';

/** A published article shows somewhere: one that shows nowhere would read as published and reach no member. */
export function publishedProblems(form: FaqForm): string[] {
  const shown = orders(form).some(([, order]) => order !== '');
  return [
    ...draftProblems(form),
    ...(shown ? [] : [`${NOWHERE} 회원에게 보이지 않게 하려면 FAQ를 내리세요.`]),
  ];
}
