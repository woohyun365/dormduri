import { seedCollegeReferenceData } from './colleges/seed-college-reference-data.js';
import { seedDormitoryReferenceData } from './dormitories/seed-dormitory-reference-data.js';
import { seedModerationReferenceData } from './moderation/seed-moderation-reference-data.js';

// 운영 reference data 전체(캠퍼스 prerequisite → 생활관 → 단과대 → moderation term). 로컬 `run.js`와 배포 SQL
// 생성(`export-sql.js`)이 같은 함수를 부른다.
export async function seedAllReferenceData(client) {
  const dormitories = await seedDormitoryReferenceData(client);
  const colleges = await seedCollegeReferenceData(client);
  const moderation = await seedModerationReferenceData(client);

  return {
    dormitories: dormitories.dormitories,
    matchingDormitories: dormitories.matchingDormitories,
    colleges: colleges.colleges,
    moderationTerms: moderation.moderationTerms,
    deactivatedModerationTerms: moderation.deactivatedModerationTerms,
  };
}
