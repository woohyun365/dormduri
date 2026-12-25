import { describe, expect, it } from 'vitest';
import { seedActiveLegalDocument } from '@/legal/test-support/legal-seed-documents';
import { informalSentences } from '@/screens/ui/test-support/userCopyChecks';
import { signupConsentCopy } from './signupCopy';

const { sections } = seedActiveLegalDocument('PERSONAL_DATA_COLLECTION_USE_CONSENT');
const { collectionSummary } = signupConsentCopy;

const under = (title: string) => {
  const start = sections.findIndex(
    (section) => section.type === 'heading' && section.text.includes(title),
  );
  const end = sections.findIndex((section, at) => at > start && section.type === 'heading');
  return JSON.stringify(sections.slice(start + 1, end === -1 ? undefined : end));
};

// The collection item says in one sentence what the law asks to tell at consent (Personal Information Protection Act
// 15(2)); the member agrees to the document. Each claim of the sentence stands beside the words of the document it
// comes from, so a new version of the document that says otherwise fails here first.
describe('the collection sentence against the active consent document', () => {
  it.each([
    { claim: '가입·매칭·신고 처리', title: '목적', words: ['회원가입', '매칭 요청', '신고 접수'] },
    { claim: '이메일·학교 정보·프로필', title: '항목', words: ['이메일', '캠퍼스', '시즌 프로필'] },
    { claim: '탈퇴 때까지', title: '기간', words: ['회원 탈퇴'] },
    { claim: '동의하지 않을 수 있지만', title: '거부권', words: ['동의하지 않을 권리가 있'] },
    { claim: '가입할 수 없습니다', title: '거부권', words: ['회원가입'] },
  ])('"$claim" is what the document says of $title', ({ claim, title, words }) => {
    expect(collectionSummary).toContain(claim);
    for (const word of words) expect(under(title)).toContain(word);
  });
});

describe('the notices of the consent step', () => {
  it('are formal', () => {
    expect(informalSentences([signupConsentCopy.age, collectionSummary])).toEqual([]);
  });
});
