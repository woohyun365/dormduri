import { Module } from '@nestjs/common';
import { AuthRetentionDisposalTasks } from './cleanup/auth-retention-disposal.tasks.js';

// Auth's disposal tasks; the lifecycle module hands them to the retention sweep, which holds the
// retention_worker connection and runs each task in its own batch transactions.
@Module({
  providers: [AuthRetentionDisposalTasks],
  exports: [AuthRetentionDisposalTasks],
})
export class AuthOperationsModule {}
