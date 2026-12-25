import {
  accountSessionEndChannel,
  accountSessionEndSignal,
  isActiveMember,
  type SessionEndSignal,
} from '@repo/account-data-access';
import {
  notificationOutboxChannel,
  notificationSourceEventKeys,
  writeNotification,
  type NotificationWriteInput,
} from '@repo/notifications-data-access';
import { toEnforcementNoticeId, type SanctionKind } from '@repo/safety-util';
import type { NicknameRestoreOutcome } from '@repo/shared/backoffice';
import type { BackofficeSettings } from '../platform/config/backoffice-settings.js';
import {
  splitConnectionUrl,
  type BackofficeTransaction,
} from '../platform/database/backoffice-prisma.js';

/** One notification of a command, before it is known who sends it and when. */
export type MemberNotice = NotificationWriteInput extends infer Input
  ? Input extends NotificationWriteInput
    ? Omit<Input, 'sender' | 'occurredAt'>
    : never
  : never;

type MeasureRecord = Parameters<typeof toEnforcementNoticeId>[0];

/** What the member hears of a measure: the kind and the reason category, never the report or the reporter. */
export function enforcementNotice(
  recipientUserId: string,
  record: MeasureRecord,
  enforcement: SanctionKind | 'CONTENT_HIDDEN',
  { reason, now }: { readonly reason: string; readonly now: Date },
): MemberNotice {
  const targetId = toEnforcementNoticeId(record);
  const notice = {
    recipientUserId,
    targetId,
    sourceEventKey: notificationSourceEventKeys.enforcementApplied(targetId),
  };
  const occurredAt = now.toISOString();
  return enforcement === 'FEEDBACK'
    ? { ...notice, kind: 'PROFILE_FEEDBACK', payload: { reason, occurredAt } }
    : { ...notice, kind: 'ENFORCEMENT_APPLIED', payload: { enforcement, reason, occurredAt } };
}

/** What the member hears when a measure is taken back; why stays with the operators. */
export function enforcementLiftedNotice(
  recipientUserId: string,
  record: MeasureRecord,
  enforcement: SanctionKind | 'CONTENT_HIDDEN',
  { accountReopened, now }: { readonly accountReopened: boolean; readonly now: Date },
): MemberNotice {
  const targetId = toEnforcementNoticeId(record);
  return {
    kind: 'ENFORCEMENT_LIFTED',
    recipientUserId,
    targetId,
    sourceEventKey: notificationSourceEventKeys.enforcementLifted(targetId),
    payload: { enforcement, accountReopened, occurredAt: now.toISOString() },
  };
}

/** What the member hears when an operator replaced the nickname: the reason category. The temporary one shows in the app. */
export function nicknameEnforcedNotice(
  recipientUserId: string,
  contentMeasureId: string,
  { reason, now }: { readonly reason: string; readonly now: Date },
): MemberNotice {
  const targetId = toEnforcementNoticeId({ type: 'content-measure', recordId: contentMeasureId });
  return {
    kind: 'NICKNAME_ENFORCED',
    recipientUserId,
    targetId,
    sourceEventKey: notificationSourceEventKeys.nicknameEnforced(targetId),
    payload: { reason, occurredAt: now.toISOString() },
  };
}

/** What the member hears when that is taken back, and whether the live nickname went back with it. */
export function nicknameRestoredNotice(
  recipientUserId: string,
  contentMeasureId: string,
  {
    nicknameRestore,
    now,
  }: { readonly nicknameRestore: NicknameRestoreOutcome; readonly now: Date },
): MemberNotice {
  const targetId = toEnforcementNoticeId({ type: 'content-measure', recordId: contentMeasureId });
  return {
    kind: 'NICKNAME_RESTORED',
    recipientUserId,
    targetId,
    sourceEventKey: notificationSourceEventKeys.nicknameRestored(targetId),
    payload: { nickname: nicknameRestore, occurredAt: now.toISOString() },
  };
}

/** A member who has withdrawn hears nothing, in the inbox or by mail. */
export async function notifyMembers(
  tx: BackofficeTransaction,
  notices: readonly MemberNotice[],
  { now, outboxChannel }: { readonly now: Date; readonly outboxChannel: string },
): Promise<void> {
  for (const notice of notices) {
    if (!(await isActiveMember(tx, notice.recipientUserId))) continue;
    await writeNotification(
      tx,
      { ...notice, sender: { type: 'OPERATOR' }, occurredAt: now },
      { outboxChannel },
    );
  }
}

/** How a command on a member reaches the user API instances of this database. */
export interface MemberSignals {
  /** Closes the open connections of a member whose account is now restricted. */
  readonly sessionEnd: SessionEndSignal;
  /** Where the notification dispatchers listen. */
  readonly outboxChannel: string;
}

/** Both channels are named by the schema of this database. */
export function memberSignals(settings: BackofficeSettings): MemberSignals {
  const { schema } = splitConnectionUrl(settings.database.runtimeUrl);
  return {
    sessionEnd: accountSessionEndSignal(accountSessionEndChannel(schema)),
    outboxChannel: notificationOutboxChannel(schema),
  };
}
