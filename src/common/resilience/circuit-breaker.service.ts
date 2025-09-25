import { Injectable, Logger } from '@nestjs/common';
import * as CircuitBreaker from 'opossum';

export interface CircuitBreakerOptions {
  timeout?: number;
  errorThresholdPercentage?: number;
  resetTimeout?: number;
  capacity?: number;
  volumeThreshold?: number;
  name?: string;
}

export interface CircuitBreakerStats {
  name: string;
  state: string;
  stats: {
    failures: number;
    successes: number;
    rejects: number;
    timeouts: number;
    fallbacks: number;
    semaphoreRejections: number;
    percentiles: any;
  };
}

@Injectable()
export class CircuitBreakerService {
  private readonly logger = new Logger(CircuitBreakerService.name);
  private readonly breakers = new Map<string, CircuitBreaker>();

  private readonly defaultOptions: Required<CircuitBreakerOptions> = {
    timeout: 3000, // 3 seconds
    errorThresholdPercentage: 50, // 50%
    resetTimeout: 30000, // 30 seconds
    capacity: 10, // max concurrent requests
    volumeThreshold: 10, // min number of requests before opening
    name: 'default',
  };

  /**
   * Create or get a circuit breaker for a specific resource
   */
  getBreaker<T extends any[], R>(
    name: string,
    fn: (...args: T) => Promise<R>,
    options: CircuitBreakerOptions = {},
  ): CircuitBreaker<T, R> {
    if (this.breakers.has(name)) {
      return this.breakers.get(name)!;
    }

    const opts = { ...this.defaultOptions, ...options, name };
    const breaker = new CircuitBreaker(fn, opts);

    // Event listeners for monitoring
    breaker.on('open', () => {
      this.logger.warn(`Circuit breaker OPENED: ${name}`);
    });

    breaker.on('halfOpen', () => {
      this.logger.log(`Circuit breaker HALF-OPEN: ${name}`);
    });

    breaker.on('close', () => {
      this.logger.log(`Circuit breaker CLOSED: ${name}`);
    });

    breaker.on('success', () => {
      this.logger.debug(`Circuit breaker SUCCESS: ${name}`);
    });

    breaker.on('failure', (error) => {
      this.logger.error(`Circuit breaker FAILURE: ${name}`, error.message);
    });

    breaker.on('timeout', () => {
      this.logger.warn(`Circuit breaker TIMEOUT: ${name}`);
    });

    breaker.on('reject', () => {
      this.logger.warn(`Circuit breaker REJECT: ${name}`);
    });

    breaker.on('fallback', (result) => {
      this.logger.log(`Circuit breaker FALLBACK: ${name}`);
    });

    this.breakers.set(name, breaker);
    this.logger.log(`Circuit breaker created: ${name}`, opts);

    return breaker;
  }

  /**
   * Execute a function with circuit breaker protection
   */
  async execute<T extends any[], R>(
    name: string,
    fn: (...args: T) => Promise<R>,
    args: T,
    options: CircuitBreakerOptions = {},
  ): Promise<R> {
    const breaker = this.getBreaker(name, fn, options);
    return breaker.fire(...args);
  }

  /**
   * Execute with fallback function
   */
  async executeWithFallback<T extends any[], R>(
    name: string,
    fn: (...args: T) => Promise<R>,
    fallbackFn: (...args: T) => Promise<R> | R,
    args: T,
    options: CircuitBreakerOptions = {},
  ): Promise<R> {
    const breaker = this.getBreaker(name, fn, options);
    breaker.fallback(fallbackFn);
    return breaker.fire(...args);
  }

  /**
   * Create a circuit breaker for HTTP calls with common fallback patterns
   */
  createHttpBreaker<T extends any[], R>(
    name: string,
    httpFn: (...args: T) => Promise<R>,
    options: CircuitBreakerOptions & {
      fallbackData?: R;
      useStaleCache?: boolean;
      degradedResponse?: R;
    } = {},
  ): CircuitBreaker<T, R> {
    const { fallbackData, useStaleCache, degradedResponse, ...breakerOptions } = options;

    const breaker = this.getBreaker(name, httpFn, {
      timeout: 5000, // 5 seconds for HTTP calls
      errorThresholdPercentage: 50,
      resetTimeout: 60000, // 1 minute
      ...breakerOptions,
    });

    // Set up fallback strategy
    if (fallbackData || degradedResponse || useStaleCache) {
      breaker.fallback((error, ...args) => {
        this.logger.warn(`HTTP Circuit breaker fallback triggered for ${name}: ${error.message}`);

        if (useStaleCache) {
          // TODO: Implement stale cache retrieval
          this.logger.log(`Attempting to retrieve stale cache for ${name}`);
        }

        if (degradedResponse) {
          this.logger.log(`Returning degraded response for ${name}`);
          return degradedResponse;
        }

        if (fallbackData) {
          this.logger.log(`Returning fallback data for ${name}`);
          return fallbackData;
        }

        // If no fallback strategy works, rethrow the error
        throw error;
      });
    }

    return breaker;
  }

  /**
   * Create a circuit breaker for database operations
   */
  createDatabaseBreaker<T extends any[], R>(
    name: string,
    dbFn: (...args: T) => Promise<R>,
    options: CircuitBreakerOptions = {},
  ): CircuitBreaker<T, R> {
    return this.getBreaker(name, dbFn, {
      timeout: 10000, // 10 seconds for DB operations
      errorThresholdPercentage: 60, // More tolerant for DB
      resetTimeout: 45000, // 45 seconds
      volumeThreshold: 5, // Lower threshold for DB
      ...options,
    });
  }

  /**
   * Get statistics for all circuit breakers
   */
  getAllStats(): CircuitBreakerStats[] {
    return Array.from(this.breakers.entries()).map(([name, breaker]) => ({
      name,
      state: breaker.opened ? 'OPEN' : breaker.halfOpen ? 'HALF_OPEN' : 'CLOSED',
      stats: {
        failures: breaker.stats.failures,
        successes: breaker.stats.successes,
        rejects: breaker.stats.rejects,
        timeouts: breaker.stats.timeouts,
        fallbacks: breaker.stats.fallbacks,
        semaphoreRejections: breaker.stats.semaphoreRejections,
        percentiles: breaker.stats.percentiles,
      },
    }));
  }

  /**
   * Get statistics for a specific circuit breaker
   */
  getStats(name: string): CircuitBreakerStats | null {
    const breaker = this.breakers.get(name);
    if (!breaker) {
      return null;
    }

    return {
      name,
      state: breaker.opened ? 'OPEN' : breaker.halfOpen ? 'HALF_OPEN' : 'CLOSED',
      stats: {
        failures: breaker.stats.failures,
        successes: breaker.stats.successes,
        rejects: breaker.stats.rejects,
        timeouts: breaker.stats.timeouts,
        fallbacks: breaker.stats.fallbacks,
        semaphoreRejections: breaker.stats.semaphoreRejections,
        percentiles: breaker.stats.percentiles,
      },
    };
  }

  /**
   * Manually open a circuit breaker (for testing or emergency)
   */
  openBreaker(name: string): boolean {
    const breaker = this.breakers.get(name);
    if (breaker) {
      breaker.open();
      this.logger.warn(`Manually opened circuit breaker: ${name}`);
      return true;
    }
    return false;
  }

  /**
   * Manually close a circuit breaker
   */
  closeBreaker(name: string): boolean {
    const breaker = this.breakers.get(name);
    if (breaker) {
      breaker.close();
      this.logger.log(`Manually closed circuit breaker: ${name}`);
      return true;
    }
    return false;
  }

  /**
   * Reset statistics for a circuit breaker
   */
  clearStats(name: string): boolean {
    const breaker = this.breakers.get(name);
    if (breaker) {
      breaker.stats.reset();
      this.logger.log(`Reset statistics for circuit breaker: ${name}`);
      return true;
    }
    return false;
  }

  /**
   * Check if a circuit breaker is open
   */
  isOpen(name: string): boolean {
    const breaker = this.breakers.get(name);
    return breaker ? breaker.opened : false;
  }

  /**
   * Check if a circuit breaker is half-open
   */
  isHalfOpen(name: string): boolean {
    const breaker = this.breakers.get(name);
    return breaker ? breaker.halfOpen : false;
  }

  /**
   * Remove a circuit breaker
   */
  removeBreaker(name: string): boolean {
    const breaker = this.breakers.get(name);
    if (breaker) {
      breaker.shutdown();
      this.breakers.delete(name);
      this.logger.log(`Removed circuit breaker: ${name}`);
      return true;
    }
    return false;
  }

  /**
   * Shutdown all circuit breakers
   */
  shutdown(): void {
    for (const [name, breaker] of this.breakers) {
      breaker.shutdown();
      this.logger.log(`Shutdown circuit breaker: ${name}`);
    }
    this.breakers.clear();
  }
}