#!/usr/bin/env bash
# dormduri-web-deploy 본문(web 묶음: web·ingress). infra/user-host/scripts/ssm-document.mjs가 이 파일, lib.sh, rollout.sh(Web을 끊지 않고
# 바꾸는 함수), ../compose.yml(web 묶음 조각)로 SSM Command document(dormduri-web-deploy.json)를 만든다. 파라미터는 interpolationType
# ENV_VAR로 SSM_action·SSM_webDigest·SSM_ingressDigest 환경 변수로만 받는다(shell에 끼워 넣지 않음). 임의 명령을 받지 않는다.
# 표준 출력은 SSM 결과로 deploy role에 보이므로 RESULT·ROLLOUT 줄과 digest만 쓴다. registry 주소가 들어가는 docker·compose 출력은
# root 전용 host log(/opt/dormduri/state/deploy.log)에만 남긴다.
# release 기록·조각·compose 규칙은 lib.sh 머리말. API 묶음 `current`가 있으면 그 조각을 함께 넘기고 web·ingress만 다룬다.
# 종료 코드: 0 성공, 1 실패(되돌림 또는 점검 mode), 2 입력·상태 거부, 75 다른 배포가 실행 중(host lock).
set -euo pipefail
umask 022
export HOME=/root
export AWS_SHARED_CREDENTIALS_FILE=/root/.aws/credentials
export AWS_REGION=ap-northeast-2
export AWS_DEFAULT_REGION=ap-northeast-2
export PATH=/snap/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

base=/opt/dormduri
state=${base}/state
mode_dir=${base}/mode
log=${state}/deploy.log
project=dormduri-web
host=dormduri.com
document_name=dormduri-web-deploy
document_source=__DOCUMENT_SOURCE_SHA256__
digest_re='^sha256:[a-f0-9]{64}$'

action=${SSM_action:-}
web=${SSM_webDigest:-}
ingress=${SSM_ingressDigest:-}
case "${action}" in deploy | rollback | maintenance) ;; *)
  echo "RESULT=rejected reason=action"
  exit 2
  ;;
esac
if ! [[ ${web} =~ ${digest_re} && ${ingress} =~ ${digest_re} ]]; then
  echo "RESULT=rejected reason=digest"
  exit 2
fi

# host lock: 상태를 바꾸는 실행은 둘 겹치지 않는다(API document와 같은 lock). 못 잡으면 아무것도 바꾸지 않고 75로 끝난다.
install -d -m 0700 "${state}"
exec 9>"${state}/lock"
if ! flock -n 9; then
  echo "RESULT=locked action=${action}"
  exit 75
fi
install -d -m 0755 "${mode_dir}"

#__USER_HOST_LIB__

rotate_log
say "START action=${action} web=${web} ingress=${ingress}"

[ -s "${base}/tls/fullchain.pem" ] && [ -s "${base}/tls/privkey.pem" ] || fail tls-missing 2

# 이 배포 전부터 Auth가 닫혀 있었는데 닫힌 시각 기록이 없으면 쓸 시각(지금 Web 기록이 마지막으로 바뀐 시각).
current_since=''
if [ -f "${web_state}/current" ]; then current_since=$(utc_mtime "${web_state}/current"); fi

registry_init
adopt_legacy_web_records
ensure_api_transit
# API 묶음 `current`가 있으면 그 기록의 조각·변수를 함께 넘긴다(없으면 web 조각만).
use_api_record "${api_state}/current" || fail api-record 2

# 이번 실행의 web 묶음 release 기록: 조각 사본과 기록 파일을 release 디렉터리에 둔다. 이름에 PID를 붙여 같은 초에 같은
# digest로 다시 실행해도 기록된 release 디렉터리(rollback 대상의 조각)와 겹치지 않게 한다.
new_release=web-$(date -u +%Y%m%dT%H%M%SZ)-${web:7:12}-$$
new_dir=${releases}/web/${new_release}
install -d -m 0755 "${new_dir}"
cat >"${new_dir}/compose.yml.tmp" <<'COMPOSE'
#__COMPOSE_YML__
COMPOSE
mv "${new_dir}/compose.yml.tmp" "${new_dir}/compose.yml"
printf 'recordFormat=2\nrelease=%s\nweb=%s\ningress=%s\nfragment=%s\ndocument=%s\ndocumentSource=%s\n' \
  "${new_release}" "${web}" "${ingress}" "${new_dir}/compose.yml" "${document_name}" "${document_source}" \
  >"${new_dir}/record"

pull_pair() {
  registry_login || return 1
  docker pull -q "$(ref web "$1")" >>"${log}" 2>&1 || return 1
  docker pull -q "$(ref ingress "$2")" >>"${log}" 2>&1
}

# 내부 smoke: host loopback으로 canonical host에 요청해 status와 정적 화면 이름을 본다(바깥 smoke는 CD가 따로 한다).
# 정적 page는 떠 있는 쌍의 ingress image가 담는다. rollback·자동 되돌림으로 띄운 이전 쌍은 제목 형식(브랜드·구분자)이 이
# document의 page와 다를 수 있으므로, 제목 전체가 아니라 화면을 가르는 이름이 <title> 안에 있는지만 본다.
page_ok() {
  local path=$1 want_code=$2 want_screen=${3:-} body code title
  body=$(mktemp)
  code=$(curl -s -o "${body}" -w '%{http_code}' --max-time 10 --resolve "${host}:443:127.0.0.1" "https://${host}${path}" || true)
  if [ "${code}" != "${want_code}" ]; then
    rm -f "${body}"
    return 1
  fi
  if [ -n "${want_screen}" ]; then
    title=$(sed -n 's:.*<title>\([^<]*\)</title>.*:\1:p' "${body}")
    case "${title}" in
      *"${want_screen}"*) ;;
      *)
        rm -f "${body}"
        return 1
        ;;
    esac
  fi
  rm -f "${body}"
}

smoke_serving() {
  page_ok / 200 && page_ok /privacy 200 && page_ok /terms 200 \
    && page_ok /main 503 '준비 중' \
    && page_ok /__smoke_not_allowed 404 '페이지를 찾을 수 없어요'
}

# 문서 출처 gate: 새 쌍을 deploy할 때만 /privacy·/terms가 API 게시본 표지(사용자 문구가 아닌
# `data-dormduri-legal-source="published"`)를 내는지 본다. 아니면(마지막 성공본·불러올 수 없음) 새 쌍을 남기지 않고 되돌린다.
# 되돌아갈 쌍과 rollback 대상에는 묻지 않는다: 표지가 없던 이전 Web, API가 멈춘 동안 마지막 성공본을 내는 Web도 다시 띄운다.
legal_source_ok() {
  local path=$1 body code
  body=$(mktemp)
  code=$(curl -s -o "${body}" -w '%{http_code}' --max-time 10 --resolve "${host}:443:127.0.0.1" "https://${host}${path}" || true)
  if [ "${code}" = 200 ] && grep -q 'data-dormduri-legal-source="published"' "${body}"; then
    rm -f "${body}"
    return 0
  fi
  rm -f "${body}"
  return 1
}

smoke_legal_source() {
  legal_source_ok /privacy && legal_source_ok /terms
}

smoke_maintenance() {
  page_ok / 503 '점검 중' && page_ok /privacy 503 '점검 중'
}

# 옛 순서로 기록 하나의 web 묶음을 띄운다(API 묶음은 기록된 current 조각을 함께 넘기기만 한다). 둘째 인자 `legal-source`는 새 쌍
# deploy의 문서 출처 gate를 더한다. 보낼 곳 파일을 지우고 둘 다 다시 만들어 ingress가 없어진 Web 이름을 들고 있지 않게 한다. 멈출 때
# 1초만 기다린다: 종료 신호를 정하지 않은 옛 조각의 ingress는 실시간 연결이 열려 있으면 유예 15초를 다 쓰고 그동안 새 연결을 받지 않는다.
start_record() {
  rm -f "${mode_dir}/maintenance"
  use_web_record "$1" || return 1
  drop_spare_web
  write_web_route web
  export WEB_TRANSIT_ADDRESS=''
  run_compose up -d $(orphan_flag) --force-recreate --timeout 1 --wait --wait-timeout 120 web ingress || return 1
  smoke_serving || return 1
  [ "${2:-}" != legal-source ] || smoke_legal_source
}

# 점검 mode: flag를 두고 ingress만 띄운 뒤 Web을 내린다. ingress마저 뜨지 않으면 web 묶음 service만 멈추고 지운다
# (API 묶음 container는 건드리지 않는다. Web 단계는 공개 출시 전이라 그 동안의 연결 거부를 받아들인다).
enter_maintenance() {
  touch "${mode_dir}/maintenance"
  chmod 0644 "${mode_dir}/maintenance"
  if use_web_record "$1" && run_compose up -d --no-deps --wait --wait-timeout 60 ingress && smoke_maintenance; then
    run_compose stop web || true
    return 0
  fi
  run_compose stop web ingress || true
  run_compose rm -f web ingress || true
  return 1
}

#__WEB_ROLLOUT__

# Auth 닫힘 전환 시각을 적는다: 닫혀 있고 기록이 없으면 $1을 적고, 이미 있으면 그대로 두고(닫힌 채 다시 배포해도 밀리지 않음),
# 열려 있으면 지운다. 응답이 없거나 점검 mode면 바꾸지 않는다. 배포 결과를 바꾸지 않는다.
note_auth_stage() {
  if [ -e "${mode_dir}/maintenance" ]; then return 0; fi
  case "$(auth_stage_now)" in
    closed)
      if ! auth_closed_time >/dev/null; then
        printf '%s\n' "$1" >"${auth_closed_file}.tmp" && mv "${auth_closed_file}.tmp" "${auth_closed_file}"
      fi
      ;;
    open) rm -f "${auth_closed_file}" ;;
  esac
  return 0
}

prune_images() {
  local keep=' ' record digest name
  for record in "$@"; do
    for name in web ingress; do
      digest=$(record_get "${record}" "${name}" || true)
      [ -n "${digest}" ] && keep="${keep} $(ref "${name}" "${digest}")"
    done
  done
  # 내용이 같아 다시 만들지 않은 ingress는 기록보다 앞선 digest로 떠 있다.
  prune_repository_images 'web ingress' "${keep} $(running_ingress_ref)"
}

finish_records() {
  prune_release_dirs web "${web_state}/current" "${web_state}/previous"
  prune_images "${web_state}/current" "${web_state}/previous"
}

case "${action}" in
  deploy)
    pull_pair "${web}" "${ingress}" || fail pull
    if [ -n "${current_since}" ]; then note_auth_stage "${current_since}"; fi
    had_current=0
    if [ -f "${web_state}/current" ]; then
      had_current=1
      cp "${web_state}/current" "${state}/.current-before"
    fi
    replaced=0
    replace_web "${new_dir}/record" legal-source "${state}/.current-before" || replaced=$?
    if [ "${replaced}" = 0 ]; then
      # 직전 current가 다른 쌍이면 rollback 대상(previous)으로 남긴다.
      if [ "${had_current}" = 1 ] && { [ "$(record_get "${state}/.current-before" web)" != "${web}" ] \
        || [ "$(record_get "${state}/.current-before" ingress)" != "${ingress}" ]; }; then
        record_put "${web_state}/previous" "${state}/.current-before"
      fi
      record_put "${web_state}/current" "${new_dir}/record"
      note_auth_stage "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
      rm -f "${state}/.current-before"
      retire_old_web
      finish_records
      say "RESULT=succeeded action=deploy web=${web} ingress=${ingress}"
      exit 0
    fi
    # 새 쌍이 health·내부 smoke를 통과하지 못했다: 옛 Web이 그대로 돌면(1) 그대로 두고, 아니면 직전 current의 기록된 조각으로
    # 되돌리고, 없으면(첫 배포) 점검 mode.
    if [ "${replaced}" = 1 ] || { [ "${had_current}" = 1 ] && start_record "${state}/.current-before"; }; then
      rm -f "${state}/.current-before"
      rm -rf "${new_dir}"
      fail rolled-back-to-current
    fi
    rm -f "${state}/.current-before"
    enter_maintenance "${new_dir}/record" || fail maintenance-failed
    fail entered-maintenance
    ;;
  rollback)
    rm -rf "${new_dir}"
    # 입력 쌍이 host의 previous와 같을 때만 되돌린다(CD가 Release 기록과 provenance로 확인한 쌍).
    [ -f "${web_state}/previous" ] || fail no-previous 2
    [ "$(record_get "${web_state}/previous" web)" = "${web}" ] \
      && [ "$(record_get "${web_state}/previous" ingress)" = "${ingress}" ] || fail previous-mismatch 2
    [ -f "${web_state}/current" ] || fail no-current 2
    pull_pair "${web}" "${ingress}" || fail pull
    note_auth_stage "${current_since}"
    # previous 기록을 그대로 current로 쓴다. 옛 형식 기록(형식 표지 없음)으로 돌아가면 current도 옛 형식이고, 그동안 API
    # document의 deploy·rollback은 멈춘다(옛 ingress는 private listener를 API로 보내지 않는다).
    replaced=0
    replace_web "${web_state}/previous" '' "${web_state}/current" || replaced=$?
    if [ "${replaced}" = 0 ]; then
      record_put "${web_state}/current" "${web_state}/previous"
      note_auth_stage "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
      # 되돌린 쌍은 다시 rollback 대상이 되지 않는다. host는 그보다 이전 안전 쌍을 모르므로 previous를 비운다.
      rm -f "${web_state}/previous"
      retire_old_web
      finish_records
      say "RESULT=succeeded action=rollback web=${web} ingress=${ingress}"
      exit 0
    fi
    if [ "${replaced}" = 1 ] || start_record "${web_state}/current"; then fail rollback-failed-kept-current; fi
    enter_maintenance "${web_state}/current" || fail maintenance-failed
    fail entered-maintenance
    ;;
  maintenance)
    pull_pair "${web}" "${ingress}" || fail pull
    enter_maintenance "${new_dir}/record" || fail maintenance-failed
    say "RESULT=succeeded action=maintenance ingress=${ingress}"
    exit 0
    ;;
esac
