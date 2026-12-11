import type { Prisma } from '@repo/database/client';
import type { AccountChangeActorType, AccountChangeEventType } from '@repo/database/enums';

export type AccountChangeEventClient = Pick<Prisma.TransactionClient, 'accountChangeEvent'>;

export interface AccountChangeEventInput {
  userId: string;
  type: AccountChangeEventType;
  actorType: AccountChangeActorType;
  // The member who acted (their own account); null for a system actor.
  actorUserId: string | null;
  reason?: string | null;
  metadata?: Prisma.InputJsonObject | null;
}

// Appends one account change (D-ADB3) in the caller's transaction, so the change and its record commit together.
// The table is append-only: no update or delete path exists. A5 writes member and system actors only; operator
// actions and their audit reference come with the back-office redesign.
export async function appendAccountChangeEvent(
  client: AccountChangeEventClient,
  input: AccountChangeEventInput,
): Promise<void> {
  await client.accountChangeEvent.create({
    data: {
      userId: input.userId,
      type: input.type,
      actorType: input.actorType,
      actorUserId: input.actorUserId,
      reason: input.reason ?? null,
      ...(input.metadata ? { metadata: input.metadata } : {}),
    },
    select: { id: true },
  });
}
