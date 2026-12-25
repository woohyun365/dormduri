import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { retentionEvidenceDocumentNumberSchema } from '@repo/shared/backoffice';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  retainedChatObjects,
  retainedIdentities,
  retainedSegmentObject,
} from '@/ui/__stories__/retention-fixtures';
import { RetentionLookupScreen } from './RetentionLookupScreen';

// 대상 찾기 (operator-access OA-R11): the input goes in a request body, never in the URL or storage; the results are ids,
// times and hold reasons; and one request names targets of one kind with a reason code and a document number.

const browser = vi.hoisted(() => ({ startAuthentication: vi.fn(), startRegistration: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => browser);

const IDENTITIES_URL = '/api/retention/lookups/identities';
const VAULT_URL = '/api/retention/lookups/vault-objects';
const REQUESTS_URL = '/api/retention/requests';
const [FIRST_IDENTITY, SECOND_IDENTITY] = retainedIdentities.identities;
const EMAIL = 'withdrawn-member@example.test';
const fetchMock = vi.fn<typeof fetch>();

function respond(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** The calls so far as [path, body]. */
const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => [
    url,
    init?.body === undefined ? undefined : JSON.parse(String(init.body)),
  ]);

async function lookUpEmail() {
  await userEvent.type(screen.getByLabelText('탈퇴 회원 이메일', { selector: 'input' }), EMAIL);
  await userEvent.click(screen.getByRole('button', { name: '찾기' }));
}

async function browse() {
  fetchMock.mockResolvedValueOnce(respond(200, retainedIdentities));
  await lookUpEmail();
  await userEvent.click(
    await screen.findByRole('button', { name: /^식별 정보 5b1e0c74의 보관 기록 보기$/u }),
  );
  fetchMock.mockResolvedValueOnce(respond(200, retainedChatObjects));
  await userEvent.click(screen.getByRole('button', { name: '보관 기록 찾기' }));
  await screen.findByRole('region', { name: '보관 기록 표' });
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  browser.startAuthentication.mockReset();
});

describe('RetentionLookupScreen', () => {
  it('says the lookup is recorded before anything is looked up', () => {
    render(<RetentionLookupScreen canExport />);
    expect(screen.getByRole('form', { name: '대상 찾기' })).toHaveTextContent(
      '찾은 대상은 감사 기록에 남습니다.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('looks an email up in the body and shows ids, times and hold reasons', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, retainedIdentities));
    render(<RetentionLookupScreen canExport />);
    await lookUpEmail();
    const table = await screen.findByRole('region', { name: '식별 정보 표' });
    expect(calls()).toEqual([[IDENTITIES_URL, { email: EMAIL }]]);
    const [, first, second] = within(table).getAllByRole('row');
    expect(first).toHaveTextContent(FIRST_IDENTITY!.retainedIdentityId);
    expect(first).toHaveTextContent('신고 검토');
    // A hold without an end leaves no deadline.
    expect(second).toHaveTextContent('끝 없음');
    expect(second).toHaveTextContent('제재 기록, 법적 보존');
    expect(window.location.href).not.toContain('example');
    expect(window.sessionStorage).toHaveLength(0);
    expect(window.localStorage).toHaveLength(0);
  });

  it('looks one identity or one vault object up by its id', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, { identities: [FIRST_IDENTITY] }));
    render(<RetentionLookupScreen canExport />);
    await userEvent.selectOptions(screen.getByLabelText('찾을 값'), '식별 정보 id');
    await userEvent.type(
      screen.getByLabelText('식별 정보 id', { selector: 'input' }),
      FIRST_IDENTITY!.retainedIdentityId,
    );
    await userEvent.click(screen.getByRole('button', { name: '찾기' }));
    await screen.findByRole('region', { name: '식별 정보 표' });

    const id = retainedSegmentObject.objects[0]!.retainedVaultObjectId;
    fetchMock.mockResolvedValueOnce(respond(200, retainedSegmentObject));
    await userEvent.selectOptions(screen.getByLabelText('찾을 값'), '보관 기록 id');
    const input = screen.getByLabelText('보관 기록 id', { selector: 'input' });
    expect(input).toHaveValue('');
    await userEvent.type(input, id);
    await userEvent.click(screen.getByRole('button', { name: '찾기' }));
    const table = await screen.findByRole('region', { name: '보관 기록 표' });
    expect(calls()).toEqual([
      [IDENTITIES_URL, { retainedIdentityId: FIRST_IDENTITY!.retainedIdentityId }],
      [VAULT_URL, { retainedVaultObjectId: id }],
    ]);
    // The API cannot open a conversation segment yet, so it is not offered for a request.
    expect(within(table).getByRole('checkbox')).toBeDisabled();
    expect(screen.queryByRole('region', { name: '식별 정보 표' })).toBeNull();
  });

  it('says nothing was found and why that can be', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, { identities: [] }));
    render(<RetentionLookupScreen canExport />);
    await lookUpEmail();
    expect(await screen.findByText('찾은 보존 정보가 없습니다.')).toBeInTheDocument();
    expect(
      screen.getByText('보존 기한이 지나 지웠거나 탈퇴 처리가 끝나지 않았을 수 있습니다.'),
    ).toBeInTheDocument();
  });

  it('keeps the results of the last lookup off a failed one', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, retainedIdentities));
    render(<RetentionLookupScreen canExport />);
    await lookUpEmail();
    await screen.findByRole('region', { name: '식별 정보 표' });
    fetchMock.mockResolvedValueOnce(respond(429, { error: { code: 'rate_limited' } }));
    await userEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('시도가 너무 많습니다.');
    expect(screen.queryByRole('region', { name: '식별 정보 표' })).toBeNull();
  });

  it('reads the vault objects of one identity and kind page by page', async () => {
    render(<RetentionLookupScreen canExport />);
    await browse();
    const lastPage = {
      objects: [
        {
          ...retainedChatObjects.objects[0]!,
          retainedVaultObjectId: 'd9d9d9d9-0000-4000-8000-0000000000c9',
        },
      ],
      nextPage: null,
    };
    fetchMock.mockResolvedValueOnce(respond(200, lastPage));
    await userEvent.click(screen.getByRole('button', { name: '더 보기' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull());
    const of = {
      retainedIdentityId: FIRST_IDENTITY!.retainedIdentityId,
      target: 'CHAT_MESSAGE_BODY',
    };
    expect(calls().slice(1)).toEqual([
      [VAULT_URL, of],
      [VAULT_URL, { ...of, ...retainedChatObjects.nextPage }],
    ]);
    const table = screen.getByRole('region', { name: '보관 기록 표' });
    await waitFor(() => expect(within(table).getAllByRole('checkbox')).toHaveLength(4));
  });

  it('requests chosen vault objects whole, with an export only for the reasons that allow it', async () => {
    render(<RetentionLookupScreen canExport />);
    await browse();
    await userEvent.click(screen.getByRole('checkbox', { name: '보관 기록 c1a0f3b6 고르기' }));
    await userEvent.click(screen.getByRole('checkbox', { name: '보관 기록 c2b1a4c7 고르기' }));
    const form = screen.getByRole('form', { name: '열람 요청' });
    expect(screen.getByText('채팅 메시지 2건')).toBeInTheDocument();
    expect(within(form).queryByRole('checkbox', { name: 'email' })).toBeNull();
    await userEvent.selectOptions(within(form).getByLabelText('사유'), '신고 검토');
    expect(within(form).queryByRole('checkbox', { name: '파일로 내려받기 포함' })).toBeNull();
    await userEvent.selectOptions(within(form).getByLabelText('사유'), '수사기관 요청');
    await userEvent.click(within(form).getByRole('checkbox', { name: '파일로 내려받기 포함' }));
    await userEvent.type(within(form).getByLabelText('근거 문서 번호'), '2026-수사협조-0147');
    fetchMock.mockResolvedValueOnce(respond(200, {}));
    await userEvent.click(within(form).getByRole('button', { name: '열람 요청 보내기' }));
    expect(
      await screen.findByText(/요청을 보냈습니다\. 승인되면 24시간 안에 한 번 열 수 있습니다\./u),
    ).toBeInTheDocument();
    expect(calls().at(-1)).toEqual([
      REQUESTS_URL,
      {
        kind: 'RETENTION_DISCLOSURE',
        reason: 'LAW_ENFORCEMENT_REQUEST',
        evidenceDocumentNumber: '2026-수사협조-0147',
        target: {
          type: 'RETAINED_VAULT_OBJECT',
          ids: retainedChatObjects.objects.slice(0, 2).map((o) => o.retainedVaultObjectId),
        },
        includeExport: true,
      },
    ]);
    // The chosen targets leave with the request, and focus goes from the gone form to the result.
    expect(screen.queryByRole('form', { name: '열람 요청' })).toBeNull();
    await waitFor(() => expect(screen.getByText(/요청을 보냈습니다/u)).toHaveFocus());
  });

  it('checks the document number in the browser as the contract does', async () => {
    render(<RetentionLookupScreen canExport />);
    await browse();
    await userEvent.click(screen.getByRole('checkbox', { name: '보관 기록 c1a0f3b6 고르기' }));
    // A browser compiles `pattern` with the v flag and drops one that does not compile.
    const pattern = new RegExp(
      `^(?:${screen.getByLabelText('근거 문서 번호').getAttribute('pattern')})$`,
      'v',
    );
    for (const value of [
      '2026-수사협조-0147',
      'REPORT_1.2/3',
      'a'.repeat(64),
      'a b',
      'a@b',
      'a'.repeat(65),
      '\\',
    ]) {
      expect(pattern.test(value), value).toBe(
        retentionEvidenceDocumentNumberSchema.safeParse(value).success,
      );
    }
  });

  it('asks which identity fields to open, and offers no export without its permission', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, retainedIdentities));
    render(<RetentionLookupScreen canExport={false} />);
    await lookUpEmail();
    await userEvent.click(
      await screen.findByRole('checkbox', { name: '식별 정보 5b1e0c74 고르기' }),
    );
    const form = screen.getByRole('form', { name: '열람 요청' });
    await userEvent.selectOptions(within(form).getByLabelText('사유'), '분쟁 대응');
    expect(within(form).queryByRole('checkbox', { name: '파일로 내려받기 포함' })).toBeNull();
    await userEvent.type(within(form).getByLabelText('근거 문서 번호'), '2026-DISPUTE-3');
    await userEvent.click(within(form).getByRole('button', { name: '열람 요청 보내기' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('열람할 항목을 하나 이상 고르세요.');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await userEvent.click(within(form).getByRole('checkbox', { name: '회원 id' }));
    fetchMock.mockResolvedValueOnce(respond(409, { error: { code: 'conflict' } }));
    await userEvent.click(within(form).getByRole('button', { name: '열람 요청 보내기' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('이미 처리됐거나');
    expect(calls().at(-1)).toEqual([
      REQUESTS_URL,
      expect.objectContaining({
        target: { type: 'RETAINED_IDENTITY', ids: [FIRST_IDENTITY!.retainedIdentityId] },
        identityItems: ['ORIGINAL_USER_ID'],
        includeExport: false,
      }),
    ]);
  });

  it('keeps identities and vault objects out of one request', async () => {
    render(<RetentionLookupScreen canExport />);
    await browse();
    await userEvent.click(screen.getByRole('checkbox', { name: '보관 기록 c1a0f3b6 고르기' }));
    await userEvent.click(
      screen.getByRole('checkbox', {
        name: `식별 정보 ${SECOND_IDENTITY!.retainedIdentityId.slice(0, 8)} 고르기`,
      }),
    );
    expect(
      screen.getByText('한 요청에는 식별 정보와 보관 기록 가운데 하나만 담을 수 있습니다.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '열람 요청 보내기' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: '모두 빼기' }));
    expect(screen.queryByRole('form', { name: '열람 요청' })).toBeNull();
  });

  it('requests a hold on the marked identity, a legal one without an end unless a day is chosen', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, retainedIdentities));
    render(<RetentionLookupScreen canExport canHold />);
    await lookUpEmail();
    await userEvent.click(
      await screen.findByRole('checkbox', { name: '식별 정보 5b1e0c74 고르기' }),
    );
    await userEvent.click(screen.getByRole('radio', { name: '보존 걸기' }));
    const form = screen.getByRole('form', { name: '보존 걸기 요청' });
    expect(form).toHaveTextContent('그 회원의 보관 기록도 모두 함께 보존합니다.');
    expect(within(form).getByRole('status')).toHaveTextContent('가장 빠른 파기 예정은');
    await userEvent.selectOptions(within(form).getByLabelText('보존 사유'), '법적 보존');
    await userEvent.selectOptions(within(form).getByLabelText('법적 보존 종류'), '수사기관 요청');
    await userEvent.type(within(form).getByLabelText('근거 문서 번호'), '2026-수사협조-0147');
    expect(within(form).queryByLabelText(/^보존할 마지막 날/u)).toBeNull();
    fetchMock.mockResolvedValueOnce(respond(200, {}));
    await userEvent.click(within(form).getByRole('button', { name: '보존 요청 보내기' }));
    await waitFor(() => expect(screen.queryByRole('form', { name: '보존 걸기 요청' })).toBeNull());
    expect(calls().at(-1)).toEqual([
      REQUESTS_URL,
      {
        kind: 'RETENTION_HOLD',
        reason: 'LEGAL_HOLD',
        legalHoldReason: 'LAW_ENFORCEMENT_REQUEST',
        evidenceDocumentNumber: '2026-수사협조-0147',
        target: { type: 'RETAINED_IDENTITY', ids: [FIRST_IDENTITY!.retainedIdentityId] },
        holdUntil: null,
      },
    ]);
  });

  it('keeps the focus on the choice when it changes the form under it', async () => {
    render(<RetentionLookupScreen canExport canHold />);
    await browse();
    await userEvent.click(screen.getByRole('checkbox', { name: '보관 기록 c1a0f3b6 고르기' }));
    const hold = screen.getByRole('radio', { name: '보존 걸기' });
    await userEvent.click(hold);
    expect(screen.getByRole('form', { name: '보존 걸기 요청' })).toBeInTheDocument();
    expect(hold).toBeInTheDocument();
    expect(hold).toHaveFocus();
  });

  it('keeps the form until its request is answered', async () => {
    let answer = (_: Response) => {};
    render(<RetentionLookupScreen canExport canHold />);
    await browse();
    await userEvent.click(screen.getByRole('checkbox', { name: '보관 기록 c1a0f3b6 고르기' }));
    const form = screen.getByRole('form', { name: '열람 요청' });
    await userEvent.selectOptions(within(form).getByLabelText('사유'), '분쟁 대응');
    await userEvent.type(within(form).getByLabelText('근거 문서 번호'), '2026-DISPUTE-4');
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await userEvent.click(within(form).getByRole('button', { name: '열람 요청 보내기' }));
    expect(screen.getByRole('radio', { name: '보존 걸기' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '모두 빼기' })).toBeDisabled();
    answer(respond(409, { error: { code: 'conflict' } }));
    expect(await within(form).findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '보존 걸기' })).toBeEnabled();
  });

  it('takes a last day for every other reason', async () => {
    render(<RetentionLookupScreen canExport canHold />);
    await browse();
    await userEvent.click(screen.getByRole('checkbox', { name: '보관 기록 c1a0f3b6 고르기' }));
    await userEvent.click(screen.getByRole('radio', { name: '보존 걸기' }));
    const form = screen.getByRole('form', { name: '보존 걸기 요청' });
    await userEvent.selectOptions(within(form).getByLabelText('보존 사유'), '분쟁 대응');
    expect(within(form).queryByRole('radio')).toBeNull();
    await userEvent.type(within(form).getByLabelText('근거 문서 번호'), '2026-분쟁-0040');
    const until = within(form).getByLabelText<HTMLInputElement>(/^보존할 마지막 날/u);
    const day = until.min;
    await userEvent.type(until, day);
    fetchMock.mockResolvedValueOnce(respond(200, {}));
    await userEvent.click(within(form).getByRole('button', { name: '보존 요청 보내기' }));
    await waitFor(() =>
      expect(calls().at(-1)).toEqual([
        REQUESTS_URL,
        {
          kind: 'RETENTION_HOLD',
          reason: 'DISPUTE_RESPONSE',
          evidenceDocumentNumber: '2026-분쟁-0040',
          target: {
            type: 'RETAINED_VAULT_OBJECT',
            ids: [retainedChatObjects.objects[0]!.retainedVaultObjectId],
          },
          holdUntil: `${day}T23:59:59+09:00`,
        },
      ]),
    );
  });

  it('offers no hold without its permission', async () => {
    render(<RetentionLookupScreen canExport />);
    await browse();
    await userEvent.click(screen.getByRole('checkbox', { name: '보관 기록 c1a0f3b6 고르기' }));
    expect(screen.queryByRole('radio', { name: '보존 걸기' })).toBeNull();
    expect(screen.getByRole('form', { name: '열람 요청' })).toBeInTheDocument();
  });
});
