# 백오피스 document 셋(배포·첫 owner 등록 code·앱 밖 owner 명령)을 가짜 aws·docker·curl과 실제 python3(secret 설치기) 위에서 차례로 실행한다.
# 판정 기준은 ssm-document-runtime.mjs의 BACKOFFICE_DOCUMENT_CASES다. 마지막 줄은 가짜 secret 값과 1회용 code가 SSM 출력·host
# log·명령 인자 가운데 허용된 곳(code를 낸 one-off document의 SSM 출력) 밖에 나오지 않았는지다.
set -u
. /work/common.sh
for stub in aws docker curl sleep pidof; do install -m 0755 "/work/stubs/${stub}" "/usr/local/bin/${stub}"; done
state=/opt/dormduri/state
secrets=/opt/dormduri/secrets/backoffice
P1=$(pair 1)
required_files=$(python3 -I -c 'import json; print(len(json.load(open("/work/contract.json"))["requiredFiles"]))')
count() { find "$1" -mindepth 1 -maxdepth 1 "${@:2}" 2>/dev/null | wc -l | tr -d ' '; }
run() {
  local name=$1 script=$2 code current previous running up perms obs obsrec pulled published lookup arg
  local -a argv=()
  shift 2
  # DOCKERD_ARGV=<flag>는 document shell의 명령줄에 붙는다. 가짜 pidof(PIDOF_DOCKERD=parent)가 그 shell을 dockerd처럼 내므로
  # guard가 /proc/<pid>/cmdline에서 그 flag를 읽는다.
  for arg in "$@"; do
    case "${arg}" in DOCKERD_ARGV=*) argv+=("${arg#DOCKERD_ARGV=}") ;; esac
  done
  : >/tmp/docker.log
  : >/tmp/services.log
  : >/tmp/aws.log
  : >/tmp/curl.log
  rm -f /tmp/running_obs
  env "$@" bash "/work/${script}" "${argv[@]}" >/tmp/out 2>/tmp/err
  code=$?
  cat /tmp/out /tmp/err /tmp/docker.log /tmp/aws.log /tmp/curl.log >>/tmp/seen
  case "${script}" in
    bootstrap.sh | recovery.sh) ;;
    *) cat /tmp/out >>/tmp/seen-deploy-stdout ;;
  esac
  cat /tmp/err /tmp/docker.log /tmp/aws.log /tmp/curl.log >>/tmp/seen-side-channels
  current=$(label backoffice-api "${state}/current")
  previous=$(label backoffice-api "${state}/previous")
  running=$(cat /tmp/running 2>/dev/null || printf none)
  up=no
  grep -q '^up:backoffice-api' /tmp/services.log && up=yes
  pulled=no
  grep -q '^docker pull' /tmp/docker.log && pulled=yes
  obs=$(cat /tmp/running_obs 2>/dev/null || printf none)
  obsrec=$(label backoffice-observability-config "${state}/current")
  # 지금 기록의 secret release 모양: API 디렉터리 0500·10001과 contract 필수 파일 수만큼 0400, Alloy 디렉터리 0500·root와 파일 셋 0400.
  perms=none
  if [ -f "${state}/current" ]; then
    release=$(sed -n 's/^secretRelease=//p' "${state}/current")
    perms=no
    [ "$(stat -c '%u:%a' "${secrets}/releases/${release}")" = 10001:500 ] \
      && [ "$(count "${secrets}/releases/${release}" -type f -user 10001 -perm 0400)" = "${required_files}" ] \
      && [ "$(stat -c '%u:%a' "${secrets}/observability/${release}")" = 0:500 ] \
      && [ "$(count "${secrets}/observability/${release}" -type f -user 0 -perm 0400)" = 3 ] && perms=yes
  fi
  published=$(count /opt/dormduri/releases/backoffice -type d)
  # 묶음을 올릴 때마다 낸 조회 비밀 확인 결과를 차례로 잇는다(되돌림까지 두 번 올리면 둘).
  lookup=$(sed -n 's/.* LOOKUP_KEY //p' /tmp/out | paste -sd, -)
  printf 'case=%s exit=%s current=%s previous=%s running=%s up=%s pulled=%s obs=%s obsrec=%s perms=%s releases=%s secretreleases=%s obsdirs=%s lookup=%s out=%s\n' \
    "${name}" "${code}" "${current}" "${previous}" "${running}" "${up}" "${pulled}" "${obs}" "${obsrec}" "${perms}" \
    "${published}" "$(count "${secrets}/releases" -type d)" "$(count /opt/dormduri/observability/config -type d)" "${lookup:-none}" \
    "$(result_line /tmp/out)"
}
# 관측 설정 digest는 기본 c이고, 뒤에 붙인 SSM_backofficeObservabilityConfigDigest가 이긴다(env는 마지막 값을 쓴다).
deploy() { run "$1" deploy.sh SSM_action="$2" SSM_backofficeApiDigest="$(pair "$3")" SSM_backofficeWebDigest="$(pair "$3")" \
  SSM_backofficeIngressDigest="$(pair "$3")" SSM_backofficeObservabilityConfigDigest="$(pair c)" "${@:4}"; }
bootstrap() { run "$1" bootstrap.sh SSM_email="$2" SSM_displayName="$3" "${@:4}"; }
recovery() { run "$1" recovery.sh SSM_action="$2" SSM_email="$3" "${@:4}"; }

# 입력·상태 거부(Docker·AWS에 닿기 전, 또는 Docker 하한 검사에서 멈춤).
run action deploy.sh SSM_action=destroy SSM_backofficeApiDigest="${P1}" SSM_backofficeWebDigest="${P1}" SSM_backofficeIngressDigest="${P1}" \
  SSM_backofficeObservabilityConfigDigest="${P1}"
run digest deploy.sh SSM_action=deploy SSM_backofficeApiDigest=latest SSM_backofficeWebDigest="${P1}" SSM_backofficeIngressDigest="${P1}" \
  SSM_backofficeObservabilityConfigDigest="${P1}"
run obs-digest deploy.sh SSM_action=deploy SSM_backofficeApiDigest="${P1}" SSM_backofficeWebDigest="${P1}" \
  SSM_backofficeIngressDigest="${P1}" SSM_backofficeObservabilityConfigDigest=latest
install -d -m 0700 "${state}"
( flock 9; /bin/sleep 3 ) 9>"${state}/lock" &
/bin/sleep 1
deploy locked deploy 1
wait
deploy engine-27 deploy 1 ENGINE_VERSION=27.5.1
deploy firewall-nftables deploy 1 FIREWALL_BACKEND=nftables
install -d /etc/docker
printf '{"allow-direct-routing": true}\n' >/etc/docker/daemon.json
deploy daemon-direct-routing deploy 1
printf '{"log-driver": "json-file"}\n' >/etc/docker/daemon.json
deploy insecure-raw-env deploy 1 PIDOF_DOCKERD=parent DOCKER_INSECURE_NO_IPTABLES_RAW=1
deploy daemon-flag-direct-routing deploy 1 PIDOF_DOCKERD=parent DOCKERD_ARGV=--allow-direct-routing
printf '{"iptables": false}\n' >/tmp/weak-daemon.json
deploy daemon-config-file deploy 1 PIDOF_DOCKERD=parent DOCKERD_ARGV=--config-file=/tmp/weak-daemon.json
bootstrap bootstrap-no-current owner@example.com Owner
recovery recovery-no-current revoke-owner owner@example.com
# rollout 전 실패와 첫 배포 실패.
deploy secret-fetch deploy 1 BAD_FETCH=1
deploy secret-keys deploy 1 BAD_SECRET=1
deploy first-deploy-failure deploy 1 BAD_UP=1
# 배포·자동 되돌림·rollback·maintenance.
deploy first-deploy deploy 1
deploy second-deploy deploy 2
deploy smoke-failure-rolls-back deploy 3 BAD_SMOKE=3
deploy publish-violation-rolls-back deploy 3 BAD_PUBLISH=3
deploy foreign-host-rolls-back deploy 3 BAD_INGRESS_HOST=3
deploy metrics-failure-rolls-back deploy 3 BAD_METRICS=3
deploy observability-fail-open deploy 4 BAD_OBS_UP=1
deploy rollback-mismatch rollback 1
deploy rollback rollback 2
deploy rollback-without-previous rollback 4
# 첫 owner 등록 code.
bootstrap bootstrap-input 'not-an-email' Owner
# 이름은 글자로 센다: 한글 61자는 거부하고 60자는 받는다.
bootstrap bootstrap-input-long owner@example.com "$(printf '가%.0s' $(seq 61))"
bootstrap bootstrap-issued owner@example.com "$(printf '가%.0s' $(seq 60))"
bootstrap bootstrap-refused owner@example.com Owner BOOTSTRAP_EXIT=2
# 앱 밖 owner 명령.
recovery recovery-action destroy owner@example.com
recovery recovery-input revoke-owner 'not-an-email'
recovery recovery-code issue-password-reset owner@example.com
recovery recovery-revoked revoke-owner owner@example.com
recovery recovery-refused issue-password-reset owner@example.com RECOVERY_REFUSAL=another_owner_active
recovery recovery-failure revoke-owner owner@example.com RECOVERY_EXIT=1
deploy maintenance maintenance 2
# 관측 설정 image 경계(저장소 구조 계획 Owner S5-Q8): 관측 설정 image 전 document가 남긴 기록(recordFormat=1, 관측 설정 줄 없음, Alloy 설정은 release
# 디렉터리 옆 alloy/)에서 시작한다. 관측 설정 image를 처음 싣는 배포는 그 묶음을 previous로 두고 관측 설정 image로 Alloy를 다시 만든다. 그 묶음으로
# 되돌리면 앱 image만 바뀌고 Alloy는 지금 관측 설정 그대로다(입력 관측 설정이 current의 것과 다르면 거부).
rm -rf "${state}/current" "${state}/previous" "${state}/observability" /opt/dormduri/releases/backoffice \
  /opt/dormduri/observability /tmp/running /tmp/running_obs
legacy=/opt/dormduri/releases/backoffice/backoffice-legacy-5
install -d "${legacy}/alloy"
printf 'name: dormduri-backoffice\nservices: {}\n' >"${legacy}/compose.yml"
printf 'fixture legacy alloy\n' >"${legacy}/alloy/config.alloy"
printf 'recordFormat=1\nrelease=backoffice-legacy-5\nbackoffice-api=%s\nbackoffice-web=%s\nbackoffice-ingress=%s\nfragment=%s\nsecretRelease=backoffice-legacy-5\n' \
  "$(pair 5)" "$(pair 5)" "$(pair 5)" "${legacy}/compose.yml" >"${state}/current"
deploy legacy-first-s5b-deploy deploy 6
deploy legacy-rollback-other-config rollback 5 SSM_backofficeObservabilityConfigDigest="$(pair d)"
deploy legacy-rollback-keeps-observability rollback 5
# DB 접속 smoke: 명령이 실패하면 직전 묶음으로 되돌린다. 그 명령이 없던 옛 image(NO_DATABASE_SMOKE label)로 되돌릴 때는 첫 배포가 실패한 뒤의
# 되돌림이든 rollback action이든 건너뛴다.
deploy database-smoke-failure-rolls-back deploy 7 BAD_DATABASE=7
deploy database-smoke-skipped-on-legacy-rollback deploy 7 BAD_DATABASE=7 NO_DATABASE_SMOKE=5
deploy database-smoke-first-deploy deploy 7 NO_DATABASE_SMOKE=5
deploy database-smoke-skipped-on-legacy-rollback-action rollback 5 NO_DATABASE_SMOKE=5
# 조회 비밀 확인: 사용자 API와 다르거나 확인하지 못하면 직전 묶음으로 되돌린다. 비교할 기록이 없거나 그 명령이 없던 옛 image면 이어 간다.
deploy lookup-key-mismatch-rolls-back deploy 7 LOOKUP_KEY=7:mismatch NO_LOOKUP_KEY=5
deploy lookup-key-failed-rolls-back deploy 7 LOOKUP_KEY=7:failed
deploy lookup-key-crash-rolls-back deploy 7 LOOKUP_KEY=7:crash
deploy lookup-key-unverified-deploys deploy 7 LOOKUP_KEY=7:unverified
# 누설: 가짜 secret 값은 어디에도, 1회용 code는 그것을 낸 document의 SSM 출력 밖(배포 출력·표준 오류·host log·명령 인자)에 없어야 한다.
leak=no
grep -q fakesecretvalue /tmp/seen /opt/dormduri/state/*.log 2>/dev/null && leak=yes
code_leak=no
grep -qE 'fakebootstrapcode|fakeresetcode' /tmp/seen-deploy-stdout /tmp/seen-side-channels /opt/dormduri/state/*.log 2>/dev/null && code_leak=yes
printf 'case=leak exit=0 secret=%s code=%s out=none\n' "${leak}" "${code_leak}"
