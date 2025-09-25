import { Module } from '@nestjs/common';
import { CircuitBreakerService } from './circuit-breaker.service';
import { RetryService } from './retry.service';
import { TimeoutService } from './timeout.service';
import { RateLimiterService } from './rate-limiter.service';
import { BulkheadService } from './bulkhead.service';
import { ResilienceService } from './resilience.service';

@Module({
  providers: [
    CircuitBreakerService,
    RetryService,
    TimeoutService,
    RateLimiterService,
    BulkheadService,
    ResilienceService,
  ],
  exports: [
    CircuitBreakerService,
    RetryService,
    TimeoutService,
    RateLimiterService,
    BulkheadService,
    ResilienceService,
  ],
})
export class ResilienceModule {}