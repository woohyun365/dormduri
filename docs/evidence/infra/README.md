# Infra evidence

로컬 rehearsal·image build·운영 후보 infra의 개선 근거 기록입니다. 현재 규칙과 동작은 owner 문서가 소유합니다.

- 로컬 Docker 자원 정리·label·임시 PostgreSQL: [로컬 환경 runbook](../../../infra/rehearsal/runbooks/local-environments.md)
- Full-stack rehearsal 실행·정리: [full-stack runbook](../../../infra/rehearsal/runbooks/full-stack.md)
- 회원 Web 배포 순서: [Web 단계 배포](../../../infra/release/runbooks/web-stage-deploy.md#web을-바꾸는-순서)
- 부하 시험 환경: [부하 시험 구성 요소](../../../infra/load-test/README.md)
- Artifact builder: local OCI build는 Web CD build가 대체해 지웠고([Web 단계 배포](../../../infra/release/runbooks/web-stage-deploy.md)),
  남은 builder 정리는 [로컬 환경 runbook](../../../infra/rehearsal/runbooks/local-environments.md#builder-cache)

| 문서                                                                   | 기록                                                                                                                        |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| [인증 부하 시험 evidence](./load-test-auth-evidence.md)                | 운영과 같은 크기의 일회용 환경에서 동시 100명·237명의 인증 응답, 먼저 막힌 곳, 비밀번호 대입과 주소 단위 제한, 재지 못한 것 |
| [Redis가 필요한지 본 부하 evidence](./load-test-redis-evidence.md)     | 도입을 검토할 기준 다섯의 값과 확인하지 못한 둘, 실시간 연결 237개의 유지와 알림 도착, 다시 잴 조건                         |
| [공개 화면 재사용 evidence](./public-page-reuse-evidence.md)           | 방문이 몰리면 로그인까지 느려지던 원인, 세 방법의 CPU 비교, ingress가 화면과 파일을 저장한 전후 값, 저장하며 지킨 것        |
| [로컬 Docker 자원 정리 evidence](./local-docker-resources-evidence.md) | Full-stack image·ingress fixture 이전 판·artifact builder cache가 쌓이던 원인, 정리 전후 수치, 공통 label, 기각한 대안      |
| [회원 Web 배포 중 끊김 evidence](./web-deploy-gap-evidence.md)         | 실시간 연결이 열려 있으면 배포가 16초 끊기던 원인, 대안 일곱의 측정, 끊지 않는 전환의 전후 수치                             |
