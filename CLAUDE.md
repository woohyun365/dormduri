@AGENTS.md

# Claude Code project adapter

공통 저장소 계약은 위 import가 소유합니다. 현재 요청에 필요한 guide만 읽고 Claude 실행 세부는
`docs/development/agent-workflows/adapters/claude-code.md`에서 확인합니다.

- 표준 interactive 시작: `claude --permission-mode auto`
- Git/계획 진단: `node scripts/htyc.mjs claude:preflight -- --mode fresh`
- 공통 요청·문서 경로: `node scripts/htyc.mjs claude:workflow -- --mode fresh --request '변경 내용을 설명해줘.'`
- KNU 위임·리뷰·정산: `/knu-delegate`·`/knu-review`·`/knu-settle` skill(내부는 `node scripts/htyc.mjs claude:native prepare`·`review`·`settle`)
- 사용자 선택 질문: 사용자와 대화하는 Lead는 사용자가 정해야 하는 선택을 `AskUserQuestion`으로 묻고 권장안을 첫 선택지로 둡니다. 세부는 adapter의 [사용자 질문 수단](docs/development/agent-workflows/adapters/claude-code.md#사용자-질문-수단)을 따릅니다.
- 재개: 명시적인 `.plans` 경로와 현재 source를 대조합니다.

`auto`는 bypass가 아니며 기존 Home·project 설정을 로드합니다. 설정에서 켠 third-party plugin은
[호환 지침](docs/development/agent-workflows/adapters/README.md#third-party-plugin-호환)을 따릅니다. Home을 설치·변경하지 않습니다. Manifest는
coordination record이지 인증·권한·model 설정이 아닙니다. 역할별 tool, single writer와 독립 QA를 유지하고 실제 UI,
같은 session/tool receipt, source·의미 검증으로 완료를 판단합니다. Hook 부재·crash, cross-CLI bridge의
경계는 adapter를 따릅니다. Codex 전용 model/effort/runtime state를 Claude 기능으로 해석하지 않습니다.
