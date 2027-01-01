# Eval runner

agent orchestration 평가 trial을 같은 조건에서 다시 돌리는 수동 도구입니다. 명령은 `build`(trial image)와 `run`(trial
실행) 둘입니다. CI는 이 도구를 실행하지 않고, `*.test.mjs`만 `ops-tooling` project의 repo-policy suite가 실행합니다. test는
docker와 API 없이 fake executor, 호출을 기록하는 fake `docker` client(`fixtures/fake-docker.mjs`), 합성 task
하나(`fixtures/synthetic-task/`)를 씁니다.

## 명령

```bash
node scripts/ops/eval/eval-runner.mjs build --base <40-hex sha> --claude-version <x.y.z> \
  [--install-command '<command>'] [--checkout <path>] --output <dir>

node scripts/ops/eval/eval-runner.mjs run --conditions <conditions.json> \
  --spec <spec.json> --image <sha256:digest> [--spec ... --image ...] \
  --run-id <[a-z0-9]{1,24}> --env-file <file> --spend-limit-usd <usd> --output <dir> [--concurrency 1|2]
```

- `--output`은 필수이고 기본 위치가 없습니다. 저장소 밖이거나, workspace layout manifest의 ignored root 아래(`.plans`와
  `.artifacts/state` 같은 기록 자리는 빼고, `scripts/artifacts/paths.mjs`의 override 규칙)이거나, 계획 단위의 증거 자리
  `work/` 아래여야 합니다. 추적 경로는 거부합니다.
- 계획 단위의 `work/`는 그 단위에 `plan.md`가 있을 때만 받습니다(`scripts/artifacts/workspace-layout.mjs`의 규칙). `work/`
  자체와 `.plans/`의 다른 자리는 `output-location`으로 거부합니다. 경로는 적은 글자로 보고 symlink를 풀지 않습니다.
- `--env-file`은 checkout 밖, 권한 600, `ANTHROPIC_API_KEY=<값>` 한 줄이어야 합니다. 오류 문장과 출력에 key 값을 쓰지
  않고, docker client에는 key를 이름(`--env ANTHROPIC_API_KEY`)으로만 넘겨 값이 인자 목록에 남지 않습니다.
- stdout은 JSON 하나입니다. exit 0은 끝남, 1은 run 멈춤(key 유출·mask 실패·지출 guard·같은 원인 invalid 둘·`down -v`
  실패) 또는 build 실패, 2는 입력 거부(stderr JSON)입니다.

## Image(`build`)

- 저장소 사본: checkout을 `git clone --no-local`(파일 복사가 아니라 git 전송이라 checkout의 keep pack·alternates를
  가져오지 않음)로 받고 base commit을 checkout한 뒤 remote·다른 ref·reflog를 지우고 `gc --prune=now`로 base 뒤 object를
  없앱니다. 남은 commit object가 모두 base거나 그 조상인지 확인하고, 아니면 `copy-history`로 멈춥니다. 사본에는 base를 가리키는 branch `eval-base` 하나만 남습니다(실행
  전 preflight가 branch를 요구합니다). 사본 경로는 checkout 밖 임시 디렉터리이고 build 뒤
  지웁니다.
- Node pin: 사본에서 `apps/api/docker/Dockerfile`, `infra/deploy/api/Dockerfile` 순으로 처음 있는 일반 파일의
  `ARG NODE_IMAGE=` 줄을 읽어 `--build-arg NODE_IMAGE=<값>`으로 넘깁니다. 파일이 없음(`node-pin-file`), 그 줄이 하나가
  아님(`node-pin-lines`), 값이 `node:<판>-<변형>@sha256:<64 hex>` 꼴이 아님(`node-pin-form`), `<판>`이 사본
  `.node-version`과 다름(`node-pin-version`)이면 docker build 전에 거부합니다(exit 2). 그래서 Node를 올리기 전 base도 그
  base의 Node로 빌드합니다. `Dockerfile`의 `NODE_IMAGE` 기본값은 앱 Dockerfile pin과 같은 값이고 test가 묶습니다.
- image: 위 Node pin, git, 사본의 `packageManager` pnpm, 빌드 인자 판의 Claude Code CLI(저장소 dependency가 아님), 빌드
  단계 install 명령(기본 `pnpm install --frozen-lockfile`). runner 파일은 `/opt/eval`, 사본은 `/work/repo`이고 실행
  사용자는 `node`, HOME은 빈 `/eval-home`입니다.
- label: `dormduri.eval.base-sha`, `dormduri.eval.build-input`(runner digest·CLI 판·install 명령의 정렬 JSON),
  `dormduri.eval.node-image`(쓴 Node pin). runner digest는 이 디렉터리의 test·fixture·문서·dot 파일을 뺀 파일 전부의
  digest입니다. `run` 검사 3은 앞의 두 label을 spec과 대조합니다.
- 출력: `--output` 아래 `build-<base 12>-<image 12>.json`(`schemas/build.schema.json`, 읽은 pin 파일 경로와 값 포함).

## 실행 조건(`run`)

- `conditions.json`(`schemas/conditions.schema.json`)은 단계(`e1`·`e2`·`e3`·`e4`·`codex`)의 spec 목록과 sha256, 단계
  행 값(빌드 입력·platform·자원 상한·Parent model·effort·권한 모드), base commit별 image digest 칸, 동시 수, run 순서를
  담습니다. trial spec은 `schemas/spec.schema.json`이고 내용 주소 field의 경로는 spec 파일 기준 상대 경로입니다.
- trial마다 compose를 띄우기 전에 다음을 검사하고, 하나라도 어긋나면 `invalid`(`condition-drift`)로 적고 compose와
  executor를 부르지 않습니다.
  1. 목록의 spec 파일이 모두 기록한 sha256과 같고 schema를 지키며, 같음 묶음과 단계 행 값이 맞습니다. `e1` 기록은 spec
     하나이고 같음 묶음이 없습니다.
  2. 받은 spec의 sha256이 목록에 있습니다.
  3. 받은 image digest가 그 base commit 칸과 같고, image label이 spec과 같으며, 실행 중인 runner digest가 spec의 runner
     digest와 같습니다.
  4. 지시문·arm 정의 diff·Owner 답 고정표·숨긴 test·trial 입력 파일의 sha256이 spec과 같습니다. 이후 단계는 이때 읽은
     내용만 씁니다.
- 같음 묶음: (task, arm)은 반복 밖 field 전부, `e2`·`codex`는 base commit 전부와 subject마다 arm `a`·`b`·`c`의
  `criteria`, `e3`·`e4`는 task마다 base commit·답 고정표·금지 문자열·숨긴 test·scope 기준·지시문이 같아야 합니다.
- `--concurrency`는 1 또는 2이고 기록의 동시 수와 같아야 하며, trial 순서는 기록의 run 순서(spec sha256으로 찾은 목록
  항목의 자리)를 따라야 합니다. 같은 내용의 spec은 경로가 달라도 한 run에 두 번 줄 수 없습니다(`trial-duplicate`).

## Executor 입력

executor(`claude -p`)가 받는 값은 spec field와 runner 판 상수(`constants.mjs`)에서만 옵니다.

| 경로           | 값                                                                                                                                                                                                                               |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 인자           | `-p --output-format stream-json --verbose`, spec의 `--model`·`--effort`·`--permission-mode`, spec 비용 상한의 `--max-budget-usd`, 답 경로 `--mcp-config /opt/eval/container/mcp.json --permission-prompt-tool mcp__eval__answer` |
| prompt         | spec 지시문 파일 내용(stdin)                                                                                                                                                                                                     |
| env            | key, `DATABASE_URL`(sidecar), `HOME=/eval-home`. 컨테이너 process는 image env에 이 셋을 더해 봅니다                                                                                                                              |
| 복사·적용 파일 | spec `trialInputs`(kind `copy`는 `target`에 쓰고, `apply`는 `git apply`)를 model 호출 전에 사본에 넣습니다                                                                                                                       |
| compose        | `compose.yml`: trial과 DB sidecar(dev compose와 같은 postgres pin, data는 tmpfs, port 없음), trial의 PID 1은 부모를 잃은 process를 거두는 init, 출력 bind mount 하나(`/eval-out`), spec `cpus`·`mem_limit`, `linux/arm64`        |
| 질문 답        | `container/answer-server.mjs`(MCP permission prompt tool)가 질문을 `/eval-out/exchange/`에 쓰면 host runner가 답 고정표로 답합니다. 표에 없는 질문은 기본 답을 받고 따로 셉니다. 질문이 아닌 permission 요청은 거부합니다        |

## Trial 흐름과 판정

시도마다 compose 기동 → 입력 적용 → preflight → `claude -p` → 판정 → 산출 diff 수집 → 숨긴 test →
`docker compose -p eval-<run>-<trial> down -v` 순이고, 시도가 끝나면 key 검사 → mask → 반출입니다. 정리는 그 `down -v`
하나이고 전역 정리 명령은 없습니다. `down -v`는 시도 중 오류가 나도 돌고, 실패하면 그 시도는 `invalid`(`cleanup-error`)이며
재시도하지 않고 run을 멈춥니다(같은 이름의 compose project가 남아 있을 수 있음).

| 상태      | 사유                                                                                                                                                                                                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `invalid` | `condition-drift`, preflight 실패(`preflight-node`·`-pnpm`·`-key`·`-host-db`·`-db-url`·`-claude`·`-error`), `rate-limit`, `answer-leak`, `transcript-shape`, `permission-mode-fallback`, `input-apply`, `hidden-test-error`(숨긴 test를 돌리지 못함), `backend-error`, `output-entry`, `cleanup-error` |
| `failure` | `cap`(시간 상한 kill, 결과 subtype `error_max_budget_usd`, 보고 비용이 상한 초과), `hidden-test`(상한을 넘긴 숨긴 test는 detail `time cap`, signal로 끝난 것은 그 signal 이름), `executor-error`, `collect-error`                                                                                      |
| `success` | 숨긴 test 통과(숨긴 test가 없는 spec은 오류 없는 결과)                                                                                                                                                                                                                                                 |

- preflight(컨테이너 안): Node 판이 사본 `.node-version`, pnpm 판이 `packageManager`와 같고, key 변수가 비지 않았고, env에
  host DB(`host.docker.internal`·`localhost`·`127.0.0.1`의 5432) URL이 없으며 `DATABASE_URL`이 sidecar를 가리키고,
  workflow arm이면 `claude:preflight`가 exit 0·diagnostic 0·branch 있음입니다. 실패하면 model을 부르지 않습니다.
- `claude:preflight` 진입: 사본 `package.json`의 `scripts["claude:preflight"]` 값을 공백으로 나눠 첫 낱말이 `node`, 둘째가
  사본 안 상대 `.mjs` 경로(`-`로 시작하는 낱말은 Node option이라 경로로 보지 않음)이고 둘째부터 shell 특수 문자(따옴표,
  `$`, `;`, `&`, `|`, `<`, `>`, backtick)가 없을 때만, shell 없이 컨테이너 Node로 둘째 낱말부터의 인자에
  `-- --mode fresh`를 붙여 부릅니다. 값이 없거나 모양이 다르면 부르지 않고 `preflight-claude`입니다. 그래서 진입 명령이
  다른 옛 base(`node scripts/agents/claude/session-preflight.mjs --json`)도 그 base의 진입으로 검사합니다.
- 입력 적용(`apply-inputs`): 입력을 넣은 직후, executor를 부르기 전에 사본 밖(사본 옆 `eval-git-*`)에 도구 전용 git
  디렉터리를 만들어 입력 tree를 적고 `{tree, gitDir}`로 답합니다. 실패하거나 답에 둘 중 하나가 없으면
  `invalid`(`input-apply`)입니다.
- 산출 수집(`collect`): `--git-dir`(필수)로 받은 그 디렉터리에 사본 파일을 다시 담고, 두 tree에서 diff와 binary 파일 목록,
  바뀐 파일 목록을 냅니다. 사본과 HOME의 git 설정, attributes·exclude 파일, hook, index 표시, replace ref는 읽지 않으므로
  executor가 그것을 바꿔도 결과가 같습니다. 사본 파일인 `.gitignore`와 `.gitattributes`는 산출물의 일부라
  따릅니다. 바뀐 파일 목록은 이름 변경으로 짝짓지 않아 옮긴 파일은 옛 경로와 새 경로가 모두 들고, 바뀐 것이 없으면
  빈 목록입니다. 수집 오류는 그때까지 `success`이던 trial만 `failure`(`collect-error`)로 바꾸고, 이미 다르게 판정된
  trial(`cap`, `executor-error` 등)은 상태와 사유가 그대로입니다. 까닭은 상태와 상관없이 `collectError`에 적고(명령이
  오류 문장 없이 끝났으면 `collect exit <수>`), `collect-error`의 detail도 같은 값입니다. 수집하지 못한 trial의 목록은
  `null`입니다(아래 "출력").
- 바뀐 파일의 Nx project: 사본 root 아래에서 그 파일에 가장 가까운, `project.json`이나 `package.json`이 있는 디렉터리의
  것입니다. 한 디렉터리에 둘 다 있으면 `project.json`을 봅니다. 이름을 읽지 못하면 디렉터리 경로를 이름으로 쓰고, 그런
  디렉터리가 없는 파일(문서, 저장소 root의 파일)은 `null`입니다. spec의 `scopeProjects`는 고쳐도 되는 project의 이름이고,
  `null`을 넣으면 project가 없는 파일을 고쳐도 된다는 뜻입니다. `container/in-container.mjs`가 export하는
  `nxProject(<저장소 root>, <root 기준 파일 경로>)`로 구하면 판정과 같은 이름을 얻습니다.
- 숨긴 test를 돌리지 못하면(없는 명령, 쓸 수 없는 test 파일 자리, 컨테이너 안 도구의 다른 오류, 답 없이 끝남) 산출물을
  판정하지 못한 것이라 `failure`가 아니라 `invalid`(`hidden-test-error`)이고 detail에 까닭을 적습니다. executor가 그 명령을
  지웠거나 test 파일 자리를 막았을 때(그 이름의 디렉터리, 쓸 수 없는 권한, 그 자리나 상위 디렉터리의 link·hard link·특수
  파일)도 같습니다. 도구가 답 없이 끝났으면 detail은 `hidden-test exit <수>`입니다. `hiddenTest`는 `null`이고
  `hidden-test.log`는 내지 않습니다.
- 숨긴 test의 자리: 쓰기 전에 사본 root에서 그 자리까지를 차례로 봅니다. 디렉터리가 아닌 첫 자리가 link, 이름이 둘 이상인
  파일(hard link), 특수 파일(FIFO, socket)이면 디렉터리도 파일도 만들지 않고 `invalid`(`hidden-test-error`)로 끝내며, detail에
  test의 자리와 걸린 자리를 적습니다. link나 hard link에 쓰면 test가 사라지거나 산출물을 덮고, 읽는 쪽이 없는 FIFO에 쓰면
  명령이 끝나지 않기 때문입니다. 무시되는 경로의 link와 모든 hard link는 `diff.patch`로 가릴 수 없습니다. 그 밖에는 없는
  디렉터리와 파일을 만들고, 같은 이름의 일반 파일은 덮어씁니다.
- 사본 index(`.git/index`)는 `.gitignore`가 무시하지만 index에 든 파일(원래 추적되던 것, `git add -f`로 넣은 것)을 더할
  때만, 도구 git 디렉터리에 복사해 읽습니다. 항목은 빈 자리에만 더하고, 이미 담은 파일이나 디렉터리와 자리가 겹치는
  항목은 버려서 그 항목이 사본 파일의 변경을 가리지 않습니다. index가 없거나 깨졌으면 무엇을 더할지 알 수 없으므로
  넘어가지 않고 `apply-inputs`와 `collect`의 오류로 끝냅니다. 입력 적용과 수집은 그때마다 사본 파일을 모두 새로 담아,
  trial마다 합쳐서 몇 초가 듭니다.
- 429: 결과의 `api_error_status`가 429이면 30·60·120초 뒤 같은 이름의 compose project를 다시 띄워
  처음부터 부르고 재시도 수를 적습니다. 네 번째 429는 `invalid`(`rate-limit`)입니다.
- 비용 상한은 trial 단위입니다. 429로 다시 돈 시도까지 합한 비용(보고하지 못한 시도는 상한)이 상한에 이르면 재시도하지
  않고, 마지막 시도 뒤 합이 상한을 넘으면 `invalid`가 아닌 결과를 `failure`(`cap`, detail `cost cap over attempts`)로
  바꿉니다. 상한에 이르게 한 429 시도가 `total_cost_usd`를 보고하지 않았으면 쓴 돈을 알 수 없으므로 재시도 없이
  `invalid`(`rate-limit`, detail `no cost report`)이고, ledger에는 그 시도를 상한 금액(`cap-bound`)으로 적습니다. 시도마다
  `--max-budget-usd`는 spec 상한 그대로라, 재시도한 trial의 합은 상한을 넘을 수 있고 ledger에는 그 합이
  남습니다.
- transcript 모양: result 줄이 있는 시도는 `type: "result"` 줄이 하나이고 JSON으로 읽히는 마지막 줄이며 system init 줄이
  하나이고 두 줄의 `session_id`가 같을 때만 그 줄로 판정합니다. 아니면 `invalid`(`transcript-shape`, detail에 result·init
  줄 수)이고, 그 result 줄은 읽지 않아 비용도 보고하지 못한 시도처럼 상한 금액으로 셉니다. result 줄이 없는 시도는 시간
  상한이면 `failure`(`cap`), 그 밖은 `failure`(`executor-error`)입니다. 답 유출 검사와 key 검사는 모양과 상관없이 합니다.
- 권한 모드: 결과 init의 `permissionMode`가 spec과 다르면(쓸 수 없는 auto가 Manual로 시작한 경우 등) `invalid`입니다.
- 답 유출: transcript 전체에서 spec 금지 문자열을 찾으면 `invalid`(`answer-leak`)입니다.
- 시간 상한: `claude -p`는 컨테이너 안 `in-container.mjs executor --seconds <spec 시간 상한> -- claude …`로 돌고, 그 wrapper가
  상한에 process group 전체에 SIGTERM, 10초 뒤 SIGKILL을 보내고 exit 124로 끝납니다(docker client에 보낸 신호는 컨테이너 안
  process에 닿지 않음). claude가 먼저 끝나도 남은 group process는 SIGKILL로 끝냅니다. 숨긴 test도 같은 방식의 runner 상한
  600초를 받습니다. host는 각 상한에 여유를 더한 backstop으로 docker client를 끝내고, 그 밖의 컨테이너 안 명령이 backstop을
  넘기면 `invalid`(`backend-error`)입니다.
- 출력 mount 항목: 어느 시도든 출력 mount에 일반 파일·디렉터리가 아닌 항목(link·FIFO·socket·device)이 남아 있으면
  `invalid`(`output-entry`)입니다.
- 지출 guard: ledger 합이 `--spend-limit-usd`의 80%에 이르면 새 trial을 띄우지 않습니다. 비용을 보고하지 못한 실행(시간
  상한 kill 등)은 그 trial 비용 상한을 비용으로 적습니다(`cost_basis` `cap-bound`). 같은 사유의 `invalid` 둘이면 멈춥니다.

## 출력

`--output/<run-id>-<trial>/`(trial은 spec sha256 앞 12자)에 다음을 씁니다. JSON은 쓰기 전에 `schemas/`로 검증합니다.

- `manifest.json`: spec 전부, spec·기록 sha256, image digest와 label, 허용 도구 목록(init `tools`), 관측 model·권한 모드,
  executor 인자, env 이름(값 없음), compose project.
- `result.json`: 상태·사유, 숨긴 test, 수집 오류(`collectError`), 산출 binary 파일 목록(경로·sha256·크기, 지운 파일은 둘 다
  null), scope 위반(`scopeProjects`에 없는 project의 변경 파일), 질문 수·표 밖 질문 수·거부한 permission 요청 수, 429
  재시도 수, 시간, workflow arm의 리뷰 runner 관측(사본의 artifacts root 아래 run plan의 mode·사유 `runPlans`, 그 아래에서
  읽지 못한 자리의 경로 `unreadRunPlans`, transcript의 `review-run` 호출 시간).
- `result.json`의 빈 목록은 보고 나서 없었다는 뜻이고, `null`은 모른다는 뜻입니다. 다만 `runPlans`는 `unreadRunPlans`도
  비었을 때만 그렇습니다(읽지 못한 자리의 run plan은 `runPlans`에 들지 않음). 산출 목록이 빠뜨릴 수 있는 변경은 아래
  "경계와 한계"에 있습니다.
- 수집하지 못했거나 수집까지 가지 않은 trial은 `binaryFiles`, `scopeViolations`, `runPlans`, `unreadRunPlans`가 모두
  `null`입니다. `scopeProjects`가 빈 spec은 scope를 검사하지 않으므로 `scopeViolations`가 늘 `null`입니다. 그래서 무엇을
  고쳤는지 모르는 trial은 `binaryFiles`가 `null`인 것으로 가립니다. `collectError`는 마지막 시도의 수집 명령이 실패했을
  때만 문자열이라, 수집까지 가지 않은 trial과 수집이 backstop을 넘긴 trial(`backend-error`, 까닭은 detail)에서는
  `null`입니다.
- `usage.json`: 시도마다 결과 메시지의 usage·비용 field 원문.
- `transcript.jsonl`(가린 뒤), `mount/exchange/`(질문·답·거부 교환 파일 가운데 일반 파일만, 가린 뒤), `diff.patch`(입력
  적용 뒤 상태 대비 산출. `--binary` 없는 text diff라 binary 파일은 `Binary files … differ` 한 줄이고 본문은 반출하지
  않음), `hidden-test.log`, 429로 다시 돈 시도는 `retried/<n>/`. 출력 mount의 다른 항목은 반출하지 않습니다.
- `mask.json`: transcript와 교환 파일마다 `node scripts/htyc.mjs common:identifier-mask` 결과(exit, 전후 sha256, 가린
  종류별 수).
- `--output/ledger.tsv`: trial마다 비용 한 줄.

반출할 파일 전부에서 key 값, API secret key 꼴(`scripts/git/tracked-scope.mjs`와 같은 정규식, test가 묶음), key 값의 흔한
encode 꼴을 두 번 찾습니다. mask 전에 한 번, 컨테이너가 만든 문자열(run plan 사유·오류 문장)을 옮겨 적은 manifest·result·usage·mask 기록을
쓴 뒤 반출 직전에 한 번입니다. 찾으면 그 trial 출력을 지우고 반출하지 않으며 run을 `key-leak`으로 멈춥니다. mask가
실패해도 반출하지 않고 멈춥니다.

encode 꼴은 본문에서 글자 escape의 머리(`\n`·`\r`·`\t`, `\x`, `\u00`)를 지우고 영문과 숫자만 남긴 뒤, key로 만든 조각이
있는지 봅니다. 조각은 key 글자, base64(앞에 다른 바이트가 0·1·2개 붙은 세 가지), hex 소문자와 대문자입니다. 그래서 줄바꿈,
빈칸, 따옴표, diff의 `+`, URL encode의 `%`가 끼거나 base64url로 적어도 찾습니다. key가 32자보다 짧으면 앞의 두 가지만
봅니다. key가 비었으면 preflight가 `preflight-key`로 끝내고, 검사는 API secret key 꼴만 봅니다. key와 조각은 출력과 오류
문장에 쓰지 않습니다.

## 경계와 한계

- 산출 diff의 binary 판단은 git(내용과 사본의 `.gitattributes`)을 따르고, 외부 diff와 textconv는 쓰지 않습니다. 사본
  attribute로 text diff가 된 파일은 원래 바이트가 `diff.patch`에 그대로 남고, 반출 전 key 검사가 그 바이트를 봅니다. 사본
  attribute가 diff를 끈 파일은 본문이 빠지고 binary 파일 목록에 경로와 sha256이 남습니다.
- key 검사가 찾지 못하는 꼴: base64 두 번, gzip 뒤 base64, base32, 거꾸로 적은 것, 앞 24자만 적은 것, 바이트를 십진수나
  `0x` 붙은 수로 늘어놓은 배열, 8진 escape(`\163`), `\u{…}` escape, `hexdump -C`처럼 줄마다 주소나 글자 열의 영문·숫자가
  끼는 것, transcript의 JSON 안에 적힌 UTF-16LE 바이트, 32자보다 짧은 key의 encode 꼴입니다.
- 도구 git 디렉터리는 executor와 같은 사용자 권한으로 씁니다. executor가 그 자리를 찾아 고치면 목록이 달라질 수 있습니다.
- 바뀐 파일 목록에 없는 것: 사본 index에서 뺀 무시 파일(`git add -f` 뒤 `git rm --cached`, 또는 `.git`을 지우고 새로 만든 뒤
  `git add -A`)은 처음부터 더하지 않은 것과 같아 목록에 없습니다. 입력 tree에 있던 무시 파일은 index에서 빼도 고친 것이
  보입니다. 자기 자신까지 무시하는 새 `.gitignore`(예: 한 줄 `*`)를 만들면 그 디렉터리의 새 파일과 그 `.gitignore`가 모두
  목록에 없습니다. 추적되던 파일을 고친 것은 보입니다. 권한이 막혀 git이 보지 못한 것은 대개 오류로 알리고, 오류가
  아닌 자리는 아래 "권한이 막힌 자리"에 있습니다.
- 다르게 보이는 것: sparse-checkout이 치운 파일은 지운 파일로 보입니다. 사본 안에 새로 만든 git 저장소는 commit이 있으면
  디렉터리 이름 하나로 보이고, 없으면 수집 오류입니다. 안의 파일은 하나씩 나오지 않습니다. 다만 그 `.git` 디렉터리에
  들어갈 수 없으면(권한 000·444·644) git이 저장소로 알아보지 못합니다. 그때는 commit이 있든 없든 오류 없이 안의 파일이
  하나씩 보이고, 파일이 없으면 목록에 없습니다. 사본의 `.gitmodules`가 그 저장소에 `ignore = all`을 적어도 이름은
  보입니다. 안쪽 `.git`을 지우면 파일이 보이지만, 무시되는 디렉터리에 만들어 `git add -f`로 넣은 저장소는 지운 뒤에도
  이름 하나로 보입니다.
- 입력 tree에 이미 있던 저장소(submodule)는 새 저장소와 다릅니다. 그 디렉터리의 권한이 막히면 git이 아무 말 없이 지나가,
  안에서 새로 한 commit이 목록에 없습니다. `ignore = all`이 적힌 submodule은 git 판에 따라 다릅니다. image의 git 2.47.3에서는
  보이고, `git add`가 그런 submodule을 건너뛰는 git 2.55.0에서는 목록에 없습니다.
- 권한이 막힌 자리: 사본에 git이 열지 못하는 디렉터리나 볼 수 없는 파일이 있으면(`chmod -R 644` 같은 실수 포함) 고친 것이
  없어도 목록을 내지 않고 오류로 끝냅니다. 오류 문장에 그 디렉터리나 파일이 나옵니다. 입력 적용은
  `invalid`(`input-apply`)이고, 수집 오류는 위 "산출 수집"대로 `success`이던 trial만 `failure`(`collect-error`)가 됩니다.
  그 trial이 무엇을 고쳤는지는 알 수 없습니다. 도구가 권한을 되돌려 다시 읽으면 산출물을 고치게 되므로 그렇게 하지
  않습니다. 막혀 있어도 권한 오류가 아닌 것으로 확인한 자리는 다섯입니다. 입력 tree에 이미 있던 submodule(위 항목), 새로 만든
  저장소의 `.git`(위 항목), 들어갈 수는 있고 읽을 수는 없는(권한 111·311) 새 저장소의 디렉터리(막히지 않은 저장소와 같음.
  위 항목), 읽을 수는 있고 들어갈 수는 없는(권한 444·644) 새 디렉터리 가운데 파일이 없거나 `.git`만 있는 것(목록에 없음),
  git이 열지 않는 무시되는 디렉터리입니다. 무시되는 디렉터리도 그 안에 있는 index의 파일을 볼 수 없으면 오류입니다.
- git은 못 본 것이 있어도 한 줄 말만 하고 exit 0으로 이어 가므로, 도구는 git의 말을 `LC_ALL=C`로 고정하고 두 꼴만 오류로
  봅니다. `warning: could not open directory`로 시작하는 줄(열린 파일 수 초과처럼 권한이 아닌 까닭도 포함)과
  `: Permission denied`로 끝나는 줄입니다. git이 다른 까닭으로 파일을 보지 못하고 이 두 꼴이 아닌 말을 하면 알아보지
  못해 목록에서 빠질 수 있습니다.
- run plan 목록은 git이 아니라 도구가 artifacts root를 직접 읽은 값입니다. 읽지 못한 디렉터리와 JSON 파일(대상이 없는 link
  포함), run plan schema 이름이 든 깨진 JSON은 `unreadRunPlans`에 경로를 적고 수집은 이어 갑니다. 파일을 가리키는 `.json`
  link는 따라가 읽고, root 아래의 디렉터리 link는 따라가지 않아 그 안의 run plan은 어느 목록에도 없습니다. artifacts root
  자체가 link이면 따라가 읽습니다. schema 이름까지 잘린 run plan은 다른 JSON과 구별하지 못해 빠집니다. artifacts root가
  없거나 대상이 없는 link이면 두 목록 모두 비었습니다.
- 바뀐 파일의 Nx project 이름은 산출물 쪽 `project.json`이나 `package.json`에서 읽습니다. executor가 그 이름을 바꾸면 scope
  판정이 따라가고, 그 파일을 JSON으로 읽을 수 없게 만들면 디렉터리 경로로, 지우면 위쪽 디렉터리의 project나 `null`로
  보입니다. 그래서 범위 밖 project를 통째로 지우거나 그 파일만 지운 것은, 그렇게 보이는 이름이나 `null`이
  `scopeProjects`에 있으면 scope 위반이 아닙니다.
- 숨긴 test의 명령이 시작된 뒤 스스로 낸 오류(예: node가 모르는 option의 exit 9)는 test 실패와 구별하지 못해
  `failure`(`hidden-test`)이고, 까닭은 `hidden-test.log`에만 남습니다.
- 숨긴 test의 자리는 쓰기 직전에 한 번 봅니다. executor가 새 session으로 떼어 낸 process가 확인과 쓰기 사이나 쓴 뒤에 그 자리나
  산출물을 바꾸면 알지 못합니다. 같은 사용자라 도구가 막을 수 없습니다.
- 숨긴 test 자리의 확인은 해가 없는 link와 hard link도 거부합니다. base에 처음부터 있던 것도 같습니다. 숨긴 test의 자리나 상위
  디렉터리가 base에서 link인 task는 executor가 아무것도 하지 않아도 `invalid`입니다.
- transcript 모양 검사는 result·init 줄의 수·위치와 `session_id`만 봅니다. 컨테이너 안 process(평가 대상 CLI와 같은 사용자)가
  CLI를 result 줄 전에 멈추고 init의 `session_id`를 담은 result 줄 하나를 마지막 JSON 줄로 쓰면 모양 안이라 그 줄의 비용·
  subtype으로 판정합니다. result 줄이 있는 시도의 판정에는 wrapper exit를 쓰지 않습니다(exit는 `usage.json`에 남음). 숨긴
  test가 있는 spec의 성공은 숨긴 test가 컨테이너 작업 tree에서 따로 판정하므로 result 줄로 꾸밀 수 없습니다. 낮춰 쓴 비용은
  ledger·지출 guard가 그대로 믿으므로 workspace spend limit과 Console 사용량 대조가 받습니다. 실제 실행에서 result 줄과
  wrapper exit가 늘 맞는지는 실제 trial의 `usage.json`·transcript로 확인합니다.
- 질문 답 도구는 MCP tool이라 model의 도구 목록에도 `mcp__eval__answer`로 보입니다. 모든 arm이 같은 답 도구를 받고,
  manifest의 허용 도구 목록에 남습니다.
- 출력 mount는 컨테이너에서 쓸 수 있습니다. host는 답 서버 JSON 모양의 질문 파일만 세고 그 밖의 파일은 빈 답으로 닫습니다.
  host는 그 안의 이름을 따라가지 않습니다. 교환 디렉터리는 link가 아닌 디렉터리일 때만 다루고, 질문·교환 파일은 link를
  따르지 않고 FIFO를 기다리지 않는 open으로 1 MiB 이하 일반 파일만 읽으며, 답은 새 파일 생성(이미 있는 이름이면 답하지
  않음)으로만 씁니다. 남는 경계: 교환 디렉터리 확인과 그 안 파일 open 사이에 컨테이너가 디렉터리를 link로 바꾸면 host가
  link 너머의 `*.question.json`을 읽거나 새 `*.answer.json`을 만들 수 있습니다. 그 link가 남으면 trial은 `output-entry`입니다.
- 시간 상한은 시도마다 적용합니다. 429 재시도는 앞 시도의 `down -v` 뒤 새로 띄운
  compose에서 입력 적용부터 다시 하는 trial 실행이라, 시간은 그 실행마다 잽니다. 비용은 돈이 시도마다 쌓이므로 trial 단위로
  합합니다(위 비용 상한).
- 시간 상한의 group 종료는 claude가 새 session(`setsid`)으로 떼어 낸 process에 닿지 않습니다. 그런 process는 `down -v`의
  컨테이너 정지로 끝납니다.
- run plan을 찾는 artifacts root는 runner가 host에서 workspace layout manifest(`scripts/artifacts/workspace-layout.knu.json`의
  root `artifacts`)로 읽어 `collect`에 넘깁니다. 그 manifest는 runner digest 밖이라, root 이름이 바뀌면 runner digest는
  그대로인 채 찾는 위치만 바뀝니다.
- 실제 `claude -p` 호출은 이 디렉터리의 test가 다루지 않습니다. 첫 실제 trial에서 인자·답 경로·결과 field를 확인합니다.

## 검증

```bash
node --test scripts/ops/eval/*.test.mjs
EVAL_IMAGE=sha256:<digest> EVAL_CPUS=2 EVAL_MEM_LIMIT=4g EVAL_OUTPUT_DIR=/tmp/eval-out \
  docker compose -p eval-check-config -f scripts/ops/eval/compose.yml config
```
