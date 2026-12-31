import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as notificationsContract from '@repo/notifications-contract';

const manifest = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as { exports: Record<string, unknown>; dependencies: Record<string, string> };

describe('notifications contract export surface', () => {
  it('package root 하나만 export하고 runtime 의존은 zod뿐이다', () => {
    expect(Object.keys(manifest.exports)).toEqual(['.']);
    expect(Object.keys(manifest.dependencies)).toEqual(['zod']);
  });

  it('보내는 쪽·받는 쪽이 쓰는 schema와 값을 내보내고 package 안 날짜 schema는 내보내지 않는다', () => {
    for (const name of [
      'notificationKindSchema',
      'notificationTargetTypeSchema',
      'NOTIFICATION_TARGET_TYPE_BY_KIND',
      'notificationPayloadSchemaByKind',
      'notificationSenderSchema',
      'notificationSchema',
      'UNKNOWN_NOTIFICATION_KIND',
      'receivedNotificationSchema',
      'listNotificationsQuerySchema',
      'markNotificationsReadRequestSchema',
      'markNotificationTargetReadRequestSchema',
      'NOTIFICATION_LINE_TARGET_TYPES',
      'notificationListResponseSchema',
      'notificationUnreadCountResponseSchema',
      'markNotificationReadResponseSchema',
      'markNotificationsReadResponseSchema',
      'receivedNotificationListResponseSchema',
      'receivedNotificationUnreadCountResponseSchema',
      'receivedMarkNotificationReadResponseSchema',
      'receivedMarkNotificationsReadResponseSchema',
      'NOTIFICATION_REALTIME_NAMESPACE',
      'NOTIFICATION_REALTIME_EVENT_NAME',
      'notificationCreatedEventSchema',
      'receivedNotificationCreatedEventSchema',
    ]) {
      expect([name, name in notificationsContract]).toEqual([name, true]);
    }
    expect('isoDateTimeStringSchema' in notificationsContract).toBe(false);
  });
});
