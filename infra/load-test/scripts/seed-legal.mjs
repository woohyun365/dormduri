// API image 안에서 도는 한 번짜리 명령(reference-host.sh database). 저장소의 법적 문서 seed를 참조 환경 DB에 넣는다. 운영은 이
// seed를 쓰지 않는다. 연결 URL은 mount한 파일에서만 읽고 출력하지 않는다.
import { readFileSync } from 'node:fs';

import pg from 'pg';

const { seedLegalDocuments } =
  await import('/app/prisma/seed-data/reference/seed-legal-documents.js');
const client = new pg.Client({ connectionString: readFileSync('/run/seed-url', 'utf8').trim() });
await client.connect();
try {
  await seedLegalDocuments(client);
} finally {
  await client.end();
}
