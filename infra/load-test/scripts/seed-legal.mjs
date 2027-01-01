// API image 안에서 도는 한 번짜리 명령(reference-host.sh database). 저장소의 법적 문서 seed를 참조 환경 DB에 넣는다. 운영은 이
// seed를 쓰지 않는다. 연결 URL은 mount한 파일에서만 읽고 출력하지 않는다.
import { readFileSync } from 'node:fs';

import pg from 'pg';

const SEED = '/app/prisma/seed-data/reference/';
/** seed의 처리방침에는 이용 통계가 없어 API가 방문 신호를 세지 않는다. 이용 통계가 든 개정 초안을 시행 중인 판으로 더한다. */
const COUNTING_POLICY = 'privacy-policy-sixth-revision.draft.json';

const { LEGAL_DOCUMENT_VERSION_SEED_ROWS, seedLegalDocuments } = await import(
  `${SEED}seed-legal-documents.js`
);
const { proposedEffectiveDate, ...draft } = JSON.parse(
  readFileSync(`${SEED}legal/${COUNTING_POLICY}`, 'utf8'),
);
// seed 함수는 이 목록을 차례로 넣는다.
LEGAL_DOCUMENT_VERSION_SEED_ROWS.push({
  ...draft,
  id: `load-test-privacy-policy-${proposedEffectiveDate}`,
  version: `privacy-${proposedEffectiveDate}`,
  effectiveDate: proposedEffectiveDate,
  appliesUntil: null,
});
const client = new pg.Client({ connectionString: readFileSync('/run/seed-url', 'utf8').trim() });
await client.connect();
try {
  await seedLegalDocuments(client);
} finally {
  await client.end();
}
