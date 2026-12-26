import { Module } from '@nestjs/common';
import { NicknameMeasureRegistry } from './nickname-measure.port.js';

// The safety port of profiles on its own, so the social-safety module that implements it does not load ProfilesModule.
@Module({
  providers: [NicknameMeasureRegistry],
  exports: [NicknameMeasureRegistry],
})
export class ProfileSafetyPortsModule {}
