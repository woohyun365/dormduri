import { describe, expect, it } from 'vitest';
import { seasonParticipantsErrors } from '../errors/season-participants.errors.js';
import {
  currentProfile,
  now,
  participant,
} from '../test-support/season-participants.spec-fixtures.js';
import { toSeasonProfileHistoryCreateData } from './season-registration-history.mapper.js';

describe('season-registration-history.mapper', () => {
  it('registeredAtSnapshot과 registration source를 history create data에 고정한다', () => {
    const data = toSeasonProfileHistoryCreateData(
      participant({
        seasonId: 'season-1',
        profile: currentProfile({
          nicknameSnapshot: '등록닉네임',
          nicknameNormalizedSnapshot: '등록닉네임',
          collegeCode: 'CHUNCHEON_NURSING',
          birthYear: 2001,
        }),
      }) as never,
      now,
    );

    expect(data).toMatchObject({
      participantId: 'participant-1',
      seasonId: 'season-1',
      nicknameSnapshot: '등록닉네임',
      nicknameNormalizedSnapshot: '등록닉네임',
      collegeCode: 'CHUNCHEON_NURSING',
      birthYear: 2001,
      registeredAtSnapshot: now,
      source: 'SEASON_REGISTRATION',
    });
  });

  it('숨긴 소개는 숨긴 시각과 함께 이력에 옮긴다', () => {
    const introHiddenAt = new Date('2026-04-01T00:00:00.000Z');
    const data = toSeasonProfileHistoryCreateData(
      participant({
        profile: currentProfile({ intro: '숨긴 소개 원문', introHiddenAt }),
      }) as never,
      now,
    );

    expect(data).toMatchObject({ intro: '숨긴 소개 원문', introHiddenAt });
  });

  it('profile 없는 participant는 history mapper에서 incomplete error로 닫는다', () => {
    let thrown: unknown;

    try {
      toSeasonProfileHistoryCreateData(participant({ profile: null }) as never, now);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toMatchObject({
      response: seasonParticipantsErrors.registrationSeasonProfileIncomplete().getResponse(),
    });
  });
});
