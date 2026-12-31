import { describe, expect, it } from 'vitest';
import type { BackofficePermission } from '@repo/shared/backoffice';
import { currentItem, locate, NAVIGATION, visibleNavigation } from './navigation';

// The console menu groups (design guide ③): the items in work groups, hidden by permission. The legal documents group
// shows with either legal permission (the owner role holds both, backoffice-api README §8).

const EVERY: readonly BackofficePermission[] = [
  'admin:faq:edit',
  'admin:faq:publish',
  'admin:account:invite',
  'admin:account:deactivate',
  'admin:access:request',
  'admin:access:approve',
  'admin:audit:read',
  'admin:audit:review',
  'admin:legal:edit',
  'admin:legal:approve',
  'admin:notice:edit',
  'admin:notice:publish',
  'admin:support:read',
];

function shape(groups: ReturnType<typeof visibleNavigation>) {
  return groups.map((group) => ({
    label: group.label,
    items: group.items.map((item) => [item.label, item.href]),
  }));
}

describe('console navigation (design guide ③)', () => {
  it('groups the menu as 홈 · 운영자 관리 · 법적 문서 · 콘텐츠 · 사건 처리 · 감사 · 내 설정 with their labels and paths', () => {
    expect(shape(visibleNavigation(EVERY))).toEqual([
      { label: null, items: [['홈', '/']] },
      {
        label: '운영자 관리',
        items: [
          ['운영자 계정', '/accounts'],
          ['권한 요청', '/access'],
        ],
      },
      {
        label: '법적 문서',
        items: [
          ['문서 판', '/legal'],
          ['초안', '/legal/drafts'],
          ['게시 요청', '/legal/requests'],
        ],
      },
      {
        label: '콘텐츠',
        items: [
          ['공지', '/notices'],
          ['FAQ', '/faq'],
        ],
      },
      { label: '사건 처리', items: [['문의', '/support']] },
      { label: '감사', items: [['감사 기록', '/audit']] },
      { label: '내 설정', items: [['내 보안 설정', '/security']] },
    ]);
    expect(NAVIGATION.flatMap((group) => group.items)).toHaveLength(23);
  });

  it('shows member feedback with its own permission only', () => {
    expect(shape(visibleNavigation(['admin:feedback:read']))).toContainEqual({
      label: '서비스 개선',
      items: [['회원 의견', '/insights/feedback']],
    });
    expect(visibleNavigation(EVERY).map((group) => group.label)).not.toContain('서비스 개선');
    expect(locate('/insights/feedback')).toEqual({ group: '서비스 개선', page: '회원 의견' });
  });

  it('shows the product metrics and the promotion links with the permission to read the metrics only', () => {
    expect(shape(visibleNavigation(['admin:metrics:read']))).toContainEqual({
      label: '서비스 개선',
      items: [
        ['제품 분석', '/insights/metrics'],
        ['홍보 링크', '/insights/links'],
      ],
    });
    // Making a link without reading the metrics opens neither page.
    expect(
      shape(visibleNavigation(['admin:promotion-link:write', 'admin:feedback:read'])),
    ).toContainEqual({ label: '서비스 개선', items: [['회원 의견', '/insights/feedback']] });
    expect(locate('/insights/metrics')).toEqual({ group: '서비스 개선', page: '제품 분석' });
    expect(locate('/insights/links')).toEqual({ group: '서비스 개선', page: '홍보 링크' });
  });

  it('shows the retained data group by its own permissions, the lookup to the officer alone', () => {
    expect(shape(visibleNavigation(['admin:restricted:retained-vault-read']))).toContainEqual({
      label: '보존 정보',
      items: [
        ['대상 찾기', '/retention'],
        ['열람 요청', '/retention/requests'],
      ],
    });
    expect(shape(visibleNavigation(['admin:retention:approve']))).toContainEqual({
      label: '보존 정보',
      items: [
        ['열람 요청', '/retention/requests'],
        ['보존 목록', '/retention/holds'],
      ],
    });
    expect(shape(visibleNavigation(['admin:restricted:retention-hold']))).toContainEqual({
      label: '보존 정보',
      items: [['보존 목록', '/retention/holds']],
    });
    expect(visibleNavigation(EVERY).map((group) => group.label)).not.toContain('보존 정보');
    const officer = visibleNavigation(['admin:restricted:retained-vault-read']);
    expect(currentItem(officer, '/retention')?.label).toBe('대상 찾기');
    expect(currentItem(officer, '/retention/requests?request=x')?.label).toBe('열람 요청');
    expect(locate('/retention/requests')).toEqual({ group: '보존 정보', page: '열람 요청' });
    expect(locate('/retention/holds?view=review')).toEqual({
      group: '보존 정보',
      page: '보존 목록',
    });
  });

  it('shows the content group with either notice permission and hides it without both', () => {
    const content = { label: '콘텐츠', items: [['공지', '/notices']] };
    expect(shape(visibleNavigation(['admin:notice:edit']))).toContainEqual(content);
    expect(shape(visibleNavigation(['admin:notice:publish']))).toContainEqual(content);
    expect(
      visibleNavigation(['admin:legal:edit', 'admin:audit:read']).map((group) => group.label),
    ).not.toContain('콘텐츠');
    // A notice and the new notice page keep the item current.
    expect(currentItem(visibleNavigation(['admin:notice:edit']), '/notices/new')?.label).toBe(
      '공지',
    );
    expect(locate('/notices/0f8fad5b-d9cb-469f-a165-70867728950e')).toEqual({
      group: '콘텐츠',
      page: '공지',
    });
  });

  it('shows the FAQ with either FAQ permission, beside the notices only with theirs', () => {
    const faq = { label: '콘텐츠', items: [['FAQ', '/faq']] };
    expect(shape(visibleNavigation(['admin:faq:edit']))).toContainEqual(faq);
    expect(shape(visibleNavigation(['admin:faq:publish']))).toContainEqual(faq);
    // An article keeps the item current, also with the word id of a first article.
    expect(locate('/faq/support-signup-eligibility')).toEqual({ group: '콘텐츠', page: 'FAQ' });
  });

  it('shows the inquiries with the permission to read them, not with the one to answer alone', () => {
    const cases = { label: '사건 처리', items: [['문의', '/support']] };
    expect(shape(visibleNavigation(['admin:support:read']))).toContainEqual(cases);
    expect(
      visibleNavigation(['admin:support:reply', 'admin:notice:edit']).map((group) => group.label),
    ).not.toContain('사건 처리');
    // One inquiry keeps the item current.
    expect(locate('/support/0f8fad5b-d9cb-469f-a165-70867728950e')).toEqual({
      group: '사건 처리',
      page: '문의',
    });
  });

  it('shows the reports with the permission to read them, not with the one to decide alone', () => {
    const cases = { label: '사건 처리', items: [['신고', '/reports']] };
    expect(shape(visibleNavigation(['admin:report:read']))).toContainEqual(cases);
    expect(
      visibleNavigation(['admin:report:decide', 'admin:notice:edit']).map((group) => group.label),
    ).not.toContain('사건 처리');
    // One report keeps the item current.
    expect(locate('/reports/0f8fad5b-d9cb-469f-a165-70867728950e')).toEqual({
      group: '사건 처리',
      page: '신고',
    });
  });

  it('shows the appeals with the permission to decide them', () => {
    expect(shape(visibleNavigation(['admin:appeal:decide']))).toContainEqual({
      label: '사건 처리',
      items: [['이의', '/appeals']],
    });
    // One appeal keeps the item current.
    expect(locate('/appeals/0f8fad5b-d9cb-469f-a165-70867728950e')).toEqual({
      group: '사건 처리',
      page: '이의',
    });
  });

  it('shows the member pages and the word list pages each by its own permission', () => {
    const cases = (permissions: readonly BackofficePermission[]) =>
      shape(visibleNavigation(permissions)).find((group) => group.label === '사건 처리')?.items;
    expect(cases(['admin:user:read'])).toEqual([
      ['회원 찾기', '/users'],
      ['인증 사건', '/users/auth-events'],
    ]);
    expect(cases(['admin:moderation:term-write'])).toEqual([['금칙어 사전', '/moderation/terms']]);
    expect(cases(['admin:moderation:nickname-review'])).toEqual([
      ['닉네임 검토', '/moderation/nickname-reviews'],
    ]);
    // Ending a member's sessions is a button on the member, not a page.
    expect(cases(['admin:user:session-end'])).toBeUndefined();
    // One member keeps the lookup current, and the events are a page of their own.
    const reader = visibleNavigation(['admin:user:read']);
    expect(currentItem(reader, '/users/0f8fad5b-d9cb-469f-a165-70867728950e')?.label).toBe(
      '회원 찾기',
    );
    expect(currentItem(reader, '/users/auth-events?days=90')?.label).toBe('인증 사건');
  });

  it('shows the legal documents group with either legal permission and hides it without both', () => {
    const legal = {
      label: '법적 문서',
      items: [
        ['문서 판', '/legal'],
        ['초안', '/legal/drafts'],
        ['게시 요청', '/legal/requests'],
      ],
    };
    expect(shape(visibleNavigation(['admin:legal:edit']))).toContainEqual(legal);
    expect(shape(visibleNavigation(['admin:legal:approve']))).toContainEqual(legal);
    expect(
      visibleNavigation(['admin:audit:read', 'admin:access:request']).map((group) => group.label),
    ).not.toContain('법적 문서');
  });

  it("marks a legal page's menu item for its sub pages, and only on a path segment", () => {
    const groups = visibleNavigation(EVERY);
    const DRAFT = '/legal/drafts/0f8fad5b-d9cb-469f-a165-70867728950e';
    expect(currentItem(groups, '/legal')?.label).toBe('문서 판');
    expect(currentItem(groups, '/legal/versions/privacy-2026-06-22')?.label).toBe('문서 판');
    expect(currentItem(groups, '/legal/drafts?status=EDITING')?.label).toBe('초안');
    expect(currentItem(groups, DRAFT)?.label).toBe('초안');
    expect(currentItem(groups, '/legal/requests?request=x')?.label).toBe('게시 요청');
    expect(currentItem(groups, '/legalese')).toBeNull();
    expect(currentItem(groups, '/accounts/x')?.label).toBe('운영자 계정');
    expect(locate(DRAFT)).toEqual({ group: '법적 문서', page: '초안' });
    expect(locate('/legal/versions/privacy-2026-06-22')).toEqual({
      group: '법적 문서',
      page: '문서 판',
    });
    // The home is only the root, never a prefix of every path.
    expect(locate('/missing')).toBeNull();
  });

  it('hides an item without its permission and drops a group left empty', () => {
    const requester = visibleNavigation(['admin:access:request']);
    expect(shape(requester)).toEqual([
      { label: null, items: [['홈', '/']] },
      { label: '운영자 관리', items: [['권한 요청', '/access']] },
      { label: '내 설정', items: [['내 보안 설정', '/security']] },
    ]);
    expect(requester.flatMap((group) => group.items.map((item) => item.label))).not.toContain(
      '운영자 계정',
    );
    expect(requester.map((group) => group.label)).not.toContain('감사');
    // Either access permission shows the requests; neither hides them.
    expect(shape(visibleNavigation(['admin:access:approve']))[1]).toEqual({
      label: '운영자 관리',
      items: [['권한 요청', '/access']],
    });
    expect(shape(visibleNavigation([]))).toEqual([
      { label: null, items: [['홈', '/']] },
      { label: '내 설정', items: [['내 보안 설정', '/security']] },
    ]);
  });

  it('marks the current item by path', () => {
    const groups = visibleNavigation(EVERY);
    expect(currentItem(groups, '/')?.label).toBe('홈');
    expect(currentItem(groups, '/access')?.label).toBe('권한 요청');
    expect(currentItem(groups, '/access?status=APPROVED')?.label).toBe('권한 요청');
    expect(currentItem(groups, '/security')?.label).toBe('내 보안 설정');
    expect(currentItem(groups, '/missing')).toBeNull();
    // A hidden item is not current, but the top bar still says where the page is.
    const requester = visibleNavigation(['admin:access:request']);
    expect(currentItem(requester, '/audit')).toBeNull();
    expect(locate('/audit')).toEqual({ group: '감사', page: '감사 기록' });
    expect(locate('/')).toEqual({ group: null, page: '홈' });
    expect(locate('/missing')).toBeNull();
  });
});
