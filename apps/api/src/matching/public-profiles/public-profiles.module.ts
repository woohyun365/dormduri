import { Module } from '@nestjs/common';
import { AuthModule } from '#user/auth/auth.module.js';
import { MatchesModule } from '../matches/matches.module.js';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { SeasonParticipantsModule } from '../season-participants/season-participants.module.js';
import { SeasonsModule } from '../seasons/seasons.module.js';
import {
  PUBLIC_PROFILES_EXPORTS,
  PUBLIC_PROFILES_PROVIDERS,
} from './composition/public-profiles.providers.js';
import { ProfilesController } from './profiles.controller.js';

@Module({
  imports: [PrismaModule, SeasonsModule, SeasonParticipantsModule, MatchesModule, AuthModule],
  controllers: [ProfilesController],
  providers: PUBLIC_PROFILES_PROVIDERS,
  exports: PUBLIC_PROFILES_EXPORTS,
})
export class PublicProfilesModule {}
