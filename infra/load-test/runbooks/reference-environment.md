# 부하 시험 참조 환경 만들기와 지우기

부하 시험 한 회차의 AWS 환경을 만들고, 점검하고, 지우는 순서입니다. 구성과 운영과 다른 점, 단가는
[`infra/load-test/README.md`](../README.md)가 가집니다. 부하 script와 판정은 이 문서에 없습니다.

- 만들기와 지우기는 Owner가 console에서 합니다. Agent가 하려면 행동마다 Owner 승인을 받습니다.
- 요금은 묶음을 만든 때부터 지울 때까지 나옵니다. 부하를 보내지 않아도 나옵니다.
- 전체를 켠 때부터 12시간 안에 끝내고, 못 끝내면 지운 뒤 새 회차로 다시 합니다.
- 참조 host를 먼저 만들었으면 그때부터 32시간 안에 지웁니다. **자동으로 지워지지 않습니다.** 부하를 하지 않기로 해도 요금이 나오므로
  사람이 [6. 지우기](#6-지우기owner)를 해야 끝납니다.

## 용어

| 말                | 뜻                                                                             |
| ----------------- | ------------------------------------------------------------------------------ |
| 묶음(스택, Stack) | CloudFormation이 template 하나로 함께 만들고 함께 지우는 resource 모음         |
| 회차 id           | 영문 소문자와 숫자 6~12자. 묶음의 resource 이름과 tag에 붙음(예: `r20270105a`) |
| 참조 host         | 운영 host와 같은 크기의 서버. 부하를 받는 쪽                                   |
| 부하 host         | k6가 도는 서버. 명령은 대부분 여기서 침                                        |
| 운영자 자리       | Owner나 agent의 개발 머신. 읽기 전용 AWS CLI profile이 있음                    |

## 기록 규칙

화면에 나온 account ID, IP 주소, endpoint, instance ID, ARN, secret은 기록·PR·이슈에 적지 않습니다. 이 문서의 script는 이 값을 화면에
내지 않지만 console과 묶음의 출력(Outputs)에는 보입니다. 기록에는 회차 id, 만든·지운 시각, 잰 판의 commit과
image digest, 단계별 `ok`·`FAILED` 줄, 판정 줄만 남깁니다. 표본 파일을 저장소에 옮기기 전에 IPv4, 숫자 12자리,
`arn:aws:`가 없는지 찾습니다.

## 1. 만들기 전 확인(Owner)

Region은 모두 **아시아 태평양(서울) ap-northeast-2**입니다.

1. 비용 장부: 앞 회차까지의 장부로 `node infra/load-test/scripts/cost-ledger.mjs <장부 JSON>`을 돌립니다. `ok`가 아니면 만들지 않습니다.
2. EC2 자리: **Service Quotas > AWS 서비스 > Amazon EC2**에서 `Running On-Demand Standard (A, C, D, H, I, M, R, T, Z) instances`의 적용된
   할당량이 2 vCPU 이상 남았는지 봅니다. `c7g.large` 하나가 2 vCPU입니다.
3. 탄력 IP 자리: 같은 화면의 `EC2-VPC Elastic IPs`가 지금 쓰는 수보다 1 이상 큰지 봅니다.
4. 주소 자리: **VPC > 서브넷(Subnets)**에서 기본 VPC의 `ap-northeast-2a` 서브넷을 고르고 사용 가능한 IPv4 주소가 300개 이상인지
   봅니다. 부하 host가 연속된 16개 묶음 여덟을 씁니다. 수가 넉넉해도 묶음이 이어져 있지 않으면 만들기가 실패할 수 있고, 그때는
   아래 [만들기가 실패했을 때](#만들기가-실패했을-때)를 따릅니다.
5. 망 연결: **Lightsail > 계정(Account) > 고급(Advanced)**에서 서울의 VPC 피어링이 켜져 있는지 봅니다. 운영이 이미 쓰므로 켜져 있어야
   하고, 여기서 바꾸지 않습니다.

확인: 다섯이 모두 맞습니다. 하나라도 다르면 만들지 않고 무엇이 모자란지 적습니다.

## 2. 묶음 만들기(Owner)

1. 운영자 자리의 터미널에서 회차 SSH key를 만듭니다. 끝나면 지우는 key라 암호를 두지 않습니다.

   ```sh
   mkdir -m 700 ~/dormduri-load-test-key
   ssh-keygen -q -t ed25519 -N '' -C '' -f ~/dormduri-load-test-key/id_ed25519
   cut -d' ' -f1,2 ~/dormduri-load-test-key/id_ed25519.pub
   ```

2. **CloudFormation > 스택(Stacks) > 스택 생성(Create stack) > 새 리소스 사용(With new resources)**을 누릅니다.
3. **템플릿 파일 업로드(Upload a template file)**로 `infra/load-test/stack.template.json`을 올리고 **다음**을 누릅니다.
4. 스택 이름은 `dormduri-load-test-<회차 id>`입니다. 파라미터를 채웁니다.

   | 파라미터              | 값                                                                          |
   | --------------------- | --------------------------------------------------------------------------- |
   | RunId                 | 회차 id                                                                     |
   | Scope                 | 참조 host를 먼저 채우려면 `host`(기본값), 한 번에 모두 만들려면 `all`       |
   | VpcId                 | 기본 VPC                                                                    |
   | LoadSubnetId          | 기본 VPC의 `ap-northeast-2a` 서브넷                                         |
   | DatabaseSubnetIds     | 기본 VPC의 서브넷 둘 이상. 가용 영역이 서로 다르고 하나는 `ap-northeast-2a` |
   | ReferenceSshPublicKey | 1번의 마지막 명령이 낸 한 줄                                                |
   | LoadHostImageId       | 그대로 둠                                                                   |

5. 옵션 화면의 **스택 실패 옵션(Stack failure options)**은 **모든 스택 리소스 롤백(Roll back all stack resources)**으로 둡니다. 태그에
   키 `dormduri-load-test`, 값에 회차 id를 하나 더합니다.
6. `Scope`가 `all`이면 [운영 배포를 막는 구간](#운영-배포를-막는-구간)의 1번을 먼저 합니다. 마지막 화면에서 "사용자 지정 이름을 가진
   IAM 리소스를 생성할 수 있음"에 표시하고 **전송(Submit)**을 누릅니다. 이름이 정해진 role 하나를 만들기 때문입니다.
7. 만든 시각을 UTC로 장부에 적습니다. 요금은 이때부터 셉니다. `Scope`가 `host`면 `hostCreatedAt`에 적고 `createdAt`은 `null`로 두며,
   그때부터 32시간 뒤를 지우기 알림으로 달력에 넣습니다. `all`이면 `createdAt`에 적습니다.

확인: 스택 상태가 `CREATE_COMPLETE`입니다. DB 때문에 10~20분 걸릴 수 있고, `Scope`가 `host`면 DB가 없어 더 빨리 끝납니다.

### 참조 host만 먼저 만들었을 때

새 참조 host에는 CPU burst가 거의 없습니다. 아무것도 띄우지 않고 약 20시간 두어 채운 뒤 나머지를 더합니다.

1. 운영자 자리에서 남은 burst를 읽습니다.

   ```sh
   AWS_PROFILE=<관리 profile> node infra/load-test/scripts/account-checks.mjs host-burst --run <회차 id>
   ```

   `HOST_BURST enough …`일 때만 이어 갑니다. `short`나 `unknown`이면 바꾸지 않습니다. `the metric could not be read`면 login과 회차 id를
   보고 다시 읽습니다. 참조 host는 만든 지 31시간에 멈추므로, 20시간이 지나 바꾸면 전체를 쓸 시간이 11시간보다 짧아집니다. 남은
   시간에 시험을 끝낼 수 없으면 바꾸지 않고 지웁니다.

2. [운영 배포를 막는 구간](#운영-배포를-막는-구간)의 1번을 합니다. 이어 **CloudFormation > 스택**에서 이 회차의 스택을 고르고
   **업데이트(Update)**를 누릅니다. **기존 템플릿 사용(Use existing template)**을 고릅니다.
3. `Scope`만 `all`로 바꾸고 나머지 파라미터는 그대로 둡니다. IAM 표시는 만들 때와 같습니다.
4. 마지막 화면의 변경 사항에 `ReferenceHost`가 없는지 봅니다. 있으면 채운 burst를 잃을 수 있으므로 전송하지 않습니다.
5. 전송한 시각을 UTC로 장부의 `createdAt`에 적습니다. 12시간과 부하 실행기의 `--created-at`은 이 시각부터 셉니다.

확인: 스택 상태가 `UPDATE_COMPLETE`입니다. 실패해 `UPDATE_ROLLBACK_COMPLETE`가 되면 더하던 것만 지워지고 참조 host는 남아 요금이
이어집니다. 원인을 고칠 수 없으면 지웁니다.

### 만들기가 실패했을 때

1. **이벤트(Events)**에서 처음 실패한 resource의 종류와 이유를 적습니다(식별자는 뺍니다).
2. 상태가 `ROLLBACK_COMPLETE`가 될 때까지 기다렸다가 [6. 지우기](#6-지우기owner)를 그대로 합니다. 실패한 묶음도 지워야 끝납니다.
3. 주소 묶음 때문이면 같은 가용 영역에 이어진 자리가 있는지 확인하기 전에 다시 만들지 않습니다.

## 운영 배포를 막는 구간

부하는 지금 운영에서 도는 판을 재야 합니다. 전체를 켜기 직전에 재는 판을 정하고, 그때부터 첫 단계를 시작할 때까지(약 1시간 30분)
운영에 배포하지 않습니다.

1. 전체를 켜기(`Scope`가 `all`인 만들기나 업데이트) 직전에 도는 배포가 없는지 보고, 배포를 맡은 사람에게 막는 구간의 시작을 알립니다.
   가장 최근 배포 기록의 commit과 digest가 재는 판입니다. `run.env`에 이 판을 적습니다.
2. 첫 단계를 시작하기 직전에 가장 최근 배포 기록이 `run.env`와 같은지 다시 봅니다. 다르면 시작하지 않고 Owner에게 묻습니다. 준비가
   끝난 참조 host는 다른 판으로 바꿀 수 없으므로, 새 판을 재려면 묶음을 지우고 새 회차로 합니다.
3. 첫 단계가 시작되면 막는 구간이 끝났다고 알립니다. 그 뒤의 배포는 막지 않고, 재는 판도 바뀌지 않습니다.
4. 결과에는 `run.env`의 `LOAD_TEST_PRODUCTION_COMMIT`과 digest 다섯을 잰 판으로 적습니다. 도중에 배포가 있었으면 그 시각도 적습니다.

## 3. 부하 host 준비

1. **Systems Manager > 세션 관리자(Session Manager) > 세션 시작(Start session)**에서 이 회차의 부하 host를 골라 연결하고 root로
   바꿉니다: `sudo -i`
2. 도구를 받습니다. `<도구 commit>`은 이 구성 요소가 든 `dev`나 `main`의 commit입니다.

   ```sh
   install -d -m 0755 /opt/dormduri-load-test/tools && cd /opt/dormduri-load-test
   curl -fsSL https://codeload.github.com/<소유자>/<저장소>/tar.gz/<도구 commit> | tar -xz -C tools --strip-components=1 --no-same-owner
   ```

3. 회차 값을 `/opt/dormduri-load-test/run.env`에 적습니다. 열한 줄이고 secret은 없습니다. 주소·endpoint·ARN은 스택의
   **출력(Outputs)**에, digest와 commit은 가장 최근 배포 기록(GitHub Release)에 있습니다.

   ```text
   LOAD_TEST_RUN_ID=
   LOAD_TEST_REPOSITORY=<소유자>/<저장소>
   LOAD_TEST_PRODUCTION_COMMIT=
   LOAD_TEST_REFERENCE_ADDRESS=
   LOAD_TEST_DATABASE_HOST=
   LOAD_TEST_DATABASE_SECRET_ARN=
   LOAD_TEST_WEB_DIGEST=
   LOAD_TEST_INGRESS_DIGEST=
   LOAD_TEST_API_DIGEST=
   LOAD_TEST_API_MIGRATE_DIGEST=
   LOAD_TEST_OBSERVABILITY_CONFIG_DIGEST=
   ```

   `LOAD_TEST_PRODUCTION_COMMIT`은 API 배포 기록의 commit입니다. Web 배포 기록의 commit과 다르면 두 commit 사이에
   `infra/user-host/`가 바뀌지 않았는지 보고, 바뀌었으면 시험을 멈추고 어느 판으로 맞출지 정합니다.

4. 도구와 차단 규칙을 놓습니다.

   ```sh
   cd tools/infra/load-test/scripts && bash load-host-setup.sh
   ```

   확인: 마지막 줄이 `ok setup`입니다. `FAILED step=…`이면 `/opt/dormduri-load-test/setup.log`를 봅니다.

5. 개인키를 화면에 보이지 않게 넣습니다. 운영자 자리에서 한 줄로 복사합니다: `base64 < ~/dormduri-load-test-key/id_ed25519 | tr -d '\n' | pbcopy`

   ```sh
   read -rs key    # 붙여 넣고 Enter. 화면에는 아무것도 보이지 않습니다.
   (umask 077; printf '%s' "$key" | base64 -d > /opt/dormduri-load-test/inputs/ssh/id_ed25519); unset key
   ssh-keygen -y -f /opt/dormduri-load-test/inputs/ssh/id_ed25519 >/dev/null && echo 'key ok'
   ```

   `key ok`를 본 뒤 운영자 자리의 key와 클립보드를 지웁니다: `rm -r ~/dormduri-load-test-key; pbcopy </dev/null`

## 4. 참조 host 준비

부하 host의 같은 root shell, 같은 디렉터리에서 합니다.

```sh
aws secretsmanager get-secret-value --region ap-northeast-2 --query SecretString --output text \
  --secret-id "$(sed -n 's/^LOAD_TEST_DATABASE_SECRET_ARN=//p' /opt/dormduri-load-test/run.env)" | node run-inputs.mjs
bash prepare-reference.sh
```

확인: 첫 명령이 `run inputs written: …`을 내고, 둘째 명령의 마지막 줄이 `ok reference`입니다. 중간의 `docker-engine …` 줄은 참조 host의
Docker 판입니다. Owner가 확인한 운영 host의 판과 함께 결과에 적습니다. `FAILED step=…`이면 부하 host의
`prepare.log`와 참조 host의 `/opt/dormduri/load-test/host.log`를 봅니다. 참조 host에서 단계가 실패하면 고쳐서 이어 가지 않고 묶음을
지운 뒤 새 회차로 합니다. 절반만 된 DB로 잰 값은 쓰지 않습니다.

## 5. 시작 전 점검

1. 운영자 자리에서 공인 port와 운영 DB 값을 확인합니다. 운영 RDS 이름은 console에서 보고, 나온 줄을 복사합니다.

   ```sh
   AWS_PROFILE=<읽기 전용 profile> node infra/load-test/scripts/account-checks.mjs before-run --run <회차 id> --production-instance <운영 RDS 이름>
   ```

   `FAIL production database: …`는 운영 값이 template과 달라졌다는 뜻입니다. template을 먼저 고치고 새 회차로 합니다.

2. 부하 host에서 점검합니다. 운영 주소 둘은 화면에 보이지 않게 넣습니다.

   ```sh
   read -rs LOAD_TEST_PRODUCTION_PUBLIC_ADDRESS; read -rs LOAD_TEST_PRODUCTION_PRIVATE_ADDRESS
   export LOAD_TEST_PRODUCTION_PUBLIC_ADDRESS LOAD_TEST_PRODUCTION_PRIVATE_ADDRESS
   OPERATOR_CHECK='<1번에서 복사한 줄>' node preflight.mjs
   ```

확인: `PREFLIGHT passed 20`입니다. 하나라도 `FAIL`이면 부하를 시작하지 않습니다. 점검은 연결을 열고 닫기만 하고 운영에 요청을 보내지
않습니다. 한 시간이 지났으면 처음부터 다시 점검합니다. 두 host 가운데 하나라도 다시 시작했으면 차단 규칙이 사라졌으므로 부하를 시작하지 않고,
묶음을 지운 뒤 새 회차로 합니다. 부하 도중이었으면 먼저 부하를 멈춥니다.

## 부하

첫 단계 전에 [운영 배포를 막는 구간](#운영-배포를-막는-구간)의 2번을 합니다.

단계는 부하 host의 root shell에서 `apps/api/test/stress/reference/series.mjs`로 차례로 이어 돌립니다. 하나만 돌릴 때는 같은 디렉터리의
`run-stage.mjs`를 씁니다. 시작 명령, 순서, exit의 뜻, 표를 만드는 법은
[부하 섞음 README](../../../apps/api/test/stress/reference/README.md#돌리기)에 있습니다. 단계 실행기가 표본을 켜고 끄고 메일 수를 대조하므로
단계를 돌릴 때 아래 표본 명령을 따로 부르지 않습니다. 끝나면 `/opt/dormduri-load-test/results/`를 옮깁니다.

## 표본

실행기 없이 표본만 볼 때 씁니다. 부하 전에 켜고 부하 뒤에 끕니다. 파일은 `/opt/dormduri-load-test/samples/` 아래에 둡니다.

```sh
node samples.mjs collect --out <표본 파일>                          # Ctrl+C로 끝냄
node samples.mjs check --file <표본 파일> --from <시작> --to <끝>    # 시각은 UTC, 예: 2027-01-05T03:00:00Z
node samples.mjs statements --out <query 파일>
node samples.mjs aws --from <시작> --to <끝> --out <지표 파일>        # 단계가 끝나고 10분 뒤
```

`SAMPLES incomplete`인 구간은 판정에 쓰지 않습니다. `AWS_METRICS incomplete`면 몇 분 뒤 다시 받고, `complete`가 될 때까지 지우지
않습니다. 단, 아래 멈춤 조건에 걸리면 지표보다 지우기가 먼저입니다.

## 멈추는 조건

- 점검이나 표본 확인이 실패했습니다.
- 단계가 exit 3으로 끝났습니다. 가짜 메일 서버가 받은 수가 API가 센 수와 맞지 않는다는 뜻입니다([맞는 범위](../../../apps/api/test/stress/reference/README.md#돌리기)).
- 운영 경보가 울리거나 운영 host·DB의 지표가 움직였습니다. 부하를 먼저 멈춘 뒤 원인을 봅니다. 단, 그 시각에 운영 배포가 돌고 있었으면
  배포 때문일 수 있으므로 멈추지 않고 봅니다. 배포가 끝나고 30분 뒤에도 이어지면 멈춥니다.
- 묶음을 전체로 켠 지 11시간, 또는 먼저 만든 참조 host가 31시간이 지났거나 장부 판정이 `stop`입니다. 바로 지웁니다.
- 장부 판정이 `ask`입니다. 이번 회차는 끝내되 새 회차는 Owner에게 묻고 시작합니다.

부하는 단계 실행기나 `bash run-k6.sh run …`으로만 켭니다. 이어 돌리는 script를 먼저 끝내야 다음 단계가 시작되지 않습니다. k6만 멈추면
다음 단계로 넘어갑니다. 부하 host에서 다음을 칩니다.

```sh
systemctl stop --no-block dormduri-load-series; pkill -u dormduri-k6
sleep 5; systemctl is-active dormduri-load-series; pgrep -c -u dormduri-k6    # inactive와 0
```

이렇게 멈추면 그 단계의 되돌리기와 메일 대조가 돌지 않으므로 그 단계는 무효입니다. 이어 가려면 참조 host를 처음 모양으로 되돌리고
[5. 시작 전 점검](#5-시작-전-점검)을 다시 통과합니다. 되돌리는 명령은 부하 host의 `infra/load-test/scripts/`에서 칩니다.

```sh
on_reference() { node --input-type=module -e "import { readRunEnvironment, referenceCommand } from './run-context.mjs';
  process.stdout.write(await referenceCommand(readRunEnvironment(), process.argv[1]));" "$1"; }
on_reference stop-notifications    # 알림을 만드는 명령이 없으면 실패하며, 그대로 이어 갑니다
on_reference api-single            # API 하나, 기본 보낼 곳. 끝 줄이 ok api-single이어야 합니다
```

메일 지연을 바꾸는 단계(`mail-delay-*`)나 API 설정을 바꾸는 단계(`threadpool-8`)를 멈췄으면 단계 실행기로 바로 이어 가지 않습니다. 이어 돌리는
script를 같은 계획으로 다시 켜면 멈춘 단계가 바꾼 메일 지연과 API 설정을 먼저 되돌립니다.

## 6. 지우기(Owner)

참조 host만 있는 묶음도 순서와 명령이 같습니다. 이때는 옮길 표본이 없으므로 2번부터 합니다.

1. 표본·지표 파일을 옮겼는지 봅니다. 지우면 다시 받을 수 없습니다.
2. **CloudFormation > 스택**에서 이 회차의 스택을 고르고 **삭제(Delete)**를 누릅니다. RDS snapshot은 남기지 않게 되어 있습니다.
3. 상태가 `DELETE_COMPLETE`가 되면 지운 시각을 UTC로 장부에 적습니다.
4. 운영자 자리에서 남은 것을 셉니다. CloudFormation·EC2·IAM 목록까지 읽으므로 Owner가 관리 permission set의 session으로 돌립니다. Agent의
   읽기 전용 permission set은 이 목록을 읽지 못해 `모름`이 나옵니다. 이 script는 조회만 합니다.

   ```sh
   AWS_PROFILE=<관리 profile> node infra/load-test/scripts/account-checks.mjs after-delete --run <회차 id>
   ```

   확인: `REMAINING zero run=<회차 id>`이고 회차 id가 맞습니다. `모름`이나 `unknown`은 0이 아닙니다. 조회가 실패했으면 login을 다시 하고,
   `no deleted stack of this run`이면 회차 id나 profile이 틀렸는지 보고 한 번 더 셉니다. DB가 관리하던 secret과
   network interface는 몇 분 늦게 사라질 수 있습니다.

### 삭제가 실패했을 때

`DELETE_FAILED`면 요금이 계속 나옵니다. 아래 순서로 console에서 지우고 다시 스택 **삭제**를 누릅니다. 이름에
`dormduri-load-test-<회차 id>`가 있는 것만 지웁니다.

1. EC2 instance를 종료합니다.
2. RDS instance를 지웁니다. 최종 snapshot은 만들지 않고 자동 백업도 보존하지 않습니다.
3. Lightsail instance를 지웁니다.
4. 탄력 IP를 릴리스합니다.
5. network interface, 보안 그룹, DB subnet group, DB parameter group을 지웁니다.
6. log group과 role을 지웁니다.

끝나면 `after-delete`를 다시 돌립니다. `REMAINING zero`가 나올 때까지 회차는 끝난 것이 아닙니다.
