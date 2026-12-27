import { Module } from '@nestjs/common';
import { MemberFeedbackController } from './member-feedback.controller.js';

@Module({ controllers: [MemberFeedbackController] })
export class MemberFeedbackModule {}
