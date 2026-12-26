import { Injectable } from '@nestjs/common';
import { MessageEnforcementHoldSourceRegistry } from '#user/account-lifecycle/ports/account-deletion-hold-source.port.js';
import { messageEnforcementDeletionHoldSource } from './message-enforcement-record.query.js';

/** Hands the messages an operator removed to the retention decision of the sender's withdrawal. */
@Injectable()
export class MessageEnforcementHoldSourceRegistration {
  constructor(registry: MessageEnforcementHoldSourceRegistry) {
    registry.register(messageEnforcementDeletionHoldSource);
  }
}
