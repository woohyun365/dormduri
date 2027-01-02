import { Module } from '@nestjs/common';
import { CurrentUserSeasonStatusRegistry } from './current-user-season-status.port.js';
import { IdentityEditLockRegistry } from './identity-edit-lock.port.js';
import { UnregisteredParticipationRegistry } from './unregistered-participation.port.js';

// The season ports of profiles on their own, so the matching modules that implement them do not load ProfilesModule.
@Module({
  providers: [
    IdentityEditLockRegistry,
    CurrentUserSeasonStatusRegistry,
    UnregisteredParticipationRegistry,
  ],
  exports: [
    IdentityEditLockRegistry,
    CurrentUserSeasonStatusRegistry,
    UnregisteredParticipationRegistry,
  ],
})
export class ProfileSeasonPortsModule {}
