import { Module } from '@nestjs/common';
import { PrismaModule } from '../../platform/database/prisma.module.js';
import { ProfileSeasonPortsModule } from '../ports/profile-season-ports.module.js';
import { CurrentUserQuery } from './current-user.query.js';
import { CurrentUserViewService } from './current-user-view.service.js';

@Module({
  imports: [PrismaModule, ProfileSeasonPortsModule],
  providers: [CurrentUserQuery, CurrentUserViewService],
  exports: [CurrentUserViewService],
})
export class CurrentUserViewModule {}
