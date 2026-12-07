#!/usr/bin/env node
// 공개 기록(workflow log·run 요약·Release 본문·attestation 내용을 내려받은 text)과 계획 증거에 D-WB7 기록 금지 값이 있는지 본다.
// 종류마다 pattern 하나를 두고, 걸린 값은 출력하지 않고 종류·파일·줄만 적는다.
// 허용 값(image digest, document 해시 같은 접두 없는 sha256 hex, commit SHA, workflow run·job URL, image·git 배포 tag(web·api·backoffice),
// timestamp, GitHub runner 임시 경로(regexp escape 형태 포함)·worker UUID·service container network·container 이름의 runner hex,
// Claude native helper가 찍는 문맥의 native task id, script 원문의 registry host template, 열두 자리 0 접두의 Prisma 기준
// migration 이름)은 먼저 지운 뒤 검사한다. 그래서
// run·job URL의 긴 숫자 ID와 digest 안의 숫자열은 account ID로 걸리지 않는다. GitHub 소유자·저장소 숫자 ID는 종류가 아니다
// (숫자만으로는 다른 값과 구분할 수 없어 template placeholder test와 리뷰가 지킨다).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FORBIDDEN_KINDS = Object.freeze([
  ['AWS account ID', /(?<![0-9])[0-9]{12}(?![0-9])/u],
  ['ARN', /\barn:aws[a-z-]*:/u],
  // IAM role·user·access key의 unique ID. 앞부분이 account ID를 담는다(role ID는 configure-aws-credentials가 찍는다).
  ['AWS unique ID', /\b(?:AROA|AIDA|AKIA|ASIA|AGPA|ANPA|ANVA|AIPA|APKA|ABIA|ACCA)[A-Z2-7]{16,}\b/u],
  ['registry host', /\.dkr\.ecr\./u],
  ['managed node or instance ID', /\b(?:mi-[0-9a-f]{17}|i-[0-9a-f]{8}(?:[0-9a-f]{9})?)\b/u],
  [
    'IPv4 address',
    /(?<![0-9.])(?!(?:127\.0\.0\.1|0\.0\.0\.0)(?![0-9.]))(?:(?:25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])(?![0-9.])/u,
  ],
  ['email address', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/u],
  ['ACME account URI', /\/acme\/acct\//u],
  ['activation ID', /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/iu],
]);

// 지우고 검사하는 허용 값. 순서대로 지운다(긴 것 먼저). 셋째 칸이 있으면 지운 자리에 그 치환 값을 남긴다.
export const ALLOWED_VALUES = Object.freeze([
  [
    'GitHub run or job URL',
    /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/[0-9]+(?:\/(?:job|attempts)\/[0-9]+)*/gu,
  ],
  ['image digest', /\bsha256:[0-9a-f]{64}\b/gu],
  ['sha256 hex hash', /\b[0-9a-f]{64}\b/gu],
  ['commit SHA', /\b[0-9a-f]{40}\b/gu],
  ['image deploy tag', /\bdeploy-[0-9]{8}T[0-9]{4}-[0-9]+\b/gu],
  // Release tag of each stage(release-record.mjs STAGES: web-cd, api-cd, backoffice-cd).
  ['git deploy tag', /\bdeploy-(?:web|api|backoffice)-[0-9]{8}-[0-9]+\b/gu],
  ['timestamp', /\b[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?Z\b/gu],
  // CD build가 Prisma client를 만들 때 찍는 기준 migration 디렉터리(packages/database/prisma/migrations/000000000000_initial_baseline).
  // 열두 자리가 모두 0인 접두만 지운다. 다른 열두 자리 뒤의 이름은 account ID로 그대로 걸린다. 이름은 영문 소문자와 `_`만 받아
  // 이름 뒤에 붙은 숫자(12자리 값)를 함께 지우지 않는다.
  ['Prisma baseline migration name', /\b0{12}_[a-z][a-z_]*\b/gu],
  // GitHub runner가 job마다 새로 만드는 임시 경로·worker UUID. activation ID와 형식이 같아 이 경로·문맥에 든 UUID만 지운다.
  [
    'GitHub runner temp path',
    /(?:\/home\/runner\/work\/_temp|\/github\/runner_temp)\/(?:git-credentials-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gu,
  ],
  // actions/checkout은 credential 정리(`git config --unset`)의 값 인자를 regexp escape(영문·숫자·_ 밖 문자 앞에 \)해 찍는다.
  // escape된 UUID는 activation ID로는 안 걸리지만 숫자만인 마지막 부분이 account ID로 걸리므로 같은 경로만 지운다.
  [
    'GitHub runner temp path (regexp-escaped)',
    /(?:\\\/home\\\/runner\\\/work\\\/_temp|\\\/github\\\/runner_temp)\\\/(?:git\\-credentials\\-)?[0-9a-f]{8}\\-[0-9a-f]{4}\\-[0-9a-f]{4}\\-[0-9a-f]{4}\\-[0-9a-f]{12}\b/gu,
  ],
  [
    'GitHub runner worker ID',
    /\bWorker ID: \{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}/gu,
  ],
  // Claude native helper(scripts/agents/claude/native-session.mjs)가 crypto.randomUUID()로 만드는 native task id. activation ID와
  // 형식이 같아 helper가 찍는 문맥(소문자 UUID)에 든 것만 지운다(#1136): quote-check·settle 출력과 리뷰 처분 기록·review-run의
  // `"taskId"` field, 처분 기록 finding·미판정 id `<id>#<n>`·`<id>#u<n>`, reviewer prompt 끝 표지 `KNU_NATIVE_TASK:<id>:`, review-run
  // 보드 줄 `| review-open | <id>[,<id>] |`, task 디렉터리 `claude-native/<id>`, helper 인자 `--task <id>`, review-packet-open text 출력
  // 줄 끝 `\tbasis <id>`. 문맥 밖 같은 UUID는 그대로 걸린다. id 번호 뒤에 글자나 `.`·`@` 다음 글자가 붙으면 문맥이 아니다(붙은 값을 지우지 않음).
  ['native task id field', /"taskId"\s*:\s*"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"/gu],
  [
    'native task finding or unjudged id',
    /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}#u?(?:0|[1-9][0-9]{0,3})(?!\w|[.@]\w)/gu,
  ],
  ['native task prompt marker', /KNU_NATIVE_TASK:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}:/gu],
  [
    'native task review board line',
    /\| review-open \| [0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:,[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})* \|/gu,
  ],
  ['native task directory', /\bclaude-native\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gu],
  ['native task argument', /--task [0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gu],
  ['native task packet basis', /\tbasis [0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/gu],
  // GitHub runner가 job마다 만드는 service container network(`github_network_<hex 32>`)와 service container 이름
  // (`<hex 32>_<영문·숫자만 남긴 image 이름(digest 포함)>_<hex 6>`). hex 안 숫자 12개가 account ID로 걸리므로 runner hex와 image
  // digest만 지우고 image 이름은 남겨 검사한다(private registry image 이름 안의 account ID는 그대로 걸린다).
  ['GitHub runner network name', /\bgithub_network_[0-9a-f]{32}\b/gu],
  [
    'GitHub runner service container name',
    /\b[0-9a-f]{32}_([A-Za-z0-9]+?)(?:sha256[0-9a-f]{64})?_[0-9a-f]{6}\b/gu,
    ' $1 ',
  ],
  // workflow script 원문의 registry host template(account와 Region이 shell 변수). 값이 든 host는 그대로 걸린다.
  [
    'registry host template',
    /\$\{?[A-Za-z_]+\}?\.dkr\.ecr\.\$\{?[A-Za-z_]+\}?\.amazonaws\.com\b/gu,
  ],
]);

export function scanText(text, source = 'input') {
  const findings = [];
  text.split('\n').forEach((line, index) => {
    let cleaned = line;
    for (const [, pattern, replacement = ' '] of ALLOWED_VALUES)
      cleaned = cleaned.replace(pattern, replacement);
    for (const [kind, pattern] of FORBIDDEN_KINDS) {
      if (pattern.test(cleaned)) findings.push({ kind, source, line: index + 1 });
    }
  });
  return findings;
}

const isDirectExecution = () =>
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution()) {
  const files = process.argv.slice(2);
  const inputs = files.length
    ? files.map((file) => [file, readFileSync(file, 'utf8')])
    : [['stdin', readFileSync(0, 'utf8')]];
  const findings = inputs.flatMap(([source, text]) => scanText(text, source));
  for (const finding of findings)
    console.error(`${finding.kind}: ${finding.source}:${finding.line}`);
  console.log(`public record scan: ${inputs.length} inputs, ${findings.length} findings`);
  process.exit(findings.length ? 1 : 0);
}
