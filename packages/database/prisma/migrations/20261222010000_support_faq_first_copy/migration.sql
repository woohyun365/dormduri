-- The first FAQ copy (docs/policies/support-communication.md FAQ policy): eleven articles in the support center, the first
-- five of them on the landing page too. The database is the only source of the FAQ from here on. A row that is already
-- there stays as it is.

INSERT INTO "SupportFaqArticle" ("id", "category", "question", "answer", "published", "sortOrder") VALUES
('support-signup-eligibility', 'ACCOUNT', '누가 가입할 수 있나요?', E'학교 이메일로 인증한 재학생이면 가입할 수 있어요.\n가입은 1년 내내 할 수 있어요.', true, 10),
('support-candidates-after-signup', 'SEASON', '가입하면 바로 후보를 볼 수 있나요?', E'같은 기숙사 후보는 시즌 중에 볼 수 있어요.\n시즌 등록하면 자세한 프로필 정보와 대화가 열려요.', true, 20),
('support-matching-decision', 'MATCHING', '매칭은 어떻게 정해지나요?', E'같은 기숙사 후보에게 매칭을 신청하고 상대가 수락하면 매칭돼요.\n매칭 신청은 시즌 매칭 기간에 열려요.', true, 30),
('support-compatibility-score', 'MATCHING', '생활패턴 적합도가 높으면 잘 맞는 건가요?', E'적합도는 내가 바라는 조건과 상대의 생활패턴을 항목별로 비교한 점수예요.\n서비스를 운영하며 비교 기준을 계속 다듬어 가요.', true, 40),
('support-season-registration-each-season', 'SEASON', '다음 시즌에도 다시 등록해야 하나요?', E'네. 시즌 등록은 시즌마다 새로 해요.\n지난 시즌 프로필은 다음 시즌으로 넘어가지 않아요.', true, 50),
('support-service-boundary-independent-service', 'OTHER', '돔두리는 학교 공식 서비스인가요?', E'아니요. 학교와 따로 운영하는 독립 서비스예요.\n학교 시스템과 연결되지 않고, 회원이 직접 입력한 정보로 룸메이트 찾기를 도와요.', true, 60),
('support-room-selection-not-guaranteed', 'MATCHING', '호실 선택이나 기숙사 배정을 보장하나요?', E'보장하지 않아요. 돔두리는 생활패턴과 조건을 비교해 룸메이트 찾기를 도와요.\n호실 선택과 기숙사 배정은 학교 시스템에서 직접 해야 해요.', true, 70),
('support-lifestyle-survey-disclaimer', 'MATCHING', '생활패턴 설문은 학교 규정과 관련이 있나요?', E'아니요. 서로 잘 맞는지 비교하는 참고 자료예요.\n학교 기숙사 규정이 허용하는 행동을 뜻하거나 학교의 판단을 대신하지 않아요.', true, 80),
('support-season-capability-boundary', 'SEASON', '시즌에 따라 어떤 기능이 달라지나요?', E'시즌 단계에 따라 프로필 작성, 후보 찾기, 매칭 신청, 결과 확인이 열리고 닫혀요.\n매칭 신청은 시즌 매칭 기간에 열려요.', true, 90),
('support-profile-privacy-warning', 'REPORT_OR_BLOCK', '프로필에 연락처나 민감한 정보를 적어도 되나요?', E'권하지 않아요. 연락처, SNS, 건강, 장애 여부 같은 정보는 프로필과 자기소개에 적지 말아 주세요.\n필요하면 매칭이 확정된 뒤 직접 판단해 알려 주세요.', true, 100),
('support-channel-guidance', 'OTHER', '여기에 없는 내용은 어떻게 문의하나요?', E'로그인한 뒤 고객센터에서 문의를 남겨 주세요.\n계정, 시즌 참여, 신고, 이의 신청처럼 본인 상황을 확인해야 하는 일은 문의로 도와드려요.', true, 110)
ON CONFLICT DO NOTHING;

INSERT INTO "SupportFaqPlacement" ("id", "articleId", "surface", "sortOrder") VALUES
(gen_random_uuid()::text, 'support-signup-eligibility', 'SUPPORT_CENTER', 10),
(gen_random_uuid()::text, 'support-signup-eligibility', 'LANDING', 10),
(gen_random_uuid()::text, 'support-candidates-after-signup', 'SUPPORT_CENTER', 20),
(gen_random_uuid()::text, 'support-candidates-after-signup', 'LANDING', 20),
(gen_random_uuid()::text, 'support-matching-decision', 'SUPPORT_CENTER', 30),
(gen_random_uuid()::text, 'support-matching-decision', 'LANDING', 30),
(gen_random_uuid()::text, 'support-compatibility-score', 'SUPPORT_CENTER', 40),
(gen_random_uuid()::text, 'support-compatibility-score', 'LANDING', 40),
(gen_random_uuid()::text, 'support-season-registration-each-season', 'SUPPORT_CENTER', 50),
(gen_random_uuid()::text, 'support-season-registration-each-season', 'LANDING', 50),
(gen_random_uuid()::text, 'support-service-boundary-independent-service', 'SUPPORT_CENTER', 60),
(gen_random_uuid()::text, 'support-room-selection-not-guaranteed', 'SUPPORT_CENTER', 70),
(gen_random_uuid()::text, 'support-lifestyle-survey-disclaimer', 'SUPPORT_CENTER', 80),
(gen_random_uuid()::text, 'support-season-capability-boundary', 'SUPPORT_CENTER', 90),
(gen_random_uuid()::text, 'support-profile-privacy-warning', 'SUPPORT_CENTER', 100),
(gen_random_uuid()::text, 'support-channel-guidance', 'SUPPORT_CENTER', 110)
ON CONFLICT DO NOTHING;
