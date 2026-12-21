#!/usr/bin/env bash
# dormduri-backoffice-owner-recovery 본문(앱 밖 owner 회수·비밀번호 재설정 code, operator-access.md OA-R14). Owner가 자기 관리 권한으로
# SSM Run Command를 실행한다(운영자 접속용 권한 세트·배포 role은 이 document를 보낼 수 없다). infra/backoffice-host/scripts/
# ssm-document.mjs가 이 파일과 ./lib.sh로 dormduri-backoffice-owner-recovery.json을 만든다. 파라미터는 interpolationType
# ENV_VAR로 SSM_action·SSM_email 환경 변수로만 받고(document의 allowedValues·allowedPattern이 먼저 거른다) 명령 인자로만 넘긴다.
# 지금 기록(`current`)의 API image와 secret으로 one-off `owner-recovery`를 실행한다. 앱이 거절하면(exit 2) 아무것도 바뀌지 않고
# 거절 이유가 RESULT 줄에 나온다. 재설정 code JSON 한 줄은 표준 출력(SSM 결과)에만 나가고 host log·docker log에는 남지 않는다.
# 종료 코드: 0 실행, 1 실패, 2 거부(입력·상태·앱 거절), 64 앱 입력 거부, 75 host lock.
set -euo pipefail
umask 022
export HOME=/root
export AWS_SHARED_CREDENTIALS_FILE=/root/.aws/credentials
export AWS_REGION=ap-northeast-2
export AWS_DEFAULT_REGION=ap-northeast-2
export PATH=/snap/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

base=/opt/dormduri
state=${base}/state
log=${state}/owner-recovery.log

action=${SSM_action:-}
email=${SSM_email:-}
case "${action}" in
  revoke-owner | issue-password-reset) ;;
  *)
    echo "RESULT=rejected reason=action"
    exit 2
    ;;
esac
if ! [[ ${email} =~ ^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,63}$ ]]; then
  echo "RESULT=rejected reason=input"
  exit 2
fi

install -d -m 0700 "${state}"
exec 9>"${state}/lock"
if ! flock -n 9; then
  echo "RESULT=locked action=${action}"
  exit 75
fi

#__BACKOFFICE_HOST_LIB__

rotate_log
say "START action=${action}"
[ -f "${state}/current" ] || fail no-current 2
registry_init
use_record "${state}/current" || fail record 2

# one-off는 지금 묶음 image를 그대로 쓴다(새로 받지 않는다). 출력은 바로 표준 출력으로 보낸다.
set +e
docker compose -p "${project}" -f "${fragment}" --profile owner-recovery run --rm --no-deps --pull never -T \
  owner-recovery --action "${action}" --email "${email}" 2>>"${log}"
status=$?
set -e
case "${status}" in
  0) say "RESULT=succeeded action=${action}" ;;
  2)
    # 앱이 표준 오류에 낸 거절 이유(고정 값 넷, email 없음)를 RESULT 줄로 옮긴다.
    refusal=$(sed -n 's/.*"event":"backoffice_owner_recovery_refused".*"reason":"\([a-z_]*\)".*/\1/p' "${log}" | tail -n 1)
    refusal=${refusal//_/-}
    fail "refused-${refusal:-unknown}" 2
    ;;
  64) fail app-input 64 ;;
  *) fail one-off "${status}" ;;
esac
