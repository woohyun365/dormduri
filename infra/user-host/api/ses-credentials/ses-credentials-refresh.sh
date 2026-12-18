#!/usr/bin/env bash
# API SES 발신 credential 갱신(systemd dormduri-api-ses-credentials.service, timer가 15분마다 부른다). SSM document
# dormduri-api-ses-credentials(본문 ses-credentials.sh)가 이 파일을 /opt/dormduri/state/api/tools/에 쓰고 unit을 설치한다.
# host role(SSM hybrid activation이 갱신하는 /root/.aws/credentials)로 발신 전용 role dormduri-api-ses-send를 1시간 assume하고,
# 그 임시 credential을 credential_process JSON({Version:1, AccessKeyId, SecretAccessKey, SessionToken, Expiration})으로 API container가
# 읽기 전용으로 mount하는 디렉터리(디렉터리 0500, 파일 0400, 소유 10001)에 같은 디렉터리 임시 파일 → mv로 원자적으로 바꿔 쓴다.
# API는 SDK 호출마다 그 파일을 다시 읽는다(apps/api ses-credentials-file.ts). 실패하면 지금 파일을 그대로 두고 1로 끝낸다(남은 유효
# 시간 안에 다음 timer가 다시 한다). 표준 출력에는 결과 줄만 쓰고 credential 값·account·ARN은 쓰지 않는다.
set -euo pipefail
umask 077
export HOME=/root
export AWS_SHARED_CREDENTIALS_FILE=/root/.aws/credentials
export AWS_REGION=ap-northeast-2
export AWS_DEFAULT_REGION=ap-northeast-2
export PATH=/snap/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

dir=/opt/dormduri/secrets/api/ses-credentials
role=dormduri-api-ses-send
runtime_uid=10001
note() { printf '%s SES_CREDENTIALS %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
# aws 오류 원문(account·role ARN)은 남기지 않고 오류 이름과 작업 이름만 쓴다(../../ssm/lib.sh와 같은 함수).
aws_error_line() { note "aws-error $1"; } >&2
quiet_aws() {
  local errors code rc=0
  errors=$(mktemp) || return 1
  "$@" 2>"${errors}" || rc=$?
  if [ "${rc}" != 0 ]; then
    code=$(sed -n 's/.*An error occurred (\([A-Za-z0-9.]*\)) when calling the \([A-Za-z0-9]*\) operation.*/code=\1 operation=\2/p' "${errors}" | head -n 1)
    if [ -z "${code}" ]; then
      code=code=unclassified
      if grep -qi 'locate credentials' "${errors}"; then code=code=no-credentials; fi
      if grep -qiE 'could not connect|connection (was|timed|reset)|timeout' "${errors}"; then code=code=connect; fi
    fi
    aws_error_line "${code} exit=${rc}"
  fi
  rm -f "${errors}"
  return "${rc}"
}

account=$(quiet_aws aws sts get-caller-identity --query Account --output text) || {
  note 'result=failed reason=sts'
  exit 1
}
if ! [[ ${account} =~ ^[0-9]{12}$ ]]; then
  note 'result=failed reason=account'
  exit 1
fi
install -d -m 0700 /opt/dormduri/secrets /opt/dormduri/secrets/api
install -d -m 0500 -o "${runtime_uid}" -g "${runtime_uid}" "${dir}"
tmp=$(mktemp "${dir}/.credentials.XXXXXX")
trap 'rm -f "${tmp}"' EXIT
if ! quiet_aws aws sts assume-role --role-arn "arn:aws:iam::${account}:role/${role}" --role-session-name dormduri-api-ses \
  --duration-seconds 3600 --query Credentials --output json | python3 -I -c '
import json, sys
credentials = json.load(sys.stdin)
keys = ("AccessKeyId", "SecretAccessKey", "SessionToken", "Expiration")
if not all(isinstance(credentials.get(key), str) and credentials[key] for key in keys):
    sys.exit(1)
json.dump(dict(Version=1, **{key: credentials[key] for key in keys}), sys.stdout)
' >"${tmp}"; then
  note 'result=failed reason=assume-role'
  exit 1
fi
chown "${runtime_uid}:${runtime_uid}" "${tmp}"
chmod 0400 "${tmp}"
mv -f "${tmp}" "${dir}/credentials.json"
note 'result=ok'
