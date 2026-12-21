#!/usr/bin/env bash
# 부하 host에서 k6를 부르는 유일한 길. root로 부르고 인자는 k6에 그대로 간다. 전용 사용자로 돌려 나가는 연결 규칙을 받게 하고,
# 참조 환경 인증서만 믿게 한다. SSL_CERT_FILE만 주면 k6(Go)가 host의 인증서 디렉터리도 읽어 운영 인증서까지 믿으므로 빈
# 디렉터리를 함께 준다. 이미 준 K6_* 환경 변수는 그대로 간다.
set -euo pipefail
root=/opt/dormduri-load-test
exec runuser -u dormduri-k6 -- env HOME=/var/empty K6_NO_USAGE_REPORT=true \
  SSL_CERT_FILE="$root/reference-ca.pem" SSL_CERT_DIR="$root/no-certificates" "$root/bin/k6" "$@"
