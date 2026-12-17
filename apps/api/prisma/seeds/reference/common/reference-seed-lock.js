// 로컬 seed(node-postgres)와 배포 seed SQL(migrate image `reference` 단계)이 같은 advisory lock으로 직렬화한다.
export const REFERENCE_SEED_LOCK_KEY = 'dormduri:reference-seed:v1';
