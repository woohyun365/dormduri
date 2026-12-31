import type { LegalDocumentSection } from '@repo/legal-contract';

// One made-up table for each way a published table reads (ui/model/legalDocument.ts), in the shapes the privacy policy
// has: two columns, sub-processors under their processors, recipients with a contact and a very long value, and a shape
// that stays a table. Tests and stories read it; the companies are not real.

type Table = Extract<LegalDocumentSection, { type: 'table' }>;

const regions = ['북미', '유럽', '중동', '아프리카', '아시아', '오세아니아']
  .map(
    (region) =>
      `${region}: ${[...'가나다라마바사아자차카타'].map((word) => `${word}나라`).join(', ')}.`,
  )
  .join(' ');

export const pairsTable: Table = {
  type: 'table',
  caption: '수집 항목',
  headers: ['구분', '항목'],
  rows: [
    ['필수', '이메일, 비밀번호, 닉네임'],
    ['서비스 이용 중 생기는 정보', '접속 기록, 신고와 문의 내용'],
  ],
};

export const groupsTable: Table = {
  type: 'table',
  caption: '처리업무의 재수탁자',
  headers: ['수탁자', '재수탁자', '맡는 일', '위치', '공개 주소'],
  rows: [
    ['가나 클라우드', '가나 서버', '서버 운영', '대한민국', 'https://example.com/a'],
    ['다라 네트워크', '마바 상담', '고객 지원', '미국', 'https://example.com/b'],
    [
      '다라 네트워크',
      '사아 (Canada) Information Technologies',
      '계정 관리',
      '캐나다',
      'https://example.com/b',
    ],
    ['다라 네트워크', '자차 저장소', '기록 보관', '독일, 일본', 'https://example.com/b'],
  ],
};

export const recordsTable: Table = {
  type: 'table',
  caption: '국외 이전',
  headers: ['이전받는 자와 연락처', '이전 국가와 방법', '이전 항목'],
  rows: [
    [
      'Example, Inc.(1 Example Street, Example City, USA. 개인정보 담당 부서)',
      `네트워크가 있는 나라(주로 북미에 저장). ${regions} 화면을 열 때 전송`,
      '접속 IP',
    ],
    ['Sample LLC', '미국, 오류가 생긴 때 전송', '오류 기록'],
  ],
};

/** One row misses a cell, so no reading of it is safe. */
export const plainTable: Table = {
  type: 'table',
  caption: '칸이 모자란 표',
  headers: ['구분', '내용', '기간'],
  rows: [
    ['첫째', '칸이 다 있는 줄', '1년'],
    ['둘째', '기간 칸이 없는 줄'],
  ],
};

export const tableSamples = [pairsTable, groupsTable, recordsTable, plainTable] as const;
