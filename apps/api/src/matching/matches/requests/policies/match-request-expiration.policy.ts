import type { LocalDateString } from '@repo/shared/date';
import { MATCH_REQUEST_VALID_DAYS } from '@repo/shared/match/contract';

const DAY_MS = 24 * 60 * 60 * 1000;

export function addDays(referenceAt: Date, days: number) {
  return new Date(referenceAt.getTime() + days * DAY_MS);
}

export function resolveDormitoryRoomSelectionEnd(roomSelectionDate: LocalDateString) {
  return new Date(`${roomSelectionDate}T23:59:59+09:00`);
}

export function resolveMatchRequestExpiresAt(createdAt: Date, roomSelectionDate: LocalDateString) {
  const ttlExpiresAt = addDays(createdAt, MATCH_REQUEST_VALID_DAYS);
  const roomSelectionEndsAt = resolveDormitoryRoomSelectionEnd(roomSelectionDate);

  return ttlExpiresAt.getTime() <= roomSelectionEndsAt.getTime()
    ? ttlExpiresAt
    : roomSelectionEndsAt;
}

export function isCooldownActive(terminalAt: Date, now: Date, cooldownDays: number = 2) {
  return now.getTime() < addDays(terminalAt, cooldownDays).getTime();
}
