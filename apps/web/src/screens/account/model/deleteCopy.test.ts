import { describe, expect, it } from 'vitest';
import { withdrawalCopy } from '@/screens/safety';
import { informalSentences } from '@/screens/ui/test-support/userCopyChecks';
import { deleteCopy, deleteResultCopy } from './deleteCopy';

// A member in the current season cannot leave (409). Withdrawing from the season is the way out only while the season
// allows it: not after the matching (SEASON_POST_MATCH) and not with a confirmed roommate
// (docs/policies/season-participation.md, '시즌 참여 철회 / 재등록 / 계정 삭제와의 분리'). The notice must not send every
// such member to withdraw: it names the case where withdrawing is not possible and the end of the season.
describe('the season notice of leaving the service', () => {
  it('tells a member who cannot withdraw to leave after the season', () => {
    const { detail } = deleteCopy.seasonBlocked;

    expect(detail).toMatch(/철회할 수 없/);
    expect(detail).toMatch(/시즌이 끝난 뒤/);
  });
});

describe('the notices of leaving the service', () => {
  // A restricted member leaves by asking the operators on another screen (/restricted/withdrawal).
  it('say the same on signing up again to a restricted member', () => {
    expect(withdrawalCopy.facts.rejoin).toBe(deleteCopy.facts.rejoin);
  });

  it('are formal', () => {
    const { factsTitle, facts, seasonBlocked, confirm, done } = deleteCopy;

    expect(
      informalSentences([
        factsTitle,
        facts,
        seasonBlocked.detail,
        confirm.detail,
        done.title,
        done.description,
        done.facts,
      ]),
    ).toEqual([]);
    // The question before leaving asks in the same ending.
    expect(confirm.title).toMatch(/니까\?$/);
  });

  // What stands over the button is titled as every such title is: informal, with no full stop.
  it('title why the button did not work in the informal ending', () => {
    for (const { title } of [deleteCopy.seasonBlocked, ...Object.values(deleteResultCopy)]) {
      expect(title).toMatch(/어요$/);
    }
  });
});
