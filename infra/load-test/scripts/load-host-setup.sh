#!/usr/bin/env bash
# 부하 host(Amazon Linux 2023 arm64)를 준비한다. root로 한 번 돈다. 참조 환경 밖으로 부하가 나가지 못하게 하는 규칙까지 여기서
# 건다. 순서와 앞뒤 단계는 runbooks/reference-environment.md가 가진다.
set -euo pipefail

root=/opt/dormduri-load-test
here=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
node_version=26.15.1
node_sha256=47740c479c839dec174bfffccda8207540211c4d33031759fa168472f2fa6420
k6_version=2.4.0
k6_sha256=7bb415f59d81ad649a86f6da6b3e1bd2e4e64e84909deef13e9bca70608abccb
log=$root/setup.log
export LC_ALL=C TZ=UTC

fail() {
  echo "FAILED step=$1" >&2
  exit 1
}
quiet() {
  local step=$1
  shift
  "$@" >>"$log" 2>&1 || fail "$step"
  echo "ok $step"
}
# download <이름> <url> <sha256> <파일>
download() {
  curl --fail --silent --show-error --location --max-time 300 --output "$4" "$2" 2>>"$log" || fail "$1-download"
  printf '%s  %s\n' "$3" "$4" | sha256sum --check --status || fail "$1-digest"
}

[ "$(id -u)" = 0 ] || fail root-required
[ -f "$root/run.env" ] || fail run-env
umask 022
# no-certificates는 비워 둔다(run-k6.sh).
install -d -m 0755 "$root" "$root/bin" "$root/production" "$root/no-certificates"
install -d -m 0700 "$root/inputs" "$root/inputs/ssh" "$root/samples"
: >>"$log"
chmod 0600 "$log"

# libatomic은 Node 26 arm64 배포본이 쓴다.
quiet packages dnf install -y -q docker nftables postgresql17 openssl tar xz gzip libatomic
quiet docker systemctl enable --now docker

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
download node "https://nodejs.org/dist/v$node_version/node-v$node_version-linux-arm64.tar.xz" "$node_sha256" "$work/node.tar.xz"
install -d -m 0755 "$root/node"
tar -xJf "$work/node.tar.xz" -C "$root/node" --strip-components=1 --no-same-owner
ln -sfn "$root/node/bin/node" /usr/local/bin/node
download k6 "https://github.com/grafana/k6/releases/download/v$k6_version/k6-v$k6_version-linux-arm64.tar.gz" "$k6_sha256" "$work/k6.tar.gz"
tar -xzf "$work/k6.tar.gz" -C "$work" --no-same-owner
install -m 0755 "$work/k6-v$k6_version-linux-arm64/k6" "$root/bin/k6"
echo 'ok tools'

node "$here/scripts/run-context.mjs" --check
value() { sed -n "s/^$1=//p" "$root/run.env"; }

# 운영 image와 같은 commit의 compose 조각을 쓴다. 저장소는 공개라 credential이 없다.
commit=$(value LOAD_TEST_PRODUCTION_COMMIT)
curl --fail --silent --show-error --location --max-time 300 --output "$work/source.tar.gz" \
  "https://codeload.github.com/$(value LOAD_TEST_REPOSITORY)/tar.gz/$commit" 2>>"$log" || fail source-download
tar -xzf "$work/source.tar.gz" -C "$root/production" --strip-components=1 --no-same-owner
echo 'ok production-source'

# RDS 서버 인증서를 검증할 CA 묶음. digest는 API image가 쓰는 것과 같은 파일에서 온다.
download rds-ca https://truststore.pki.rds.amazonaws.com/ap-northeast-2/ap-northeast-2-bundle.pem \
  "$(awk '$2 ~ /bundle\.pem$/ { print $1 }' "$root/production/apps/api/docker/rds-ca-bundle.sha256")" "$root/rds-ca.pem"
chmod 0644 "$root/rds-ca.pem"
echo 'ok rds-ca'

# k6 전용 사용자와 나가는 연결 규칙
id dormduri-k6 >/dev/null 2>&1 || useradd --system --home-dir /var/empty --shell /sbin/nologin dormduri-k6
sed "s/__REFERENCE_ADDRESS__/$(value LOAD_TEST_REFERENCE_ADDRESS)/" "$here/load-egress.nft" >"$root/load-egress.nft"
quiet egress-rules nft -f "$root/load-egress.nft"

# network interface에 붙은 /28 여덟 개(주소 128개)를 이 host의 주소로 받는다. k6에는 범위(a-b)로 준다.
token=$(curl --fail --silent -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 300')
metadata() { curl --fail --silent -H "X-aws-ec2-metadata-token: $token" "http://169.254.169.254/latest/meta-data/$1"; }
mac=$(metadata mac) || fail metadata
prefixes=$(metadata "network/interfaces/macs/$mac/ipv4-prefix") || fail prefixes
[ "$(printf '%s\n' "$prefixes" | wc -l)" = 8 ] || fail prefix-count
for prefix in $prefixes; do
  case "$prefix" in */28) ;; *) fail prefix-size ;; esac
  ip route replace local "$prefix" dev lo
done
printf '%s\n' "$prefixes" | node -e '
  const ranges = require("node:fs").readFileSync(0, "utf8").trim().split("\n").map((prefix) => {
    const parts = prefix.split("/")[0].split(".").map(Number);
    return parts.join(".") + "-" + [...parts.slice(0, 3), parts[3] + 15].join(".");
  });
  process.stdout.write(ranges.join(",") + "\n");' >"$root/local-ips"
echo 'ok load-addresses'
echo 'ok setup'
