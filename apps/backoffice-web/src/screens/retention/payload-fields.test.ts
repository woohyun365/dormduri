import { describe, expect, it } from 'vitest';
import { chatDisclosure, everyKindDisclosure } from '@/ui/__stories__/retention-fixtures';
import { payloadGroups } from './payload-fields';

const lines = (group: ReturnType<typeof payloadGroups>[number]) =>
  group.fields.map(({ label, value }) => `${label}: ${value}`);

describe('payloadGroups', () => {
  it('reads a chat message first by its time and words, with every field after them', () => {
    const [group] = payloadGroups('CHAT_MESSAGE_BODY', chatDisclosure.vaultObjects[1]!.payload);
    expect(group!.title).toBeNull();
    expect(lines(group!).slice(0, 2)).toEqual([
      '보낸 시각: 2026-11-10 21:16:40 KST',
      '메시지: 네, 그럼 내일 다시 이야기해요.',
    ]);
    expect(group!.fields.map((field) => field.label)).not.toContain('schemaVersion');
    expect(lines(group!)).toContain('보관 사유: 회원 탈퇴');
    expect(lines(group!)).toContain('식별 연결 검토 시각: —');
  });

  it('keeps a message that looks like a time as written', () => {
    const [group] = payloadGroups('CHAT_MESSAGE_BODY', { schemaVersion: 1, body: '2026-11-10' });
    expect(lines(group!)).toEqual(['메시지: 2026-11-10']);
  });

  it('opens the wrapper of a row and shows a field without a name under its own key', () => {
    const [group] = payloadGroups('MATCH_HISTORY_ENTRY', {
      schemaVersion: 1,
      subjectRole: 'COUNTERPART',
      entry: {
        id: 'entry-1',
        matchScore: 81,
        viewerRequested: false,
        viewerParticipant: { id: 'participant-1', userId: 'user-1' },
        newColumn: ['a', 1],
      },
    });
    expect(lines(group!)).toEqual([
      '이 기록에서 탈퇴 회원: 상대',
      '궁합 점수: 81',
      '기록 주인이 요청함: 아니요',
      '기록 주인 회원 id: user-1',
      '기록 id: entry-1',
      'viewerParticipant.id: participant-1',
      'newColumn: ["a",1]',
    ]);
  });

  it('gives one group to every row of a list', () => {
    const record = everyKindDisclosure.vaultObjects.find(
      (object) => object.target === 'AUTH_SECURITY_RECORD',
    )!;
    const groups = payloadGroups('AUTH_SECURITY_RECORD', record.payload);
    expect(groups.map((group) => group.title)).toEqual(['접속 1', '접속 2']);
    expect(lines(groups[1]!)).toContain('끝낸 시각: —');
    expect(
      payloadGroups('AUTH_SECURITY_RECORD', { schemaVersion: 1, events: [{ id: 'e', type: 'X' }] }),
    ).toEqual([
      {
        title: '보안 기록 1',
        fields: [
          { label: '종류', value: 'X' },
          { label: '기록 id', value: 'e' },
        ],
      },
    ]);
  });

  it('leaves out nothing beside a list', () => {
    const groups = payloadGroups('AUTH_SECURITY_RECORD', {
      schemaVersion: 1,
      sessions: [{ id: 's' }],
      events: [{ id: 'e' }],
      other: 'x',
    });
    expect(groups.map((group) => [group.title, lines(group)])).toEqual([
      ['접속 1', ['기록 id: s']],
      ['보안 기록 1', ['기록 id: e']],
      ['그 밖의 값', ['other: x']],
    ]);
    expect(payloadGroups('AUTH_SECURITY_RECORD', { schemaVersion: 1, sessions: [] })).toEqual([]);
  });
});
