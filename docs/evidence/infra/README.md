# Infra evidence

로컬 rehearsal·image build·운영 후보 infra의 개선 근거 기록입니다. 현재 규칙과 동작은 owner 문서가 소유합니다.

- 로컬 Docker 자원 정리·label·임시 PostgreSQL: [로컬 환경 runbook](../../../infra/rehearsal/runbooks/local-environments.md)
- Full-stack rehearsal 실행·정리: [full-stack runbook](../../../infra/rehearsal/runbooks/full-stack.md)
- 회원 Web 배포 순서: [Web 단계 배포](../../../infra/release/runbooks/web-stage-deploy.md#web을-바꾸는-순서)
- Artifact builder: local OCI build는 Web CD build가 대체해 지웠고([Web 단계 배포](../../../infra/release/runbooks/web-stage-deploy.md)),
  남은 builder 정리는 [로컬 환경 runbook](../../../infra/rehearsal/runbooks/local-environments.md#builder-cache)

| 문서                                                                   | 기록                                                                                                                   |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [로컬 Docker 자원 정리 evidence](./local-docker-resources-evidence.md) | Full-stack image·ingress fixture 이전 판·artifact builder cache가 쌓이던 원인, 정리 전후 수치, 공통 label, 기각한 대안 |
| [회원 Web 배포 중 끊김 evidence](./web-deploy-gap-evidence.md)         | 실시간 연결이 열려 있으면 배포가 16초 끊기던 원인, 대안 일곱의 측정, 끊지 않는 전환의 전후 수치                        |
