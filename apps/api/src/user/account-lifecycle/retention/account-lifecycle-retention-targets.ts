import { Injectable } from '@nestjs/common';
import { RetentionTargetHandlerRegistry } from '#compliance/retention/composition/retention-target-handler.registry.js';
import { archiveAuthSecurityRecordJob } from './auth-security-record-archive.handler.js';

// Account withdrawal's retention target: the member's sessions and security events. auth owns those tables but sits
// below retention in the module order, so the withdrawal owner above both registers the handler.
@Injectable()
export class AccountLifecycleRetentionTargetRegistration {
  constructor(registry: RetentionTargetHandlerRegistry) {
    registry.registerArchiveHandler('AUTH_SECURITY_RECORD', (context) =>
      archiveAuthSecurityRecordJob(context),
    );
  }
}
