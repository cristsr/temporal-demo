import { Module } from '@nestjs/common';
import { MetricsService } from './metrics.service';
import { TracingService } from './tracing.service';
import { HealthCheckService } from './health-check.service';

@Module({
  providers: [MetricsService, TracingService, HealthCheckService],
  exports: [MetricsService, TracingService, HealthCheckService],
})
export class ObservabilityModule {}