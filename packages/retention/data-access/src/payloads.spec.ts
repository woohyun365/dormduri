import { describe, expect, it } from 'vitest';
import {
  parseRetainedAcademicIdentityAuditPayload,
  parseRetainedAuthSecurityRecordPayload,
  parseRetainedChatMessageBodyPayload,
  parseRetainedIdentifierPayload,
  parseRetainedMatchHistoryPayload,
  parseRetainedNicknameAuditPayload,
  parseRetainedSeasonProfileHistoryPayload,
} from './payloads.js';

describe('retained vault payload parsers', () => {
  it('target별 retained payload parser는 canonical schema wrapper만 허용한다', () => {
    expect(
      parseRetainedNicknameAuditPayload({
        schemaVersion: 1,
        event: { id: 'event-a', previousNickname: '이전', nextNickname: '다음' },
      }),
    ).toMatchObject({ schemaVersion: 1, event: { id: 'event-a' } });
    expect(
      parseRetainedAcademicIdentityAuditPayload({
        schemaVersion: 1,
        event: {
          id: 'academic-event-a',
          previousCollegeCode: 'CHUNCHEON_ARTS_ENGINEERING',
          nextCollegeCode: 'CHUNCHEON_NURSING',
        },
      }),
    ).toMatchObject({ schemaVersion: 1, event: { id: 'academic-event-a' } });
    expect(
      parseRetainedSeasonProfileHistoryPayload({
        schemaVersion: 1,
        history: { id: 'history-a', participantId: 'participant-a' },
      }),
    ).toMatchObject({ schemaVersion: 1, history: { participantId: 'participant-a' } });
    expect(
      parseRetainedMatchHistoryPayload({
        schemaVersion: 1,
        subjectRole: 'VIEWER',
        entry: { id: 'match-history-a' },
      }),
    ).toMatchObject({ schemaVersion: 1, subjectRole: 'VIEWER' });
    expect(
      parseRetainedAuthSecurityRecordPayload({ schemaVersion: 1, sessions: [{ id: 'session-a' }] }),
    ).toEqual({ schemaVersion: 1, sessions: [{ id: 'session-a' }] });
    expect(
      parseRetainedAuthSecurityRecordPayload({ schemaVersion: 1, events: [{ id: 'event-a' }] }),
    ).toEqual({ schemaVersion: 1, events: [{ id: 'event-a' }] });

    expect(() =>
      parseRetainedNicknameAuditPayload({ schemaVersion: 1, event: { nextNickname: '다음' } }),
    ).toThrow('nickname audit payload invalid');
    expect(() =>
      parseRetainedAcademicIdentityAuditPayload({
        schemaVersion: 1,
        event: { id: 'academic-event-a', previousCollegeCode: 'CHUNCHEON_ARTS_ENGINEERING' },
      }),
    ).toThrow('academic identity audit payload invalid');
    expect(() =>
      parseRetainedSeasonProfileHistoryPayload({ schemaVersion: 1, history: { id: 'history-a' } }),
    ).toThrow('profile history payload invalid');
    expect(() =>
      parseRetainedMatchHistoryPayload({
        schemaVersion: 1,
        subjectRole: 'MESSAGE_SENDER',
        entry: { id: 'match-history-a' },
      }),
    ).toThrow('match history payload invalid');
    for (const payload of [
      { schemaVersion: 1 },
      { schemaVersion: 1, sessions: [], events: [] },
      { schemaVersion: 1, sessions: [{ lastSeenIp: null }] },
      { schemaVersion: 2, events: [{ id: 'event-a' }] },
    ]) {
      expect(() => parseRetainedAuthSecurityRecordPayload(payload)).toThrow(
        'auth security record payload invalid',
      );
    }
  });

  it('닉네임·학업 변경 schemaVersion 2는 사용자 본인 data만 담은 모양만 받는다', () => {
    const nickname = {
      schemaVersion: 2,
      eventId: 'event-a',
      previousNickname: '이전',
      nextNickname: '다음',
      changedAt: '2026-05-01T00:00:00.000Z',
      changedBySubject: true,
    };
    expect(parseRetainedNicknameAuditPayload(nickname)).toEqual(nickname);
    const academic = {
      schemaVersion: 2,
      eventId: 'academic-event-a',
      previousCollegeCode: 'CHUNCHEON_ARTS_ENGINEERING',
      nextCollegeCode: 'CHUNCHEON_NURSING',
      previousBirthYear: 2002,
      nextBirthYear: 2002,
      changedAt: '2026-05-01T00:10:00.000Z',
      changedBySubject: false,
    };
    expect(parseRetainedAcademicIdentityAuditPayload(academic)).toEqual(academic);
    // Extra fields such as an operator id are dropped from the parsed value.
    expect(
      parseRetainedNicknameAuditPayload({
        ...nickname,
        actorId: 'admin-1',
        approvalReference: 'x',
      }),
    ).toEqual(nickname);

    expect(() =>
      parseRetainedNicknameAuditPayload({ ...nickname, changedBySubject: 'yes' }),
    ).toThrow('nickname audit payload invalid');
    expect(() =>
      parseRetainedAcademicIdentityAuditPayload({ ...academic, previousBirthYear: '2002' }),
    ).toThrow('academic identity audit payload invalid');
  });

  it('식별 anchor와 채팅 본문 parser는 schema version 1 모양만 받는다', () => {
    const identifier = {
      schemaVersion: 1,
      originalUserId: 'user-a',
      email: 'A@kangwon.ac.kr',
      emailNormalized: 'a@kangwon.ac.kr',
    };
    expect(parseRetainedIdentifierPayload({ ...identifier, extra: 'x' })).toEqual(identifier);
    expect(() => parseRetainedIdentifierPayload({ ...identifier, schemaVersion: 2 })).toThrow(
      'identifier payload invalid',
    );
    expect(() => parseRetainedIdentifierPayload({ ...identifier, email: null })).toThrow(
      'identifier payload invalid',
    );

    const body = {
      schemaVersion: 1,
      messageId: 'message-a',
      threadId: 'thread-a',
      senderParticipantId: null,
      sentAt: '2026-05-01T00:00:00.000Z',
      body: '원문',
      bodyVersionAtRetention: 1,
      retainedAt: '2026-05-02T00:00:00.000Z',
      tombstoneReason: 'ACCOUNT_DELETION_RETENTION',
      identityLinkReviewedAt: null,
    };
    expect(parseRetainedChatMessageBodyPayload(body)).toEqual(body);
    expect(() =>
      parseRetainedChatMessageBodyPayload({ ...body, bodyVersionAtRetention: '1' }),
    ).toThrow('chat message body payload invalid');
    expect(() => parseRetainedChatMessageBodyPayload({ ...body, senderParticipantId: 3 })).toThrow(
      'chat message body payload invalid',
    );
  });
});
