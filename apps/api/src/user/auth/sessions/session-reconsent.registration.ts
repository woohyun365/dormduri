import { Injectable } from '@nestjs/common';
import { ReconsentCompletionRegistry } from '#compliance/legal/ports/reconsent-completion.port.js';
import { clearSessionReconsentMarks } from './session-reconsent.js';

/** Hands legal the release of a member's sessions from the reconsent gate (AU-R156). */
@Injectable()
export class SessionReconsentRegistration {
  constructor(registry: ReconsentCompletionRegistry) {
    registry.register({
      async completeReconsent(tx, userId) {
        await clearSessionReconsentMarks(tx, userId);
      },
    });
  }
}
