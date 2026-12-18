# web document 배포 경로: 가짜 aws·docker·curl 위에서 배포·자동 복귀·점검 mode·rollback 대조, 옛 기록 채택, API 묶음
# 조각 동반, API transit 불일치, Auth 닫힌 시각 기록을 차례로 실행한다.
set -u
. /work/common.sh
install -d /opt/dormduri/tls
printf x >/opt/dormduri/tls/fullchain.pem
printf x >/opt/dormduri/tls/privkey.pem
install -m 0755 /work/stubs/aws /usr/local/bin/aws
install -m 0755 /work/stubs/curl /usr/local/bin/curl
install -m 0755 /work/stubs/docker-web /usr/local/bin/docker
state=/opt/dormduri/state
run() {
  local name=$1 code current previous flag format cfrag pfrag apifrag orphans composed apisvc apivar obsvar
  local closed closed_before closed_current started
  shift
  closed_before=$(cat "${state}/auth-closed-since" 2>/dev/null)
  closed_current=none
  [ -f "${state}/current" ] && closed_current=$(date -u -d "@$(stat -c %Y "${state}/current")" +%Y-%m-%dT%H:%M:%SZ)
  started=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  : >/tmp/docker.log
  : >/tmp/services.log
  : >/tmp/apivars.log
  : >/tmp/obsvars.log
  env "$@" bash /work/deploy.sh >/tmp/out 2>/tmp/err
  code=$?
  cat /tmp/out >>/tmp/stdout-all
  cat /tmp/docker.log >>/tmp/docker-all
  cat /tmp/services.log >>/tmp/services-all
  cat /tmp/missing.log >>/tmp/missing-all 2>/dev/null
  : >/tmp/missing.log
  current=$(label web "${state}/current")
  previous=$(label web "${state}/previous")
  flag=no
  [ -f /opt/dormduri/mode/maintenance ] && flag=yes
  format=$(format_of "${state}/current")
  cfrag=$(fragment_kind "${state}/current")
  pfrag=$(fragment_kind "${state}/previous")
  apifrag=no
  grep -q -- '-f /opt/dormduri/releases/api/' /tmp/docker.log && apifrag=yes
  orphans=no
  grep -q -- ' up .*--remove-orphans' /tmp/docker.log && orphans=yes
  composed=no
  grep -q '^docker compose ' /tmp/docker.log && composed=yes
  apisvc=no
  grep -Eq '^[a-z]+:(.* )?(api|migrate)( |$)' /tmp/services.log && apisvc=yes
  apivar=$(cut -c8 /tmp/apivars.log | sort -u | paste -sd, -)
  obsvar=$(cut -c1 /tmp/obsvars.log | sort -u | paste -sd, -)
  # Auth 닫힌 시각 기록(closed): none(없음)·same(실행 전 기록 그대로)·current(실행 전 Web 기록이 바뀐 시각)·now(이번 실행 시각).
  closed=$(cat "${state}/auth-closed-since" 2>/dev/null)
  if [ -z "${closed}" ]; then closed=none
  elif [ "${closed}" = "${closed_before}" ]; then closed=same
  elif [ "${closed}" = "${closed_current}" ]; then closed=current
  elif [[ ! ${closed} < ${started} ]]; then closed=now
  else closed=other; fi
  printf 'case=%s exit=%s current=%s previous=%s flag=%s format=%s cfrag=%s pfrag=%s apifrag=%s orphans=%s composed=%s apisvc=%s apivar=%s obsvar=%s closed=%s out=%s\n' \
    "${name}" "${code}" "${current}" "${previous}" "${flag}" "${format}" "${cfrag}" "${pfrag}" "${apifrag}" "${orphans}" \
    "${composed}" "${apisvc}" "${apivar:-none}" "${obsvar:-none}" "${closed}" "$(result_line /tmp/out)"
}
deploy() { run "$1" "${@:3}" SSM_action=deploy SSM_webDigest="$(pair "$2")" SSM_ingressDigest="${I}"; }
rollback() { run "$1" "${@:3}" SSM_action=rollback SSM_webDigest="$(pair "$2")" SSM_ingressDigest="${I}"; }
I=$(pair a)
deploy first-deploy 1
deploy second-deploy 2
deploy start-failure-rolls-back 3 BAD_UP="$(pair 3)"
deploy smoke-failure-rolls-back 4 BAD_SMOKE="$(pair 4)"
rollback rollback-mismatch 3
rollback rollback-start-failure-keeps-current 1 BAD_UP="$(pair 1)"
deploy deploy-and-current-failure-enters-maintenance 3 "BAD_UP=$(pair 3) $(pair 2)"
rollback rollback 1
rollback rollback-without-previous 2
# 이전 제목 형식의 쌍(pair 1)으로 되돌리기.
deploy title-format-setup-deploy 2
rollback rollback-to-previous-title-format 1 PREVIOUS_TITLE_FORMAT="$(pair 1)"
# 새 쌍 실패 뒤 이전 제목 형식 쌍으로의 자동 되돌림. 앞 case의 결과에 기대지 않게 새로 시작해 pair 1을 current로 둔다.
rm -rf "${state}" /opt/dormduri/mode /opt/dormduri/releases /tmp/running_web
deploy title-format-auto-rollback-setup 1
deploy smoke-failure-rolls-back-to-previous-title-format 3 BAD_SMOKE="$(pair 3)" PREVIOUS_TITLE_FORMAT="$(pair 1)"
# status는 맞지만 다른 화면 제목이거나 제목이 없는 새 쌍은 내부 smoke에서 실패해 current로 되돌아간다.
deploy wrong-screen-rolls-back 3 WRONG_SCREEN="$(pair 3)"
deploy missing-title-rolls-back 3 NO_TITLE="$(pair 3)"
# 문서 출처 표지: 새 쌍의 /privacy·/terms가 API 게시본 표지를 내지 않으면 내부 smoke에서 실패해 current로 돌아간다.
# 되돌아갈 쌍과 rollback 대상은 표지를 검사하지 않는다(표지가 없던 이전 Web도 다시 띄울 수 있다).
deploy legal-source-missing-rolls-back 3 NO_LEGAL_SOURCE="$(pair 3) $(pair 1)"
deploy legal-source-setup-deploy 2
rollback rollback-to-legal-source-less-previous 1 NO_LEGAL_SOURCE="$(pair 1)"
rm -rf "${state}" /opt/dormduri/mode /opt/dormduri/releases /tmp/running_web
deploy first-deploy-failure-enters-maintenance 3 BAD_UP="$(pair 3)"
run maintenance SSM_action=maintenance SSM_webDigest="$(pair 1)" SSM_ingressDigest="${I}"
run maintenance-ingress-failure BAD_INGRESS=1 SSM_action=maintenance SSM_webDigest="$(pair 1)" SSM_ingressDigest="${I}"

# 옛 document가 남긴 기록(web·ingress 두 줄)과 그 compose 파일: 배포가 채택해 새 형식 current를 쓰고, 옛 기록 previous로의
# rollback은 그 release가 쓴 compose 사본으로 돌아간다(current도 옛 형식이 된다).
rm -rf "${state}" /opt/dormduri/mode /opt/dormduri/releases /tmp/running_web /tmp/net
install -d -m 0700 "${state}"
install -d /opt/dormduri/compose
printf 'name: dormduri-web\nservices: {}\n' >/opt/dormduri/compose/compose.yml
printf 'web=%s\ningress=%s\n' "$(pair 5)" "${I}" >"${state}/current"
printf 'web=%s\ningress=%s\n' "$(pair 6)" "${I}" >"${state}/previous"
# 조각 기록이 없는 옛 current에서 새 쌍이 실패하면 복사한 조각으로 옛 쌍에 돌아간다.
deploy legacy-start-failure-rolls-back 7 BAD_UP="$(pair 7)"
deploy legacy-adopt-deploy 7
rollback legacy-rollback 5

# API 묶음 current가 있으면 web 배포가 그 기록의 조각을 함께 넘기되 web·ingress만 다룬다.
install -d /opt/dormduri/releases/api/api-recorded "${state}/api"
printf 'services: {}\n' >/opt/dormduri/releases/api/api-recorded/compose.yml
printf 'recordFormat=2\nrelease=api-recorded\napi=%s\napi-migrate=%s\nobservability-config=%s\nfragment=%s\nsecretRelease=api-recorded\n' \
  "$(pair c)" "$(pair d)" "$(pair e)" /opt/dormduri/releases/api/api-recorded/compose.yml >"${state}/api/current"
deploy with-api-current 8
# API current가 있을 때 옛 형식 web 기록으로의 rollback도 web 묶음 service만 띄우고 API 조각 변수는 그 기록 값이다.
rollback legacy-rollback-with-api-current 5

# 같은 이름의 API transit network가 다른 subnet으로 있으면 compose 전에 멈춘다.
printf '172.30.0.0/16' >/tmp/net
deploy network-mismatch 9

# Auth 닫힌 시각 기록(state/auth-closed-since): 새 쌍이 Auth를 닫으면 그 배포 시각을 적고, 닫힌 채 다시 배포·rollback·점검 mode·무응답이면
# 그대로 두고, 열리면 지운다. 기록이 없거나 형식이 틀린 채 닫혀 있으면 배포 전 Web 기록이 바뀐 시각을 적는다. 되돌려진 새 쌍은 적지 않는다.
rm -rf "${state}" /opt/dormduri/mode /opt/dormduri/releases /tmp/running_web /tmp/net
age_current() { touch -d 2026-01-01T00:00:00Z "${state}/current"; }
deploy auth-open-records-nothing 1
deploy auth-closing-pair-rolled-back-records-nothing 2 AUTH_CLOSED="$(pair 2)" BAD_SMOKE="$(pair 2)"
age_current
deploy auth-closing-records-deploy-time 2 AUTH_CLOSED="$(pair 2)"
printf '2026-01-02T03:04:05Z\n' >"${state}/auth-closed-since"
deploy auth-closed-redeploy-keeps-time 3 AUTH_CLOSED="$(pair 2) $(pair 3)"
deploy auth-no-answer-keeps-time 4 AUTH_DOWN=1
run auth-maintenance-keeps-time SSM_action=maintenance SSM_webDigest="$(pair 4)" SSM_ingressDigest="${I}"
deploy auth-closed-after-maintenance-keeps-time 5 AUTH_CLOSED="$(pair 5)"
rollback auth-closed-rollback-keeps-time 4 AUTH_CLOSED="$(pair 4) $(pair 5)"
rm -f "${state}/auth-closed-since"
age_current
deploy auth-closed-without-record-uses-web-record 6 AUTH_CLOSED="$(pair 4) $(pair 6)"
printf 'not a time\n' >"${state}/auth-closed-since"
age_current
deploy auth-closed-broken-record-uses-web-record 7 AUTH_CLOSED="$(pair 6) $(pair 7)"
deploy auth-open-clears-time 8 AUTH_CLOSED="$(pair 7)"

# aws 실패는 오류 이름만 host log에 남는다.
deploy sts-failure 9 BAD_STS=1
aws_error_case 'AWS_ERROR code=AccessDenied operation=GetCallerIdentity exit=254' "${state}/deploy.log" /tmp/stdout-all
isolation_line 'api|migrate|prometheus|loki|alloy|alertmanager|grafana'
