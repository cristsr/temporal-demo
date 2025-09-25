import { Injectable, Logger } from '@nestjs/common';
import { CircuitBreakerService, CircuitBreakerOptions } from './circuit-breaker.service';
import { RetryService, RetryOptions } from './retry.service';
import { TimeoutService, TimeoutOptions } from './timeout.service';
import { RateLimiterService, RateLimitOptions } from './rate-limiter.service';
import { BulkheadService, BulkheadOptions } from './bulkhead.service';

export interface ResilienceConfig {
  name: string;
  circuitBreaker?: CircuitBreakerOptions;
  retry?: RetryOptions;
  timeout?: TimeoutOptions;
  rateLimit?: RateLimitOptions & { key?: string };
  bulkhead?: BulkheadOptions;
  fallback?: () => any;
}

export interface ResilienceStats {
  name: string;
  circuitBreaker?: any;
  retry?: any;
  timeout?: any;
  rateLimit?: any;
  bulkhead?: any;
  totalExecutions: number;
  successfulExecutions: number;
  failedExecutions: number;
  fallbackExecutions: number;
  successRate: number;
}

@Injectable()
export class ResilienceService {
  private readonly logger = new Logger(ResilienceService.name);
  private readonly stats = new Map<string, ResilienceStats>();

  constructor(
    private readonly circuitBreakerService: CircuitBreakerService,
    private readonly retryService: RetryService,
    private readonly timeoutService: TimeoutService,
    private readonly rateLimiterService: RateLimiterService,
    private readonly bulkheadService: BulkheadService,
  ) {}

  /**
   * Execute a function with full resilience protection
   */
  async execute<T>(
    fn: () => Promise<T>,
    config: ResilienceConfig,
  ): Promise<T> {
    // Initialize stats if not exists
    if (!this.stats.has(config.name)) {
      this.stats.set(config.name, {
        name: config.name,
        totalExecutions: 0,
        successfulExecutions: 0,
        failedExecutions: 0,
        fallbackExecutions: 0,
        successRate: 0,
      });
    }

    const stats = this.stats.get(config.name)!;
    stats.totalExecutions++;

    try {
      let result: T;

      // Build the execution chain
      let executionFn = fn;

      // 1. Rate limiting (outermost - reject early if rate limited)
      if (config.rateLimit) {
        const key = config.rateLimit.key || 'default';
        const rateLimitResult = await this.rateLimiterService.checkLimit(
          key,
          config.name,
          config.rateLimit,
        );

        if (!rateLimitResult.allowed) {
          throw new Error(`Rate limit exceeded for ${config.name}. Retry after ${rateLimitResult.msBeforeNext}ms`);
        }
      }

      // 2. Bulkhead (second - control concurrency)
      if (config.bulkhead) {
        executionFn = () => this.bulkheadService.execute(executionFn, config.bulkhead!);
      }

      // 3. Circuit breaker (third - fail fast if service is down)
      if (config.circuitBreaker) {
        const originalFn = executionFn;
        executionFn = () => this.circuitBreakerService.execute(
          config.name,
          originalFn,
          [],
          config.circuitBreaker!,
        );

        // Add fallback if circuit breaker is open
        if (config.fallback) {
          const breaker = this.circuitBreakerService.getBreaker(
            config.name,
            originalFn,
            config.circuitBreaker,
          );
          breaker.fallback(() => {
            stats.fallbackExecutions++;
            this.logger.warn(`Fallback executed for ${config.name}`);
            return config.fallback!();
          });
        }
      }

      // 4. Timeout (fourth - ensure operations complete in reasonable time)
      if (config.timeout) {
        const originalFn = executionFn;
        executionFn = () => this.timeoutService.execute(originalFn, config.timeout!);
      }

      // 5. Retry (innermost - retry failed operations)
      if (config.retry) {
        result = await this.retryService.execute(executionFn, config.retry);
      } else {
        result = await executionFn();
      }

      stats.successfulExecutions++;
      stats.successRate = stats.successfulExecutions / stats.totalExecutions;

      this.logger.debug(`Resilience execution SUCCESS for ${config.name}`);
      return result;

    } catch (error) {
      stats.failedExecutions++;
      stats.successRate = stats.successfulExecutions / stats.totalExecutions;

      this.logger.error(`Resilience execution FAILED for ${config.name}: ${error.message}`);

      // Try fallback if available and not already executed by circuit breaker
      if (config.fallback && !this.isCircuitBreakerFallback(error)) {
        try {
          stats.fallbackExecutions++;
          const fallbackResult = await config.fallback();
          this.logger.warn(`Fallback executed for ${config.name} after error`);
          return fallbackResult;
        } catch (fallbackError) {
          this.logger.error(`Fallback also failed for ${config.name}: ${fallbackError.message}`);
        }
      }

      throw error;
    }
  }

  /**
   * Create common resilience patterns for different domains
   */
  createDomainPatterns() {
    return {
      // Critical services - high resilience
      critical: (name: string): ResilienceConfig => ({
        name: `critical_${name}`,
        circuitBreaker: {
          timeout: 5000,
          errorThresholdPercentage: 50,
          resetTimeout: 60000,
        },
        retry: {
          maxAttempts: 5,
          baseDelayMs: 200,
          exponentialBase: 2,
          jitter: true,
        },
        timeout: {
          timeoutMs: 10000,
        },
        bulkhead: {
          name: `critical_${name}`,
          maxConcurrent: 10,
          maxQueue: 20,
          queueTimeoutMs: 5000,
        },
      }),

      // Standard services - balanced resilience
      standard: (name: string): ResilienceConfig => ({
        name: `standard_${name}`,
        circuitBreaker: {
          timeout: 3000,
          errorThresholdPercentage: 60,
          resetTimeout: 30000,
        },
        retry: {
          maxAttempts: 3,
          baseDelayMs: 100,
          exponentialBase: 2,
          jitter: true,
        },
        timeout: {
          timeoutMs: 5000,
        },
        bulkhead: {
          name: `standard_${name}`,
          maxConcurrent: 20,
          maxQueue: 40,
        },
      }),

      // Fast services - low latency focused
      fast: (name: string): ResilienceConfig => ({
        name: `fast_${name}`,
        circuitBreaker: {
          timeout: 1000,
          errorThresholdPercentage: 70,
          resetTimeout: 15000,
        },
        retry: {
          maxAttempts: 2,
          baseDelayMs: 50,
          exponentialBase: 1.5,
          jitter: true,
        },
        timeout: {
          timeoutMs: 2000,
        },
        bulkhead: {
          name: `fast_${name}`,
          maxConcurrent: 50,
          maxQueue: 50,
        },
      }),

      // External services - defensive
      external: (name: string): ResilienceConfig => ({
        name: `external_${name}`,
        circuitBreaker: {
          timeout: 8000,
          errorThresholdPercentage: 40,
          resetTimeout: 120000,
        },
        retry: {
          maxAttempts: 4,
          baseDelayMs: 500,
          exponentialBase: 2,
          jitter: true,
          retryCondition: (error) => {
            // Don't retry 4xx errors for external services
            return !error.response || error.response.status >= 500;
          },
        },
        timeout: {
          timeoutMs: 15000,
        },
        bulkhead: {
          name: `external_${name}`,
          maxConcurrent: 5,
          maxQueue: 10,
          queueTimeoutMs: 3000,
        },
        rateLimit: {
          points: 100,
          duration: 60, // per minute
          name: `external_${name}`,
        },
      }),
    };
  }

  /**
   * Create wrappers for common service types
   */
  createServiceWrappers() {
    const patterns = this.createDomainPatterns();

    return {
      // Database operations
      database: <T extends any[], R>(
        name: string,
        fn: (...args: T) => Promise<R>,
        config?: Partial<ResilienceConfig>,
      ) => {
        const fullConfig = {
          ...patterns.critical(`db_${name}`),
          ...config,
        };

        return async (...args: T): Promise<R> => {
          return this.execute(() => fn(...args), fullConfig);
        };
      },

      // HTTP API calls
      httpApi: <T extends any[], R>(
        name: string,
        fn: (...args: T) => Promise<R>,
        config?: Partial<ResilienceConfig>,
      ) => {
        const fullConfig = {
          ...patterns.standard(`api_${name}`),
          ...config,
        };

        return async (...args: T): Promise<R> => {
          return this.execute(() => fn(...args), fullConfig);
        };
      },

      // External service calls
      externalService: <T extends any[], R>(
        name: string,
        fn: (...args: T) => Promise<R>,
        fallback?: (...args: T) => R | Promise<R>,
        config?: Partial<ResilienceConfig>,
      ) => {
        const fullConfig = {
          ...patterns.external(`ext_${name}`),
          fallback: fallback ? () => fallback(...([] as any)) : undefined,
          ...config,
        };

        return async (...args: T): Promise<R> => {
          return this.execute(() => fn(...args), {
            ...fullConfig,
            fallback: fallback ? () => fallback(...args) : fullConfig.fallback,
          });
        };
      },

      // Cache operations
      cache: <T extends any[], R>(
        name: string,
        fn: (...args: T) => Promise<R>,
        config?: Partial<ResilienceConfig>,
      ) => {
        const fullConfig = {
          ...patterns.fast(`cache_${name}`),
          ...config,
        };

        return async (...args: T): Promise<R> => {
          return this.execute(() => fn(...args), fullConfig);
        };
      },
    };
  }

  /**
   * Get comprehensive statistics
   */
  getAllStats(): ResilienceStats[] {
    const resilienceStats = Array.from(this.stats.values());

    // Enhance with individual service stats
    return resilienceStats.map(stat => ({
      ...stat,
      circuitBreaker: this.circuitBreakerService.getStats(stat.name),
      retry: this.retryService.getStats(stat.name),
      timeout: this.timeoutService.getStats(stat.name),
      rateLimit: this.rateLimiterService.getStats(stat.name),
      bulkhead: this.bulkheadService.getStats(stat.name),
    }));
  }

  /**
   * Get stats for a specific resilience configuration
   */
  getStats(name: string): ResilienceStats | null {
    const stat = this.stats.get(name);
    if (!stat) return null;

    return {
      ...stat,
      circuitBreaker: this.circuitBreakerService.getStats(name),
      retry: this.retryService.getStats(name),
      timeout: this.timeoutService.getStats(name),
      rateLimit: this.rateLimiterService.getStats(name),
      bulkhead: this.bulkheadService.getStats(name),
    };
  }

  /**
   * Health check for all resilience components
   */
  async healthCheck() {
    const circuitBreakerStats = this.circuitBreakerService.getAllStats();
    const rateLimiterHealth = await this.rateLimiterService.healthCheck();
    const bulkheadHealth = this.bulkheadService.healthCheck();
    const timeoutStats = this.timeoutService.getHighTimeoutRateOperations();

    const issues: string[] = [];
    const openCircuitBreakers = circuitBreakerStats.filter(cb => cb.state === 'OPEN');
    const highTimeoutOps = timeoutStats.length;

    if (openCircuitBreakers.length > 0) {
      issues.push(`Open circuit breakers: ${openCircuitBreakers.map(cb => cb.name).join(', ')}`);
    }

    if (!rateLimiterHealth.healthy) {
      issues.push(...rateLimiterHealth.errors);
    }

    if (!bulkheadHealth.healthy) {
      issues.push(...bulkheadHealth.issues);
    }

    if (highTimeoutOps > 0) {
      issues.push(`${highTimeoutOps} operations with high timeout rates`);
    }

    return {
      healthy: issues.length === 0,
      summary: {
        circuitBreakers: circuitBreakerStats.length,
        openCircuitBreakers: openCircuitBreakers.length,
        rateLimiters: rateLimiterHealth.limitersCount,
        bulkheads: bulkheadHealth.utilization.bulkheads,
        systemUtilization: bulkheadHealth.utilization.utilizationRate,
      },
      issues,
    };
  }

  /**
   * Clear all statistics
   */
  clearAllStats(): void {
    this.stats.clear();
    this.retryService.clearAllStats();
    this.timeoutService.clearAllStats();
  }

  /**
   * Get operations with poor performance
   */
  getPoorPerformingOperations() {
    const allStats = this.getAllStats();
    return allStats.filter(stat =>
      stat.totalExecutions > 10 && (
        stat.successRate < 0.9 || // Less than 90% success rate
        (stat.circuitBreaker && stat.circuitBreaker.state === 'OPEN') ||
        (stat.bulkhead && stat.bulkhead.rejectionRate > 0.1) ||
        (stat.timeout && stat.timeout.timeoutRate > 0.1)
      )
    );
  }

  /**
   * Check if error is from circuit breaker fallback
   */
  private isCircuitBreakerFallback(error: any): boolean {
    // This would need to be implemented based on how opossum handles fallbacks
    return false;
  }
}