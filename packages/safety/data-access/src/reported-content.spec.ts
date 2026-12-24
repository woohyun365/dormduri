import { describe, expect, it, vi } from 'vitest';
import {
  readReportedContent,
  type ReportedContentClient,
  type ReportPointer,
} from './reported-content.js';

const RECEIVED = new Date('2026-12-24T03:00:00.000Z');

const pointer = (change: Partial<ReportPointer>): ReportPointer => ({
  targetType: 'PROFILE',
  reporterUserId: 'reporter',
  targetUserId: 'reported',
  targetParticipantId: 'reported-participant',
  targetThreadId: null,
  targetMessageId: null,
  targetMatchRequestId: null,
  receivedAt: RECEIVED,
  ...change,
});

const message = (change: Record<string, unknown> = {}) => ({
  id: 'message-1',
  senderParticipantId: 'reported-participant',
  body: '신고된 글',
  bodyState: 'PLAIN',
  bodyRetainedAt: null,
  bodyDisposedAt: null,
  sentAt: RECEIVED,
  deletedAt: null,
  ...change,
});

/** A copy of the profile made at the registration, with nothing written in the intro. */
const copy = (change: Record<string, unknown> = {}) => ({
  intro: '',
  retainedVaultObjectId: null,
  redactedAt: null,
  ...change,
});
const moved = { redactedAt: new Date(RECEIVED.getTime() - 1) };

function fakeClient(rows: Record<string, unknown>) {
  const answer = (name: string) => vi.fn((_input: unknown) => Promise.resolve(rows[name] ?? null));
  const findMany = vi.fn((_input: unknown) => Promise.resolve(rows.messages ?? []));
  const client = {
    seasonParticipantProfile: { findUnique: answer('profile') },
    seasonParticipantProfileHistory: {
      findMany: vi.fn(() => Promise.resolve(rows.copies ?? [])),
    },
    contentMeasure: { findFirst: answer('measure') },
    matchRequest: { findUnique: answer('request') },
    conversationMessage: { findFirst: answer('message'), findMany },
  } as unknown as ReportedContentClient;
  return { client, findMany };
}

describe('readReportedContent', () => {
  it.each([
    ['보이는 소개는 임시조치할 수 있다', '소개', null, 'SHOWN', true],
    ['숨긴 소개는 원문을 보이되 다시 조치하지 않는다', '소개', RECEIVED, 'HIDDEN', false],
  ])('%s', async (_name, intro, introHiddenAt, state, measurable) => {
    const { client } = fakeClient({ profile: { intro, introHiddenAt } });
    const [text] = await readReportedContent(client, pointer({}));

    expect(text).toMatchObject({ state, text: intro || null, author: 'REPORTED_MEMBER' });
    expect(text?.measurable).toEqual(
      measurable ? { targetType: 'SEASON_PROFILE_INTRO', targetId: 'reported-participant' } : null,
    );
  });

  it.each([
    ['쓴 적 없는 소개', { copies: [copy()] }, 'EMPTY'],
    ['탈퇴해 보관하는 소개', { copies: [copy({ intro: '소개' })] }, 'RETAINED'],
    [
      '보관소로 옮긴 소개',
      { copies: [copy({ ...moved, retainedVaultObjectId: 'object' })] },
      'RETAINED',
    ],
    [
      '임시조치로 지운 뒤 옮긴 빈 소개',
      {
        copies: [
          copy({ retainedVaultObjectId: 'object', redactedAt: new Date(RECEIVED.getTime() + 1) }),
        ],
        measure: { closedAt: RECEIVED },
      },
      'DELETED',
    ],
    ['보관하다 파기한 소개', { copies: [copy(moved)] }, 'DELETED'],
    [
      '사본 하나만 파기한 소개',
      { copies: [copy(moved), copy({ ...moved, retainedVaultObjectId: 'object' })] },
      'RETAINED',
    ],
    ['임시조치로 지운 소개', { measure: { closedAt: RECEIVED }, copies: [copy()] }, 'DELETED'],
    [
      '보관소로 옮긴 뒤 임시조치가 끝난 소개',
      {
        copies: [copy({ ...moved, retainedVaultObjectId: 'object' })],
        measure: { closedAt: RECEIVED },
      },
      'RETAINED',
    ],
  ])('%s는 빈 글 대신 까닭을 알린다', async (_name, rows, state) => {
    const { client } = fakeClient({ profile: { intro: '', introHiddenAt: null }, ...rows });

    await expect(readReportedContent(client, pointer({}))).resolves.toEqual([
      expect.objectContaining({ state, text: null, measurable: null }),
    ]);
  });

  it.each([
    ['쓰지 않은 메모', {}, 'EMPTY'],
    ['임시조치로 지운 메모', { measure: { closedAt: RECEIVED } }, 'DELETED'],
  ])('%s는 빈 글 대신 까닭을 알린다', async (_name, rows, state) => {
    const request = { requesterParticipantId: 'reported-participant', note: null };
    const { client } = fakeClient({ request, ...rows });
    const report = pointer({ targetType: 'MATCH_REQUEST', targetMatchRequestId: 'request-1' });

    await expect(readReportedContent(client, report)).resolves.toEqual([
      expect.objectContaining({ state, text: null, measurable: null }),
    ]);
  });

  it('신고인이 쓴 메모는 신고인의 글로 보이고 임시조치 대상이 아니다', async () => {
    const report = pointer({ targetType: 'MATCH_REQUEST', targetMatchRequestId: 'request-1' });
    const read = async (requesterParticipantId: string) => {
      const request = { requesterParticipantId, note: '메모', noteHiddenAt: null };
      return (await readReportedContent(fakeClient({ request }).client, report))[0];
    };

    await expect(read('reporter-participant')).resolves.toMatchObject({
      author: 'REPORTER',
      measurable: null,
    });
    await expect(read('reported-participant')).resolves.toMatchObject({
      author: 'REPORTED_MEMBER',
      measurable: { targetType: 'MATCH_REQUEST_NOTE', targetId: 'request-1' },
    });
  });

  it.each([
    ['보관소로 옮긴 글', { bodyState: 'TOMBSTONED', bodyRetainedAt: RECEIVED }, 'RETAINED'],
    [
      '보관도 끝난 글',
      { bodyState: 'DISPOSED', bodyRetainedAt: RECEIVED, bodyDisposedAt: RECEIVED },
      'DELETED',
    ],
    ['보관 없이 지운 글', { deletedAt: RECEIVED }, 'DELETED'],
  ])('%s은 안내 문구를 원문처럼 보이지 않는다', async (_name, change, state) => {
    const { client } = fakeClient({ message: message({ body: '지운 메시지예요', ...change }) });
    const texts = await readReportedContent(
      client,
      pointer({
        targetType: 'CHAT_MESSAGE',
        targetThreadId: 'thread-1',
        targetMessageId: 'message-1',
      }),
    );

    expect(texts).toEqual([expect.objectContaining({ state, text: null, measurable: null })]);
  });

  it('메시지 신고는 그 대화의 앞뒤 열 개씩만 읽는다', async () => {
    const { client, findMany } = fakeClient({ message: message(), messages: [] });
    await readReportedContent(
      client,
      pointer({
        targetType: 'CHAT_MESSAGE',
        targetThreadId: 'thread-1',
        targetMessageId: 'message-1',
      }),
    );

    expect(findMany).toHaveBeenCalledTimes(2);
    for (const [query] of findMany.mock.calls) {
      expect(query).toMatchObject({ where: { threadId: 'thread-1' }, take: 10 });
    }
  });

  it('대화 신고는 신고 전 마지막 스무 개를 오래된 것부터 보인다', async () => {
    const { client, findMany } = fakeClient({
      messages: [message({ id: 'new', body: '나중' }), message({ id: 'old', body: '먼저' })],
    });
    const texts = await readReportedContent(
      client,
      pointer({ targetType: 'CHAT_THREAD', targetThreadId: 'thread-1' }),
    );

    expect(texts.map(({ text }) => text)).toEqual(['먼저', '나중']);
    expect(findMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: { threadId: 'thread-1', sentAt: { lte: RECEIVED } },
        take: 20,
      }),
    );
  });

  it.each(['PROFILE', 'MATCH_REQUEST', 'CHAT_MESSAGE', 'CHAT_THREAD', 'SUPPORT_TICKET'] as const)(
    '가리키는 글이 없는 %s 신고는 빈 목록이다',
    async (targetType) => {
      const { client, findMany } = fakeClient({});

      await expect(
        readReportedContent(client, pointer({ targetType, targetParticipantId: null })),
      ).resolves.toEqual([]);
      expect(findMany).not.toHaveBeenCalled();
    },
  );
});
