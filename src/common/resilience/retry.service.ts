import { Injectable, Logger } from '@nestjs/common';

export interface RetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  exponentialBase?: number;
  jitter?: boolean;
  retryCondition?: (error: any) => boolean;
  onRetry?: (error: any, attempt: number) => void;
  name?: string;
}

export interface RetryStats {
  name: string;
  totalAttempts: number;
  successfulRetries: number;
  failedRetries: number;
  averageAttempts: number;
}

@Injectable()
export class RetryService {
  private readonly logger = new Logger(RetryService.name);
  private readonly retryStats = new Map<string, RetryStats>();

  private readonly defaultOptions: Required<Omit<RetryOptions, 'onRetry' | 'retryCondition'>> = {
    maxAttempts: 3,
    baseDelayMs: 100,
    maxDelayMs: 5000,
    exponentialBase: 2,
    jitter: true,
    name: 'default',
  };

  /**
   * Execute a function with retry logic
   */
  async execute<T>(
    fn: () => Promise<T>,
    options: RetryOptions = {},
  ): Promise<T> {
    const opts = { ...this.defaultOptions, ...options };
    let lastError: any;
    let attempt = 0;

    // Initialize stats if not exists
    if (!this.retryStats.has(opts.name)) {
      this.retryStats.set(opts.name, {
        name: opts.name,
        totalAttempts: 0,
        successfulRetries: 0,
        failedRetries: 0,
        averageAttempts: 0,
      });
    }

    const stats = this.retryStats.get(opts.name)!;

    while (attempt < opts.maxAttempts) {
      attempt++;
      stats.totalAttempts++;

      try {
        const result = await fn();

        if (attempt > 1) {
          stats.successfulRetries++;
          this.logger.log(`Retry SUCCESS on attempt ${attempt} for ${opts.name}`);
        }

        // Update average attempts
        stats.averageAttempts = (stats.averageAttempts * (stats.successfulRetries + stats.failedRetries - 1) + attempt) / (stats.successfulRetries + stats.failedRetries);

        return result;
      } catch (error) {
        lastError = error;

        // Check if we should retry this error
        if (options.retryCondition && !options.retryCondition(error)) {
          this.logger.debug(`Retry condition failed for ${opts.name}: ${error.message}`);
          break;
        }

        // Check if this is the last attempt
        if (attempt >= opts.maxAttempts) {
          stats.failedRetries++;
          stats.averageAttempts = (stats.averageAttempts * (stats.successfulRetries + stats.failedRetries - 1) + attempt) / (stats.successfulRetries + stats.failedRetries);
          break;
        }

        // Calculate delay for next attempt
        const delay = this.calculateDelay(attempt, opts);

        this.logger.warn(`Retry attempt ${attempt}/${opts.maxAttempts} failed for ${opts.name}: ${error.message}. Retrying in ${delay}ms`);

        // Call onRetry callback if provided
        if (options.onRetry) {
          options.onRetry(error, attempt);
        }

        // Wait before retrying
        await this.sleep(delay);
      }
    }

    // All attempts failed
    this.logger.error(`All ${opts.maxAttempts} retry attempts failed for ${opts.name}: ${lastError.message}`);
    throw lastError;
  }

  /**
   * Execute with specific retry strategies for different error types
   */
  async executeWithStrategies<T>(
    fn: () => Promise<T>,
    strategies: {
      http?: RetryOptions;
      database?: RetryOptions;
      timeout?: RetryOptions;
      default?: RetryOptions;
    },
    errorClassifier: (error: any) => 'http' | 'database' | 'timeout' | 'default',
  ): Promise<T> {
    return this.execute(fn, {
      ...strategies.default,
      retryCondition: (error) => {
        const errorType = errorClassifier(error);
        const strategy = strategies[errorType] || strategies.default;

        if (strategy?.retryCondition) {
          return strategy.retryCondition(error);
        }

        // Default retry conditions based on error type
        switch (errorType) {
          case 'http':
            return this.shouldRetryHttpError(error);
          case 'database':
            return this.shouldRetryDatabaseError(error);
          case 'timeout':
            return true; // Always retry timeouts
          default:
            return this.shouldRetryGenericError(error);
        }
      },
      name: strategies.default?.name || 'multi-strategy',
    });
  }

  /**
   * Create a retry wrapper for HTTP calls
   */
  createHttpRetryWrapper<T extends any[], R>(
    name: string,
    httpFn: (...args: T) => Promise<R>,
    options: RetryOptions = {},
  ): (...args: T) => Promise<R> {
    return async (...args: T): Promise<R> => {
      return this.execute(
        () => httpFn(...args),
        {
          maxAttempts: 3,
          baseDelayMs: 200,
          maxDelayMs: 2000,
          retryCondition: this.shouldRetryHttpError.bind(this),
          ...options,
          name: `http_${name}`,
        },
      );
    };
  }

  /**
   * Create a retry wrapper for database calls
   */
  createDatabaseRetryWrapper<T extends any[], R>(
    name: string,
    dbFn: (...args: T) => Promise<R>,
    options: RetryOptions = {},
  ): (...args: T) => Promise<R> {
    return async (...args: T): Promise<R> => {
      return this.execute(
        () => dbFn(...args),
        {
          maxAttempts: 5,
          baseDelayMs: 500,
          maxDelayMs: 8000,
          retryCondition: this.shouldRetryDatabaseError.bind(this),
          ...options,
          name: `db_${name}`,
        },
      );
    };
  }

  /**
   * Calculate delay with exponential backoff and jitter
   */
  private calculateDelay(attempt: number, options: Required<Omit<RetryOptions, 'onRetry' | 'retryCondition'>>): number {
    // Exponential backoff: baseDelay * (exponentialBase ^ (attempt - 1))
    let delay = options.baseDelayMs * Math.pow(options.exponentialBase, attempt - 1);

    // Apply maximum delay limit
    delay = Math.min(delay, options.maxDelayMs);

    // Add jitter to avoid thundering herd
    if (options.jitter) {
      // Full jitter: random value between 0 and calculated delay
      delay = Math.random() * delay;
    }

    return Math.floor(delay);
  }

  /**
   * Determine if an HTTP error should be retried
   */
  private shouldRetryHttpError(error: any): boolean {
    // Don't retry 4xx errors (client errors) except for specific cases
    if (error.response?.status >= 400 && error.response?.status < 500) {
      // Retry on rate limiting, request timeout, and some specific 4xx
      return [408, 429, 499].includes(error.response.status);
    }

    // Retry on 5xx errors (server errors)
    if (error.response?.status >= 500) {
      return true;
    }

    // Retry on network errors
    if (error.code === 'ECONNRESET' ||
        error.code === 'ENOTFOUND' ||
        error.code === 'ECONNREFUSED' ||
        error.code === 'ETIMEDOUT') {
      return true;
    }

    return false;
  }

  /**
   * Determine if a database error should be retried
   */
  private shouldRetryDatabaseError(error: any): boolean {
    // Retry on connection errors
    if (error.code === 'ECONNRESET' ||
        error.code === 'ECONNREFUSED' ||
        error.code === 'ETIMEDOUT') {
      return true;
    }

    // Retry on specific database errors
    const retryableCodes = [
      'DEADLOCK_DETECTED',
      'LOCK_WAIT_TIMEOUT',
      'CONNECTION_LOST',
      'ER_LOCK_WAIT_TIMEOUT',
      'ER_LOCK_DEADLOCK',
    ];

    return retryableCodes.includes(error.code);
  }

  /**
   * Determine if a generic error should be retried
   */
  private shouldRetryGenericError(error: any): boolean {
    // Don't retry on validation errors or bad input
    if (error.name === 'ValidationError' ||
        error.name === 'TypeError' ||
        error.name === 'SyntaxError') {
      return false;
    }

    // Retry on timeout errors
    if (error.name === 'TimeoutError' || error.message.includes('timeout')) {
      return true;
    }

    // Default: don't retry unknown errors
    return false;
  }

  /**
   * Get statistics for all retry operations
   */
  getAllStats(): RetryStats[] {
    return Array.from(this.retryStats.values());
  }

  /**
   * Get statistics for a specific retry operation
   */
  getStats(name: string): RetryStats | null {
    return this.retryStats.get(name) || null;
  }

  /**
   * Clear statistics for a specific retry operation
   */
  clearStats(name: string): boolean {
    return this.retryStats.delete(name);
  }

  /**
   * Clear all statistics
   */
  clearAllStats(): void {
    this.retryStats.clear();
  }

  /**
   * Sleep for the specified number of milliseconds
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}