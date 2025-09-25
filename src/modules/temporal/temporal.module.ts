import { Module } from '@nestjs/common';
import { TemporalService } from './temporal.service';
import { WorkflowService } from './workflow.service';

@Module({
  providers: [TemporalService, WorkflowService],
  exports: [TemporalService, WorkflowService],
})
export class TemporalModule {}