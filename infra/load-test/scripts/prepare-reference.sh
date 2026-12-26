#!/usr/bin/env bash
# 부하 host에서 참조 host를 준비한다. image와 compose, 회차 secret을 사설 망 SSH로 넘기고 reference-host.sh를 부른다. 참조
# host에는 AWS 권한을 주지 않는다(ECR은 이 host의 role이 읽는다). load-host-setup.sh와 run-inputs.mjs 다음에 root로 돈다.
set -euo pipefail

root=/opt/dormduri-load-test
here=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
production=$root/production
remote=/opt/dormduri/load-test
region=ap-northeast-2
log=$root/prepare.log
export LC_ALL=C TZ=UTC DOCKER_CONFIG

fail() {
  echo "FAILED step=$1" >&2
  exit 1
}
value() { sed -n "s/^$1=//p" "$root/run.env"; }

[ "$(id -u)" = 0 ] || fail root-required
node "$here/scripts/run-context.mjs" --check
[ -f "$root/inputs/reference/runtime.json" ] || fail run-inputs
[ -f "$root/inputs/ssh/id_ed25519" ] || fail ssh-key
: >>"$log"
chmod 0600 "$log"

work=$(mktemp -d)
DOCKER_CONFIG=$work/docker
trap 'rm -rf "$work"' EXIT
mapfile -t ssh_arguments < <(node --input-type=module -e "
  import { readRunEnvironment, sshArguments } from '$here/scripts/run-context.mjs';
  console.log(sshArguments(readRunEnvironment()).join('\n'));")
on_reference() { ssh "${ssh_arguments[@]}" "$@"; }

# 참조 host는 이름이 운영과 같으므로 인증서로 가른다. k6는 이 파일만 믿는다(run-k6.sh).
install -m 0644 "$root/inputs/reference/tls/fullchain.pem" "$root/reference-ca.pem"

# 한 번 띄운 참조 host에 다시 넘기면 tag만 새 image로 가고 옛 container와 DB가 남는다. 바꾸려면 새 회차로 만든다.
on_reference 'sudo test ! -e /opt/dormduri/secrets/api/releases/load-test' || fail reference-in-use-or-unreachable

# 넘길 파일 한 벌. 운영 조각은 운영 commit의 것, 덮어쓰기와 도구는 이 checkout의 것이다.
stage=$work/stage
install -d -m 0755 "$stage/bundle" "$stage/mail-sink"
install -m 0644 "$production/infra/user-host/compose.yml" "$stage/bundle/user-host.compose.yml"
install -m 0644 "$production/infra/user-host/api/compose.yml" "$stage/bundle/api.compose.yml"
install -m 0644 "$production/infra/user-host/api/ssm/secret_bundle.py" "$stage/bundle/secret_bundle.py"
install -m 0644 "$production/infra/user-host/api/ssm/rollout.sh" "$stage/bundle/rollout.sh"
install -m 0644 "$production/apps/api/docker/secret-mount.contract.json" "$stage/bundle/secret-mount.contract.json"
install -m 0644 -t "$stage" "$here/compose.load-test.yml" "$here/alertmanager.load-test.yml" "$here/reference-egress.nft" \
  "$here/scripts/reference-host.sh" "$here/scripts/reference-sample.sh" "$here/scripts/seed-legal.mjs" \
  "$here/scripts/seed-notifications.mjs"
install -m 0644 "$here/mail-sink/server.mjs" "$stage/mail-sink/server.mjs"
cp -R "$root/inputs/reference" "$stage/inputs"
web_digest=$(value LOAD_TEST_WEB_DIGEST)
cat >"$stage/compose.env" <<ENV
WEB_IMAGE=dormduri-load-test/web:run
WEB_RELEASE=web-${web_digest:7:12}
INGRESS_IMAGE=dormduri-load-test/ingress:run
API_IMAGE=dormduri-load-test/api:run
API_MIGRATE_IMAGE=dormduri-load-test/api-migrate:run
API_SECRET_RELEASE_DIR=/opt/dormduri/secrets/api/releases/load-test
MIGRATE_SECRET_DIR=/opt/dormduri/secrets/migrate
OBSERVABILITY_CONFIG_DIR=/opt/dormduri/observability/config/load-test
AUTH_MAIL_OUTBOX_STAGE=open
LOAD_TEST_RUN_ID=$(value LOAD_TEST_RUN_ID)
LOAD_TEST_REFERENCE_ADDRESS=$(value LOAD_TEST_REFERENCE_ADDRESS)
ENV
tar -C "$stage" --owner=0 --group=0 -cf - . |
  on_reference "sudo install -d -m 0755 /opt/dormduri && sudo install -d -m 0755 $remote && sudo tar -C $remote -xpf - && sudo chmod -R go-rwx $remote/inputs" \
    >>"$log" 2>&1 || fail transfer
echo 'ok transfer'
on_reference sudo bash "$remote/reference-host.sh" setup || fail reference-setup

registry=$(aws sts get-caller-identity --query Account --output text 2>>"$log").dkr.ecr.$region.amazonaws.com || fail account
aws ecr get-login-password --region "$region" 2>>"$log" | docker login --username AWS --password-stdin "$registry" >>"$log" 2>&1 ||
  fail registry-login
for name in web ingress api api-migrate observability-config; do
  key=LOAD_TEST_$(printf '%s' "$name" | tr 'a-z-' 'A-Z_')_DIGEST
  reference=$registry/dormduri/$name@$(value "$key")
  # digest로 받으므로 다른 image가 올 수 없다. 운영 image는 amd64다.
  docker pull --quiet --platform linux/amd64 "$reference" >>"$log" 2>&1 || fail "pull-$name"
  docker tag "$reference" "dormduri-load-test/$name:run"
  docker save "dormduri-load-test/$name:run" | gzip -1 | on_reference 'gunzip | sudo docker load' >>"$log" 2>&1 || fail "load-$name"
  echo "ok image $name"
done
docker logout "$registry" >>"$log" 2>&1 || true

on_reference sudo bash "$remote/reference-host.sh" up || fail reference-up
echo 'ok reference'
