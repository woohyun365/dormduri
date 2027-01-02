# 캠퍼스 시즌 / 운영 기숙사 스키마 설계

**상태**: Accepted / current
**날짜**: 2026-04-22
**Sprint**: 7
**관련 이슈**: #194 (캠퍼스/기숙사 시즌 API), #195 (매칭 API), #197 (Home/dashboard 조립)
**적용 범위**: `Season`, `SeasonDormitoryOperation`, `Dormitory` 마스터 분리, 캠퍼스 시즌 윈도우와 기숙사별 매칭 종료 메타 스키마 기준

## 목적

캠퍼스 시즌 윈도우와 기숙사별 실제 매칭 종료일을 분리한 스키마 구조를 설명한다.

## 테이블 역할

### `Season`

- 캠퍼스별 단일 시즌
- 준비 시작 / 매칭 시작 / 매칭 종료 / 거주 시작 / 학기 마지막 날 / 시즌 종료를 소유
- override를 통해 예외 상태를 강제할 수 있음

핵심 필드:

- `campusCode`
- `academicYear`
- `semester`
- `preparationStartDate`
- `matchingStartDate`
- `matchingEndDate`: 비어 있으면 매칭이 없는 학기다
- `firstRoomSelectionDate`: 회원에게 알리는 가장 빠른 호실 선택일이고 매칭이 닫히는 날이 아니다. 비울 수 있다
- `residenceStartDate`
- `semesterEndDate`
- `seasonEndDate`

`matchingEndDate`부터 `semesterEndDate`까지 네 열은 아직 기간 계산에 쓰지 않는다. 지금의 기간은 아래 `쿼리 기준`대로 계산한다.

### `SeasonDormitoryOperation`

- 이번 시즌 실제 운영 기숙사 목록
- 기숙사별 실제 `roomSelectionDate`

핵심 필드:

- `seasonId`
- `dormitoryId`
- `isOperated`
- `roomSelectionDate`

## 왜 `Dormitory.isOperated` 하나로 풀지 않나

- 기숙사는 학교에 계속 존재하지만 특정 시즌에만 미운영일 수 있다.
- 과거에는 운영했고 이번 시즌에는 미운영인 상태를 보존해야 한다.
- 따라서 `Dormitory` 마스터와 `SeasonDormitoryOperation` 시즌성 운영 상태를 분리해야 한다.

## 정합성 제약

- `Season`는 `(campusCode, academicYear, semester)`로 유일해야 한다.
- `Season`는 `(campusCode, preparationStartDate)`로도 유일해야 한다.
- 네 날짜의 순서는 DB의 CHECK가 지킨다. 거주 시작과 학기 마지막 날은 함께 있거나 함께 없고, 없으면 매칭 종료와 가장 빠른 호실 선택일도 없다.
  - 매칭이 있는 학기: 준비 시작 ≤ 매칭 시작 ≤ 매칭 종료 < 거주 시작 < 학기 마지막 날 (`Season_matching_dates_check`, `Season_term_dates_check`)
  - 매칭이 없는 학기: 준비 시작과 매칭 시작이 거주 시작보다 앞이다. 비울 수 없는 매칭 시작에는 거주 시작 전날을 적는다 (`Season_term_dates_check`)
  - 가장 빠른 호실 선택일: 매칭 시작과 매칭 종료 사이 (`Season_first_room_selection_check`)
- `SeasonDormitoryOperation`는 `(seasonId, dormitoryId)`로 유일해야 한다.
- 운영 기숙사 목록은 `Season.campusCode`와 동일한 캠퍼스의 `Dormitory`만 참조해야 한다.
- `matchingStartDate <= roomSelectionDate <= seasonEndDate` 규칙을 운영/API 레벨에서 검증해야 한다.

## 쿼리 기준

- 유저용 시즌 조회: `Season` + `SeasonDormitoryOperation(isOperated=true)`
- 유저용 기숙사 목록: 현재/예정 `Season`의 운영 기숙사만 노출
- 매칭 가능 여부: `matchingStartDate`와 해당 기숙사 `roomSelectionDate` 기준
- 시즌성 데이터 초기화: `seasonEndDate` 기준

## 참고 소스

1. `docs/policies/season-lifecycle.md`
2. `packages/database/prisma/schema.prisma`
