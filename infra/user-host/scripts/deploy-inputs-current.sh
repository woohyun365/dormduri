#!/usr/bin/env bash
# CD deploy job이 승인 뒤 첫 단계에서 이 실행의 image 쌍이 아직 main의 배포 입력과 같은지 본다(runbook 대기 실행 규칙).
# usage: deploy-inputs-current.sh <이 실행 commit> <main ref> [web|api|backoffice]
# 세 번째 인자는 단계다(기본 web: web-cd, api: api-cd, backoffice: backoffice-cd). main은 dev 승격을 merge commit으로 받으므로 history가 아니라 두
# commit의 배포 입력 tree를 비교한다(pathspec `git log`는 merge를 건너뛰고 dev 쪽 commit을 낸다). 같으면 exit 0, 다르면 1(더
# 새 실행을 승인한다), 모르는 단계와 git 오류는 2.
# 경로 목록은 상위 배포 workflow가 서비스를 부르는 배포 입력 경로(원본 infra/release/scripts/deploy-plan.mjs SERVICES)이고,
# `!` 제외 경로는 git `:(exclude)`다.
set -euo pipefail

run=${1:?the run commit}
main=${2:?the main ref}
case "${3:-web}" in
  web | api | backoffice) ;;
  *)
    echo "unknown stage: ${3}" >&2
    exit 2
    ;;
esac
# 경로 목록은 배포 계획의 서비스별 배포 입력(git pathspec)이다.
list=$(node "$(dirname "${BASH_SOURCE[0]}")/../../release/scripts/deploy-plan.mjs" paths "${3:-web}") || exit 2
paths=()
while IFS= read -r path; do paths+=("$path"); done <<<"$list"
set +e
git diff --quiet "$run" "$main" -- "${paths[@]}"
code=$?
set -e
case "$code" in
  0) echo "deploy inputs of this run are the same as $main" ;;
  1)
    echo "main has a newer deploy input change than this run; reject this run and approve the newer one" >&2
    exit 1
    ;;
  *)
    echo "could not compare the deploy inputs (git exit $code)" >&2
    exit 2
    ;;
esac
