import { Module } from '@nestjs/common';
import { ProfilesModule } from '../profiles/profiles.module.js';

// Member context read window for feature domains. Member context reads are client-taking functions
// (`member-context.reader.ts`) so feature modules need no Nest import; this module re-exports the profiles
// providers that feature modules inject (public profile target reader).
@Module({
  imports: [ProfilesModule],
  exports: [ProfilesModule],
})
export class MembersModule {}
