import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { PROFILES_PROVIDERS } from './composition/profiles.providers.js';
import { CurrentUserNicknameCheckController } from './current-user/current-user-nickname-check.controller.js';
import { CurrentUserProfileBasicsController } from './current-user/current-user-profile-basics.controller.js';
import { CurrentUserController } from './current-user/current-user.controller.js';
import { CurrentUserViewModule } from './current-user/current-user-view.module.js';
import { DisplayIdentityModule } from './identity/display/display-identity.module.js';
import { IdentityRetentionTargetRegistration } from './identity/retention/identity-retention-targets.js';
import { RetentionModule } from '#compliance/retention/retention.module.js';
import { ProfileSafetyPortsModule } from './ports/profile-safety-ports.module.js';
import { ProfileSeasonPortsModule } from './ports/profile-season-ports.module.js';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    CurrentUserViewModule,
    DisplayIdentityModule,
    ProfileSafetyPortsModule,
    ProfileSeasonPortsModule,
    RetentionModule,
  ],
  controllers: [
    CurrentUserController,
    CurrentUserNicknameCheckController,
    CurrentUserProfileBasicsController,
  ],
  providers: [...PROFILES_PROVIDERS, IdentityRetentionTargetRegistration],
})
export class ProfilesModule {}
