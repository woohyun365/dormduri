import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  backofficeFaqArticleCreateRequestSchema,
  backofficeFaqArticleUpdateRequestSchema,
  backofficeFaqPublicationRequestSchema,
} from '@repo/shared/backoffice';
import { faqDraft, faqPublished, faqUnplacedDraft } from '../../ui/__stories__/faq-fixtures';
import type { FaqArticle } from './faq-form';
import { FaqEditor } from './FaqEditor';
import { NewFaqScreen } from './NewFaqScreen';

// One FAQ article (backoffice-web README §12): the actions a state and a permission offer, the version every write
// names, and the passkey before what members read changes.

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const browser = vi.hoisted(() => ({ startAuthentication: vi.fn(), startRegistration: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => browser);
const fetchMock = vi.fn<typeof fetch>();

const SAVED = '2026-12-01T01:00:10.000Z';

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  fetchMock.mockReset();
  browser.startAuthentication.mockReset();
  router.push.mockReset();
  router.refresh.mockReset();
});

const failed = (status: number, code: string) => Response.json({ error: { code } }, { status });
const answered = (article: FaqArticle) => Response.json({ article });
const sent = (index: number) => {
  const [url, init] = fetchMock.mock.calls[index]!;
  return { url, body: init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined };
};

const view = (article: FaqArticle, canEdit = true, canPublish = true) => (
  <FaqEditor article={article} canEdit={canEdit} canPublish={canPublish} />
);
const button = (name: string) => screen.queryByRole('button', { name });
const question = () => screen.getByRole('textbox', { name: '질문' });
const landing = () => screen.getByRole('textbox', { name: '랜딩 순서' });

async function confirm(open: string, dialog: string, yes: string) {
  await userEvent.click(button(open)!);
  await userEvent.click(
    within(screen.getByRole('alertdialog', { name: dialog })).getByRole('button', { name: yes }),
  );
}

describe('the actions of a state', () => {
  it.each([
    ['a draft for both permissions', faqDraft, true, true, ['저장', '게시'], true],
    ['a draft for the edit permission', faqDraft, true, false, ['저장'], true],
    ['a draft for the publish permission', faqDraft, false, true, ['게시'], false],
    [
      'a published article for the publish permission',
      faqPublished,
      false,
      true,
      ['게시한 FAQ 고치기', 'FAQ 내리기'],
      true,
    ],
    ['a published article for the edit permission', faqPublished, true, false, [], false],
  ] as const)('offers %s only its own', (_, article, canEdit, canPublish, actions, editable) => {
    render(view(article, canEdit, canPublish));
    expect(screen.queryAllByRole('button').map((item) => item.textContent)).toEqual(actions);
    const reason = screen.queryByText(/권한이 있는 운영자가/u);
    if (editable) {
      expect(question()).toBeEnabled();
      expect(reason).toBeNull();
    } else {
      expect(question()).toBeDisabled();
      expect(reason).toBeVisible();
    }
  });

  it('keeps the publication closed while a change is unsaved or the article shows nowhere', async () => {
    const { unmount } = render(view(faqUnplacedDraft));
    expect(button('게시')).toBeDisabled();
    expect(screen.getByText(/순서를 하나 이상 정하세요/u)).toBeVisible();
    unmount();
    render(view(faqDraft));
    expect(button('게시')).toBeEnabled();
    await userEvent.type(question(), '?');
    expect(button('게시')).toBeDisabled();
    expect(screen.getByText(/저장한 뒤 게시하세요/u)).toBeVisible();
  });
});

describe('a save', () => {
  it('sends the whole draft with the version read, then builds on the answer', async () => {
    fetchMock.mockResolvedValueOnce(
      answered({
        ...faqDraft,
        placements: [...faqDraft.placements, { surface: 'LANDING', sortOrder: 7 }],
        updatedAt: SAVED,
      }),
    );
    render(view(faqDraft));
    expect(button('저장')).toBeDisabled();
    await userEvent.type(landing(), '7');
    await userEvent.click(button('저장')!);
    expect(await screen.findByText(/초안을 저장했습니다/u)).toBeVisible();
    const { category, question: text, answer, placements } = faqDraft;
    expect(sent(0)).toEqual({
      url: `/api/faq/articles/${faqDraft.id}`,
      body: {
        category,
        question: text,
        answer,
        placements: [...placements, { surface: 'LANDING', sortOrder: 7 }],
        expectedUpdatedAt: faqDraft.updatedAt,
      },
    });
    expect(
      backofficeFaqArticleUpdateRequestSchema.safeParse(sent(0).body).error?.issues,
    ).toBeUndefined();
    expect(browser.startAuthentication).not.toHaveBeenCalled();
    expect(button('저장')).toBeDisabled();

    fetchMock.mockResolvedValueOnce(failed(409, 'conflict'));
    await userEvent.clear(landing());
    await userEvent.click(button('저장')!);
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(sent(1).body).toMatchObject({ placements, expectedUpdatedAt: SAVED });
    expect(landing()).toHaveValue('');
  });

  it('names a missing text or a wrong order before sending', async () => {
    render(view(faqDraft));
    await userEvent.clear(question());
    await userEvent.type(landing(), '1.5');
    await userEvent.click(button('저장')!);
    expect(screen.getByRole('alert')).toHaveTextContent(
      '저장할 수 없습니다. 질문을 입력하세요. 순서는 0부터 9999까지의 숫자로 적으세요.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('confirms with a passkey before a published article changes, and never leaves it nowhere', async () => {
    fetchMock
      .mockResolvedValueOnce(failed(403, 'reauthentication_required'))
      .mockResolvedValueOnce(
        Response.json({ challengeId: faqDraft.id, options: { challenge: 'c'.repeat(43) } }),
      )
      .mockResolvedValueOnce(Response.json({ reauthenticatedUntil: SAVED }))
      .mockResolvedValueOnce(
        answered({ ...faqPublished, question: `${faqPublished.question}!`, updatedAt: SAVED }),
      );
    browser.startAuthentication.mockResolvedValueOnce({ id: 'signed' });
    render(view(faqPublished));
    await userEvent.type(question(), '!');
    await userEvent.click(button('게시한 FAQ 고치기')!);
    expect(await screen.findByText(/30초 안에 바뀝니다/u)).toBeVisible();
    expect(sent(3).url).toBe(`/api/faq/articles/${faqPublished.id}/published`);
    expect(sent(3).body).toEqual(sent(0).body);

    await userEvent.clear(landing());
    await userEvent.clear(screen.getByRole('textbox', { name: '고객센터 순서' }));
    await userEvent.click(button('게시한 FAQ 고치기')!);
    expect(screen.getByRole('alert')).toHaveTextContent(
      '회원에게 보이지 않게 하려면 FAQ를 내리세요.',
    );
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe('publication', () => {
  it('publishes the version read, then takes it down as a draft', async () => {
    fetchMock.mockResolvedValueOnce(answered({ ...faqDraft, published: true, updatedAt: SAVED }));
    render(view(faqDraft));
    await confirm('게시', 'FAQ 게시', '게시하기');
    const done = await screen.findByText(/FAQ를 게시했습니다/u);
    await waitFor(() => expect(done.closest('[role="status"]')).toHaveFocus());
    expect(sent(0)).toEqual({
      url: `/api/faq/articles/${faqDraft.id}/publication`,
      body: { published: true, expectedUpdatedAt: faqDraft.updatedAt },
    });
    expect(
      backofficeFaqPublicationRequestSchema.safeParse(sent(0).body).error?.issues,
    ).toBeUndefined();

    fetchMock.mockResolvedValueOnce(
      answered({ ...faqDraft, updatedAt: '2026-12-01T01:01:00.000Z' }),
    );
    await confirm('FAQ 내리기', 'FAQ 내리기', '내리기');
    expect(await screen.findByText(/다시 초안이 됐습니다/u)).toBeVisible();
    expect(sent(1).body).toEqual({ published: false, expectedUpdatedAt: SAVED });
    expect(button('게시')).toBeEnabled();
  });

  it('keeps a refusal in the confirmation', async () => {
    fetchMock.mockResolvedValueOnce(failed(409, 'conflict'));
    render(view(faqDraft));
    await confirm('게시', 'FAQ 게시', '게시하기');
    const dialog = screen.getByRole('alertdialog', { name: 'FAQ 게시' });
    expect(await within(dialog).findByRole('alert')).toBeVisible();
  });
});

describe('a new article', () => {
  it('is saved as a draft and opens in its own page', async () => {
    fetchMock.mockResolvedValueOnce(answered(faqDraft));
    render(<NewFaqScreen />);
    await userEvent.selectOptions(screen.getByLabelText('분류'), '매칭');
    await userEvent.type(question(), faqDraft.question);
    await userEvent.type(screen.getByRole('textbox', { name: '답' }), faqDraft.answer);
    await userEvent.type(screen.getByRole('textbox', { name: '고객센터 순서' }), '45');
    await userEvent.click(button('초안 저장')!);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/faq/${faqDraft.id}`));
    const { category, question: text, answer, placements } = faqDraft;
    expect(sent(0)).toEqual({
      url: '/api/faq/articles',
      body: { category, question: text, answer, placements },
    });
    expect(
      backofficeFaqArticleCreateRequestSchema.safeParse(sent(0).body).error?.issues,
    ).toBeUndefined();
  });
});
