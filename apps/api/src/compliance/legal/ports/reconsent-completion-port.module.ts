import { Module } from '@nestjs/common';
import { ReconsentCompletionRegistry } from './reconsent-completion.port.js';

// The reconsent port of legal on its own, so AuthModule implements it without loading LegalModule.
@Module({
  providers: [ReconsentCompletionRegistry],
  exports: [ReconsentCompletionRegistry],
})
export class ReconsentCompletionPortModule {}
