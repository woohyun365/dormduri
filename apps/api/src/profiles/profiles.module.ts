import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MatchesModule } from '../matches/matches.module.js';
import { PrismaModule } from '../platform/database/prisma.module.js';
import { SeasonParticipantsModule } from '../season-participants/season-participants.module.js';
import { SeasonsModule } from '../seasons/seasons.module.js';
import { BlockModule } from '../social-safety/blocks/block.module.js';
import { PROFILES_EXPORTS } from './composition/profiles.exports.js';
import { PROFILES_PROVIDERS } from './composition/profiles.providers.js';
import { CurrentUserNicknameCheckController } from './current-user/current-user-nickname-check.controller.js';
import { CurrentUserController } from './current-user/current-user.controller.js';
import { CurrentUserViewModule } from './current-user/current-user-view.module.js';
import { DisplayIdentityModule } from './identity/display/display-identity.module.js';
import { IdentityRetentionTargetRegistration } from './identity/retention/identity-retention-targets.js';
import { RetentionModule } from '../retention/retention.module.js';
import { ProfileSeasonPortsModule } from './ports/profile-season-ports.module.js';
import { ProfilesController } from './profiles.controller.js';

@Module({
  imports: [
    PrismaModule,
    SeasonsModule,
    SeasonParticipantsModule,
    MatchesModule,
    AuthModule,
    BlockModule,
    CurrentUserViewModule,
    DisplayIdentityModule,
    ProfileSeasonPortsModule,
    RetentionModule,
  ],
  controllers: [ProfilesController, CurrentUserController, CurrentUserNicknameCheckController],
  providers: [...PROFILES_PROVIDERS, IdentityRetentionTargetRegistration],
  exports: PROFILES_EXPORTS,
})
export class ProfilesModule {}
