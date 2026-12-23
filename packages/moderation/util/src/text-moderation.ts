export type PublicTextSurface = 'nickname' | 'intro' | 'matchRequestNote';
export type ModerationMatchMode = 'EXACT' | 'INCLUDES' | 'PREFIX';

export interface ModerationTermEntry {
  term: string;
  normalizedTerm: string;
  matchMode: ModerationMatchMode;
}

/** The active terms of one surface, by category: blocked text and nicknames no member may hold. */
export interface ModerationTermsByCategory<Term extends ModerationTermEntry = ModerationTermEntry> {
  blocked: Term[];
  reserved: Term[];
}

/**
 * `allowReservedTerms` skips only the reserved nickname terms (RESERVED_NICKNAME) and keeps the blocked text check:
 * a synthetic account's nickname carries a reserved word so that no member can hold it (profile-model).
 */
export interface NicknamePolicyOptions {
  allowReservedTerms?: boolean;
}

export function getErrorMessage(surface: PublicTextSurface): string {
  switch (surface) {
    case 'nickname':
      return '닉네임에 사용할 수 없는 단어가 포함되어 있어요.';
    case 'intro':
      return '자기소개에 사용할 수 없는 표현이 포함되어 있습니다.';
    case 'matchRequestNote':
      return '매칭 신청 메시지에 사용할 수 없는 표현이 포함되어 있습니다.';
  }
}

export function normalizeForModeration(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}_]+/gu, '');
}

function getModerationMatchCandidates(normalizedValue: string): string[] {
  const digitInsertionCollapsed = normalizedValue.replace(
    /(\p{Script=Hangul})\d+(?=\p{Script=Hangul})/gu,
    '$1',
  );

  return digitInsertionCollapsed === normalizedValue
    ? [normalizedValue]
    : [normalizedValue, digitInsertionCollapsed];
}

export function matchesModerationTerm(normalizedValue: string, term: ModerationTermEntry): boolean {
  return matchesAnyCandidate(getModerationMatchCandidates(normalizedValue), term);
}

/** The error message of a nickname sign-up and a member's own change refuse, or null. */
export function getNicknamePolicyError(
  nickname: string,
  terms: ModerationTermsByCategory,
  options: NicknamePolicyOptions = {},
): string | null {
  if (!nickname.trim()) {
    return '닉네임을 입력해주세요.';
  }
  return matchesAnyNicknameTerm(nickname, terms, options) ? getErrorMessage('nickname') : null;
}

/** The terms a nickname matches: the same judgement as {@link getNicknamePolicyError}, naming what matched. */
export function findNicknameTerms<Term extends ModerationTermEntry>(
  nickname: string,
  terms: ModerationTermsByCategory<Term>,
  options: NicknamePolicyOptions = {},
): Term[] {
  const candidates = getModerationMatchCandidates(normalizeForModeration(nickname));
  return nicknameTermLists(terms, options).flatMap((list) =>
    list.filter((term) => matchesAnyCandidate(candidates, term)),
  );
}

/** The error message of a public text (an intro, a match request note) that holds a blocked term, or null. */
export function getPublicTextError(
  value: string,
  surface: PublicTextSurface,
  terms: Pick<ModerationTermsByCategory, 'blocked'>,
): string | null {
  if (!value.trim()) {
    return null;
  }
  const candidates = getModerationMatchCandidates(normalizeForModeration(value));
  return terms.blocked.some((term) => matchesAnyCandidate(candidates, term))
    ? getErrorMessage(surface)
    : null;
}

function matchesAnyNicknameTerm(
  nickname: string,
  terms: ModerationTermsByCategory,
  options: NicknamePolicyOptions,
): boolean {
  const candidates = getModerationMatchCandidates(normalizeForModeration(nickname));
  return nicknameTermLists(terms, options).some((list) =>
    list.some((term) => matchesAnyCandidate(candidates, term)),
  );
}

function nicknameTermLists<Term extends ModerationTermEntry>(
  terms: ModerationTermsByCategory<Term>,
  options: NicknamePolicyOptions,
): Term[][] {
  return options.allowReservedTerms ? [terms.blocked] : [terms.reserved, terms.blocked];
}

function matchesAnyCandidate(candidates: string[], term: ModerationTermEntry): boolean {
  return candidates.some((candidate) => {
    if (term.matchMode === 'EXACT') {
      return candidate === term.normalizedTerm;
    }
    if (term.matchMode === 'PREFIX') {
      return candidate.startsWith(term.normalizedTerm);
    }

    return candidate.includes(term.normalizedTerm);
  });
}
