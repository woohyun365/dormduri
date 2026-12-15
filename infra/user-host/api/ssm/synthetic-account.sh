#!/usr/bin/env bash
# dormduri-api-synthetic-account 본문(합성 계정 만들기·비밀번호 회전, auth e2e verification D-AEV5·카탈로그 VP-28). Owner가 자기
# 관리 권한으로 SSM Run Command를 보낸다(배포 role은 이 document를 보낼 수 없다, infra/aws/scripts/policy-templates.mjs).
# infra/user-host/scripts/ssm-document.mjs가 이 파일과 ../../ssm/lib.sh로 dormduri-api-synthetic-account.json을 만든다.
# 파라미터는 interpolationType ENV_VAR로 SSM_action·SSM_slot·SSM_email·SSM_passwordHash 환경 변수로만 받고(document의
# allowedValues·allowedPattern이 먼저 거른다) one-off 인자로만 넘긴다. 비밀번호 원문은 받지 않는다(Owner PC의 CLI hash만).
# 지금 API 기록(`current`)의 image·compose 조각·runtime secret release로 `synthetic-account` one-off를 실행한다. 표준 출력(SSM
# 결과)에는 RESULT 줄과 CLI event 줄(slot만)만 쓰고 메일 주소·hash를 쓰지 않는다. one-off는 container log를 남기지 않고(compose의
# log driver none) CLI 오류 줄은 root 전용 host log에만 간다.
# 종료 코드: 0 성공, 1 실패, 2 입력·상태 거부(command 거부 포함, RESULT 줄의 reason), 64 앱 입력 거부, 75 host lock.
set -euo pipefail
umask 022
export HOME=/root
export AWS_SHARED_CREDENTIALS_FILE=/root/.aws/credentials
export AWS_REGION=ap-northeast-2
export AWS_DEFAULT_REGION=ap-northeast-2
export PATH=/snap/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

base=/opt/dormduri
state=${base}/state
log=${state}/synthetic-account.log
project=dormduri-web
document_name=dormduri-api-synthetic-account
document_source=__DOCUMENT_SOURCE_SHA256__

action=${SSM_action:-}
slot=${SSM_slot:-}
email=${SSM_email:-}
password_hash=${SSM_passwordHash:-}
email_re='^success\+[a-z0-9-]{20,32}@simulator\.amazonses\.com$'
hash_re='^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$'
case "${action}:${slot}" in
  create:web-smoke | create:api-smoke | create:cron | create:owner-check | reset-password:none) ;;
  *)
    echo "RESULT=rejected reason=action"
    exit 2
    ;;
esac
if ! [[ ${email} =~ ${email_re} && ${password_hash} =~ ${hash_re} ]]; then
  echo "RESULT=rejected reason=input"
  exit 2
fi

# host lock: 배포 document와 같은 lock이라 배포 중에는 돌지 않는다.
install -d -m 0700 "${state}"
exec 9>"${state}/lock"
if ! flock -n 9; then
  echo "RESULT=locked action=${action}"
  exit 75
fi

#__USER_HOST_LIB__

rotate_log
say "START action=${action} slot=${slot} documentSource=${document_source}"
[ -f "${api_state}/current" ] || fail no-api-current 2
registry_init
use_api_record "${api_state}/current" || fail api-record 2
[ -n "${api_fragment}" ] || fail api-record 2
web_fragment=''

if [ "${action}" = create ]; then
  set -- create --slot "${slot}"
else
  set -- reset-password
fi
errors=$(mktemp "${state}/.synthetic-account.XXXXXX")
set +e
# 지금 묶음 image를 그대로 쓴다(새로 받지 않는다). 표준 출력은 CLI event 줄 하나다.
docker compose -p "${project}" -f "${api_fragment}" --profile synthetic-account run --rm --no-deps --pull never -T \
  synthetic-account "$@" --email "${email}" --hash "${password_hash}" 2>"${errors}"
status=$?
set -e
reason=$(grep -oE '"reason":"[A-Z_]+"' "${errors}" | head -n 1 | cut -d'"' -f4 || true)
cat "${errors}" >>"${log}"
rm -f "${errors}"
case "${status}" in
  0) say "RESULT=succeeded action=${action} slot=${slot}" ;;
  2) fail "refused-${reason:-unknown}" 2 ;;
  64) fail "app-input-${reason:-usage}" 64 ;;
  *) fail one-off "${status}" ;;
esac
