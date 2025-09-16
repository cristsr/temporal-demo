import { Logger } from "@nestjs/common";

export interface OperationRetryConfig {
  maxAttempts?: number;
  baseDelay?: number;
  maxDelay?: number;
  backoffCoefficient?: number;
  jitter?: boolean;
}

export interface RetryConfig {
  enabled: boolean;
  maxAttempts: number;
  baseDelay: number;
  maxDelay: number;
  backoffCoefficient: number;
  jitter: boolean;
  jitterType: "full" | "equal" | "decorrelated";
  operations: Record<
    string,
    {
      maxAttempts: number;
      baseDelay: number;
      maxDelay: number;
      backoffCoefficient?: number;
      jitter?: boolean;
      enabled?: boolean;
    }
  >;
}

export interface RetryOptions {
  maxAttempts?: number;
  baseDelay?: number;
  maxDelay?: number;
  backoffCoefficient?: number;
  jitter?: boolean;
  jitterType?: "full" | "equal" | "decorrelated";
  retryCondition?: (error: Error, attempt: number) => boolean;
  onRetry?: (error: Error, attempt: number, delay: number) => void;
  onSuccess?: (result: any, attempt: number) => void;
  onFinalFailure?: (error: Error, totalAttempts: number) => void;
}

export interface RetryMetrics {
  totalOperations: number;
  successfulOperations: number;
  failedOperations: number;
  totalRetries: number;
  retriesByAttempt: Record<number, number>;
  avgRetriesPerOperation: number;
  operationsByType: Record<
    string,
    {
      total: number;
      successful: number;
      failed: number;
      retries: number;
    }
  >;
}

export class RetryUtil {
  private readonly logger = new Logger(RetryUtil.name);
  private readonly config: RetryConfig;
  private readonly metrics: RetryMetrics = {
    totalOperations: 0,
    successfulOperations: 0,
    failedOperations: 0,
    totalRetries: 0,
    retriesByAttempt: {},
    avgRetriesPerOperation: 0,
    operationsByType: {},
  };

  // Track decorrelated jitter state
  private readonly decorrelatedDelays = new Map<string, number>();

  constructor(config: RetryConfig) {
    this.config = config;
    this.setupMetricsLogging();
  }

  async executeWithRetry<T>(
    operation: () => Promise<T>,
    operationType: string,
    customOptions: RetryOptions = {},
  ): Promise<T> {
    if (!this.config.enabled) {
      return await operation();
    }

    const operationConfig: OperationRetryConfig =
      this.config.operations[operationType] || {};

    // Merge configuration with precedence: custom > operation-specific > global
    const options: Required<RetryOptions> = {
      maxAttempts:
        customOptions.maxAttempts ??
        operationConfig.maxAttempts ??
        this.config.maxAttempts,
      baseDelay:
        customOptions.baseDelay ??
        operationConfig.baseDelay ??
        this.config.baseDelay,
      maxDelay:
        customOptions.maxDelay ??
        operationConfig.maxDelay ??
        this.config.maxDelay,
      backoffCoefficient:
        customOptions.backoffCoefficient ??
        operationConfig.backoffCoefficient ??
        this.config.backoffCoefficient,
      jitter:
        customOptions.jitter ?? operationConfig?.jitter ?? this.config.jitter,
      jitterType: customOptions.jitterType ?? this.config.jitterType,
      retryCondition:
        customOptions.retryCondition ?? this.defaultRetryCondition,
      onRetry: customOptions.onRetry ?? this.defaultOnRetry,
      onSuccess: customOptions.onSuccess ?? (() => {}),
      onFinalFailure: customOptions.onFinalFailure ?? (() => {}),
    };

    this.updateMetrics(operationType, "start");

    let lastError: Error;
    let totalRetries = 0;
    const operationStartTime = Date.now();

    for (let attempt = 1; attempt <= options.maxAttempts; attempt++) {
      try {
        if (attempt > 1) {
          this.logger.debug(
            `🔄 Retry attempt ${attempt}/${options.maxAttempts} for ${operationType}`,
          );
        }

        const result = await operation();

        // Success!
        if (attempt > 1) {
          this.logger.log(
            `✅ Operation ${operationType} succeeded on attempt ${attempt}/${options.maxAttempts} after ${totalRetries} retries`,
          );
        }

        this.updateMetrics(operationType, "success", totalRetries);
        options.onSuccess(result, attempt);

        return result;
      } catch (error) {
        lastError = error as Error;

        // Check if we should retry this error
        if (!options.retryCondition(lastError, attempt)) {
          this.logger.warn(
            `❌ Operation ${operationType} failed with non-retryable error on attempt ${attempt}:`,
            lastError.message,
          );
          this.updateMetrics(
            operationType,
            "failed_non_retryable",
            totalRetries,
          );
          options.onFinalFailure(lastError, attempt);
          throw lastError;
        }

        // Don't delay after the last attempt
        if (attempt === options.maxAttempts) {
          this.logger.error(
            `❌ Operation ${operationType} failed after ${attempt} attempts and ${totalRetries} retries:`,
            lastError.message,
          );
          this.updateMetrics(operationType, "failed_exhausted", totalRetries);
          options.onFinalFailure(lastError, attempt);
          throw lastError;
        }

        // Calculate delay for next attempt
        const delay = this.calculateDelay(attempt, operationType, options);
        totalRetries++;
        this.updateRetryMetrics(attempt);

        // Call retry callback
        options.onRetry(lastError, attempt, delay);

        // Wait before next attempt
        await this.sleep(delay);
      }
    }

    throw lastError;
  }

  private calculateDelay(
    attempt: number,
    operationType: string,
    options: Required<RetryOptions>,
  ): number {
    let delay: number;

    // Calculate base exponential backoff
    const exponentialDelay =
      options.baseDelay * Math.pow(options.backoffCoefficient, attempt - 1);

    // Cap at maximum delay
    const cappedDelay = Math.min(exponentialDelay, options.maxDelay);

    // Apply jitter if enabled
    if (options.jitter) {
      delay = this.applyJitter(
        cappedDelay,
        options.jitterType,
        operationType,
        attempt,
      );
    } else {
      delay = cappedDelay;
    }

    return Math.round(Math.max(delay, 0));
  }

  private applyJitter(
    delay: number,
    jitterType: string,
    operationType: string,
    attempt: number,
  ): number {
    switch (jitterType) {
      case "full":
        // Full jitter: random between 0 and calculated delay
        return Math.random() * delay;

      case "equal":
        // Equal jitter: half the delay + random half
        return delay * 0.5 + Math.random() * delay * 0.5;

      case "decorrelated":
        // Decorrelated jitter: prevents synchronized retries across clients
        const key = `${operationType}:${attempt}`;
        const previousDelay =
          this.decorrelatedDelays.get(key) || this.config.baseDelay;

        // Random between base delay and 3x previous delay
        const minDelay = this.config.baseDelay;
        const maxDelay = Math.min(previousDelay * 3, this.config.maxDelay);
        const newDelay = minDelay + Math.random() * (maxDelay - minDelay);

        this.decorrelatedDelays.set(key, newDelay);
        return newDelay;

      default:
        return delay;
    }
  }

  private defaultRetryCondition(error: Error, attempt: number): boolean {
    // Don't retry client errors (4xx) or validation errors
    const nonRetryableErrors = [
      "ValidationError",
      "UnauthorizedError",
      "ForbiddenError",
      "NotFoundError",
      "BadRequestError",
      "ConflictError",
      "UnprocessableEntityError",
    ];

    if (nonRetryableErrors.includes(error.name)) {
      return false;
    }

    // Don't retry if error message indicates a permanent failure
    const permanentErrorPatterns = [
      "invalid credentials",
      "authentication failed",
      "access denied",
      "permission denied",
      "quota exceeded",
      "rate limit exceeded",
      "malformed request",
      "invalid syntax",
      "schema validation failed",
    ];

    const errorMessage = error.message.toLowerCase();
    if (
      permanentErrorPatterns.some((pattern) => errorMessage.includes(pattern))
    ) {
      return false;
    }

    // Don't retry business logic errors
    const businessLogicPatterns = [
      "insufficient funds",
      "item not available",
      "duplicate entry",
      "constraint violation",
      "business rule violation",
    ];

    if (
      businessLogicPatterns.some((pattern) => errorMessage.includes(pattern))
    ) {
      return false;
    }

    // Retry network errors, timeouts, and server errors
    const retryablePatterns = [
      "timeout",
      "connection",
      "network",
      "unavailable",
      "temporary",
      "internal server error",
      "bad gateway",
      "service unavailable",
      "gateway timeout",
      "too many requests",
      "circuit breaker",
      "overloaded",
    ];

    if (retryablePatterns.some((pattern) => errorMessage.includes(pattern))) {
      return true;
    }

    // Check HTTP status codes if available
    const httpError = error as any;
    if (httpError.status || httpError.statusCode) {
      const status = httpError.status || httpError.statusCode;

      // Retry 5xx errors and certain 4xx errors
      if (status >= 500 || status === 408 || status === 429) {
        return true;
      }

      // Don't retry other 4xx errors
      if (status >= 400 && status < 500) {
        return false;
      }
    }

    // Default: retry for unknown errors (defensive approach)
    return true;
  }

  private defaultOnRetry = (
    error: Error,
    attempt: number,
    delay: number,
  ): void => {
    this.logger.warn(
      `⏳ Retrying operation in ${delay}ms (attempt ${attempt}):`,
      {
        error: error.message,
        type: error.constructor.name,
        delay,
      },
    );
  };

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private updateMetrics(
    operationType: string,
    event: string,
    retries?: number,
  ): void {
    if (!this.metrics.operationsByType[operationType]) {
      this.metrics.operationsByType[operationType] = {
        total: 0,
        successful: 0,
        failed: 0,
        retries: 0,
      };
    }

    const typeMetrics = this.metrics.operationsByType[operationType];

    switch (event) {
      case "start":
        this.metrics.totalOperations++;
        typeMetrics.total++;
        break;

      case "success":
        this.metrics.successfulOperations++;
        typeMetrics.successful++;
        if (retries) {
          this.metrics.totalRetries += retries;
          typeMetrics.retries += retries;
        }
        break;

      case "failed_non_retryable":
      case "failed_exhausted":
        this.metrics.failedOperations++;
        typeMetrics.failed++;
        if (retries) {
          this.metrics.totalRetries += retries;
          typeMetrics.retries += retries;
        }
        break;
    }

    // Update average
    this.metrics.avgRetriesPerOperation =
      this.metrics.totalOperations > 0
        ? this.metrics.totalRetries / this.metrics.totalOperations
        : 0;
  }

  private updateRetryMetrics(attempt: number): void {
    if (!this.metrics.retriesByAttempt[attempt]) {
      this.metrics.retriesByAttempt[attempt] = 0;
    }
    this.metrics.retriesByAttempt[attempt]++;
  }

  private setupMetricsLogging(): void {
    // Log metrics every 5 minutes
    setInterval(
      () => {
        if (this.metrics.totalOperations > 0) {
          this.logMetrics();
        }
      },
      5 * 60 * 1000,
    );
  }

  private logMetrics(): void {
    const successRate =
      this.metrics.totalOperations > 0
        ? (
            (this.metrics.successfulOperations / this.metrics.totalOperations) *
            100
          ).toFixed(2)
        : "0";

    this.logger.log(
      `📊 Retry Metrics - ` +
        `Total Operations: ${this.metrics.totalOperations}, ` +
        `Success Rate: ${successRate}%, ` +
        `Total Retries: ${this.metrics.totalRetries}, ` +
        `Avg Retries/Op: ${this.metrics.avgRetriesPerOperation.toFixed(2)}, ` +
        `Failed: ${this.metrics.failedOperations}`,
    );

    // Log per-operation type metrics
    Object.entries(this.metrics.operationsByType).forEach(([type, metrics]) => {
      const typeSuccessRate =
        metrics.total > 0
          ? ((metrics.successful / metrics.total) * 100).toFixed(1)
          : "0";
      const avgRetries =
        metrics.successful > 0
          ? (metrics.retries / metrics.successful).toFixed(1)
          : "0";

      this.logger.debug(
        `  📈 ${type}: ${metrics.total} ops, ${typeSuccessRate}% success, ${avgRetries} avg retries`,
      );
    });
  }
  // ===== PUBLIC UTILITY METHODS =====

  createOperationRetry<T>(operationType: string, options: RetryOptions = {}) {
    return (operation: () => Promise<T>): Promise<T> => {
      return this.executeWithRetry(operation, operationType, options);
    };
  }

  async executeWithCustomBackoff<T>(
    operation: () => Promise<T>,
    delays: number[],
    retryCondition: (error: Error, attempt: number) => boolean = this
      .defaultRetryCondition,
  ): Promise<T> {
    let lastError: Error;

    for (let attempt = 0; attempt < delays.length + 1; attempt++) {
      try {
        if (attempt > 0) {
          this.logger.debug(
            `🔄 Custom retry attempt ${attempt + 1}/${delays.length + 1}`,
          );
        }

        return await operation();
      } catch (error) {
        lastError = error as Error;

        if (
          !retryCondition(lastError, attempt + 1) ||
          attempt === delays.length
        ) {
          throw lastError;
        }

        const delay = delays[attempt];
        this.logger.warn(
          `⏳ Retrying in ${delay}ms (custom backoff):`,
          lastError.message,
        );
        await this.sleep(delay);
      }
    }

    throw lastError;
  }

  // Exponential backoff with fixed intervals
  createExponentialBackoff(
    baseDelay: number,
    maxDelay: number,
    attempts: number,
  ): number[] {
    const delays: number[] = [];
    for (let i = 0; i < attempts; i++) {
      const delay = Math.min(baseDelay * Math.pow(2, i), maxDelay);
      delays.push(delay);
    }
    return delays;
  }

  // Linear backoff
  createLinearBackoff(
    baseDelay: number,
    increment: number,
    attempts: number,
  ): number[] {
    const delays: number[] = [];
    for (let i = 0; i < attempts; i++) {
      delays.push(baseDelay + increment * i);
    }
    return delays;
  }

  // Fixed intervals
  createFixedBackoff(delay: number, attempts: number): number[] {
    return new Array(attempts).fill(delay);
  }

  // Fibonacci backoff
  createFibonacciBackoff(baseDelay: number, attempts: number): number[] {
    const delays: number[] = [];
    let a = 1,
      b = 1;

    for (let i = 0; i < attempts; i++) {
      delays.push(baseDelay * a);
      [a, b] = [b, a + b];
    }

    return delays;
  }

  // Retry with timeout
  async executeWithTimeout<T>(
    operation: () => Promise<T>,
    operationType: string,
    timeoutMs: number,
    options: RetryOptions = {},
  ): Promise<T> {
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(
        () => reject(new Error(`Operation timeout after ${timeoutMs}ms`)),
        timeoutMs,
      );
    });

    return Promise.race([
      this.executeWithRetry(operation, operationType, options),
      timeoutPromise,
    ]);
  }

  // Bulk retry operations
  async executeMultipleWithRetry<T>(
    operations: Array<() => Promise<T>>,
    operationType: string,
    options: RetryOptions = {},
    concurrency: number = 3,
  ): Promise<Array<T | Error>> {
    const results: Array<T | Error> = [];

    // Process in batches
    for (let i = 0; i < operations.length; i += concurrency) {
      const batch = operations.slice(i, i + concurrency);

      const batchPromises = batch.map(async (operation, index) => {
        try {
          return await this.executeWithRetry(
            operation,
            `${operationType}[${i + index}]`,
            options,
          );
        } catch (error) {
          return error as Error;
        }
      });

      const batchResults = await Promise.all(batchPromises);
      results.push(...batchResults);
    }

    return results;
  }

  // Conditional retry based on result
  async executeWithResultCondition<T>(
    operation: () => Promise<T>,
    operationType: string,
    resultCondition: (result: T) => boolean,
    options: RetryOptions = {},
  ): Promise<T> {
    const modifiedOptions = {
      ...options,
      onSuccess: (result: T, attempt: number) => {
        if (
          !resultCondition(result) &&
          attempt < (options.maxAttempts || this.config.maxAttempts)
        ) {
          throw new Error("Result condition not met, retrying...");
        }
        if (options.onSuccess) options.onSuccess(result, attempt);
      },
    };

    return this.executeWithRetry(operation, operationType, modifiedOptions);
  }

  // Circuit breaker integration
  async executeWithCircuitBreaker<T>(
    operation: () => Promise<T>,
    operationType: string,
    circuitBreaker: any, // CircuitBreaker instance
    options: RetryOptions = {},
  ): Promise<T> {
    const wrappedOperation = () => {
      return circuitBreaker.fire();
    };

    return this.executeWithRetry(wrappedOperation, operationType, options);
  }

  // Retry with rate limiting
  async executeWithRateLimit<T>(
    operation: () => Promise<T>,
    operationType: string,
    rateLimitConfig: { maxConcurrent: number; timeWindow: number },
    options: RetryOptions = {},
  ): Promise<T> {
    // Simple semaphore implementation
    const semaphore = this.getSemaphore(
      operationType,
      rateLimitConfig.maxConcurrent,
    );

    await semaphore.acquire();

    try {
      return await this.executeWithRetry(operation, operationType, options);
    } finally {
      semaphore.release();
    }
  }

  private semaphores = new Map<
    string,
    { count: number; max: number; waiting: Array<() => void> }
  >();

  private getSemaphore(key: string, max: number) {
    if (!this.semaphores.has(key)) {
      this.semaphores.set(key, { count: 0, max, waiting: [] });
    }

    const semaphore = this.semaphores.get(key)!;

    return {
      acquire: (): Promise<void> => {
        return new Promise<void>((resolve) => {
          if (semaphore.count < semaphore.max) {
            semaphore.count++;
            resolve();
          } else {
            semaphore.waiting.push(() => {
              semaphore.count++;
              resolve();
            });
          }
        });
      },
      release: (): void => {
        semaphore.count--;
        if (semaphore.waiting.length > 0) {
          const next = semaphore.waiting.shift()!;
          next();
        }
      },
    };
  }

  // Adaptive retry - adjusts retry behavior based on success rates
  async executeWithAdaptiveRetry<T>(
    operation: () => Promise<T>,
    operationType: string,
    options: RetryOptions = {},
  ): Promise<T> {
    const typeMetrics = this.metrics.operationsByType[operationType];

    if (typeMetrics && typeMetrics.total > 10) {
      const successRate = typeMetrics.successful / typeMetrics.total;
      const avgRetries =
        typeMetrics.retries / Math.max(typeMetrics.successful, 1);

      // Adjust retry behavior based on historical performance
      if (successRate < 0.5) {
        // Low success rate - be more aggressive with retries
        options.maxAttempts = Math.min(
          (options.maxAttempts || this.config.maxAttempts) + 2,
          10,
        );
        options.baseDelay = (options.baseDelay || this.config.baseDelay) * 1.5;
      } else if (successRate > 0.95 && avgRetries < 0.5) {
        // High success rate - reduce retry overhead
        options.maxAttempts = Math.max(
          (options.maxAttempts || this.config.maxAttempts) - 1,
          1,
        );
        options.baseDelay = (options.baseDelay || this.config.baseDelay) * 0.8;
      }
    }

    return this.executeWithRetry(operation, operationType, options);
  }

  // Retry with progressive timeout
  async executeWithProgressiveTimeout<T>(
    operation: () => Promise<T>,
    operationType: string,
    baseTimeout: number,
    options: RetryOptions = {},
  ): Promise<T> {
    const wrappedOperation = (attempt: number = 1) => {
      const timeout = baseTimeout * Math.pow(1.5, attempt - 1); // Progressive timeout

      return Promise.race([
        operation(),
        new Promise<never>((_, reject) => {
          setTimeout(
            () =>
              reject(
                new Error(`Timeout after ${timeout}ms on attempt ${attempt}`),
              ),
            timeout,
          );
        }),
      ]);
    };

    return this.executeWithRetry(
      () => wrappedOperation(),
      operationType,
      options,
    );
  }

  // ===== METRICS AND MONITORING =====

  getMetrics(): RetryMetrics {
    return { ...this.metrics };
  }

  getOperationMetrics(operationType: string) {
    return this.metrics.operationsByType[operationType] || null;
  }

  getDetailedMetrics() {
    return {
      summary: this.getMetrics(),
      retryDistribution: { ...this.metrics.retriesByAttempt },
      operationBreakdown: Object.entries(this.metrics.operationsByType).map(
        ([type, metrics]) => ({
          type,
          ...metrics,
          successRate:
            metrics.total > 0
              ? ((metrics.successful / metrics.total) * 100).toFixed(2) + "%"
              : "0%",
          avgRetries:
            metrics.successful > 0
              ? (metrics.retries / metrics.successful).toFixed(2)
              : "0",
        }),
      ),
      recommendations: this.generateRecommendations(),
    };
  }

  private generateRecommendations(): string[] {
    const recommendations: string[] = [];
    const overallSuccessRate =
      this.metrics.totalOperations > 0
        ? this.metrics.successfulOperations / this.metrics.totalOperations
        : 1;

    if (overallSuccessRate < 0.8) {
      recommendations.push(
        "Overall success rate is below 80%. Consider reviewing error handling and retry conditions.",
      );
    }

    if (this.metrics.avgRetriesPerOperation > 2) {
      recommendations.push(
        "Average retries per operation is high. Consider optimizing services or adjusting retry delays.",
      );
    }

    // Check individual operations
    Object.entries(this.metrics.operationsByType).forEach(([type, metrics]) => {
      const successRate =
        metrics.total > 0 ? metrics.successful / metrics.total : 1;
      const avgRetries =
        metrics.successful > 0 ? metrics.retries / metrics.successful : 0;

      if (successRate < 0.7) {
        recommendations.push(
          `Operation '${type}' has low success rate (${(successRate * 100).toFixed(1)}%). Review service reliability.`,
        );
      }

      if (avgRetries > 3) {
        recommendations.push(
          `Operation '${type}' requires many retries on average (${avgRetries.toFixed(1)}). Consider longer initial delays.`,
        );
      }
    });

    return recommendations;
  }

  resetMetrics(): void {
    this.metrics.totalOperations = 0;
    this.metrics.successfulOperations = 0;
    this.metrics.failedOperations = 0;
    this.metrics.totalRetries = 0;
    this.metrics.retriesByAttempt = {};
    this.metrics.avgRetriesPerOperation = 0;
    this.metrics.operationsByType = {};
    this.decorrelatedDelays.clear();

    this.logger.log("🔄 Retry metrics reset");
  }

  // Health check
  getHealthStatus(): {
    status: "healthy" | "degraded" | "unhealthy";
    metrics: RetryMetrics;
    analysis: {
      successRate: number;
      avgRetriesPerOperation: number;
      highRetryOperations: string[];
      recentErrors: number;
    };
  } {
    const successRate =
      this.metrics.totalOperations > 0
        ? (this.metrics.successfulOperations / this.metrics.totalOperations) *
          100
        : 100;

    // Find operations with high retry rates
    const highRetryOperations = Object.entries(this.metrics.operationsByType)
      .filter(([_, metrics]) => {
        const avgRetries =
          metrics.successful > 0 ? metrics.retries / metrics.successful : 0;
        return avgRetries > 2; // More than 2 retries on average
      })
      .map(([type]) => type);

    // Determine health status
    let status: "healthy" | "degraded" | "unhealthy";
    if (successRate >= 95 && this.metrics.avgRetriesPerOperation < 1) {
      status = "healthy";
    } else if (successRate >= 85 && this.metrics.avgRetriesPerOperation < 2) {
      status = "degraded";
    } else {
      status = "unhealthy";
    }

    return {
      status,
      metrics: this.getMetrics(),
      analysis: {
        successRate,
        avgRetriesPerOperation: this.metrics.avgRetriesPerOperation,
        highRetryOperations,
        recentErrors: this.metrics.failedOperations,
      },
    };
  }

  // Configuration helpers
  createConfigForOperation(operationType: string): RetryOptions {
    const typeMetrics = this.metrics.operationsByType[operationType];

    if (!typeMetrics || typeMetrics.total < 5) {
      // Use default configuration for new or low-traffic operations
      return {
        maxAttempts: this.config.maxAttempts,
        baseDelay: this.config.baseDelay,
        jitter: true,
        jitterType: "decorrelated",
      };
    }

    // Optimize based on historical performance
    const successRate = typeMetrics.successful / typeMetrics.total;
    const avgRetries =
      typeMetrics.retries / Math.max(typeMetrics.successful, 1);

    return {
      maxAttempts: successRate > 0.9 ? 3 : successRate > 0.7 ? 5 : 7,
      baseDelay:
        avgRetries > 2 ? this.config.baseDelay * 1.5 : this.config.baseDelay,
      maxDelay: this.config.maxDelay,
      jitter: true,
      jitterType: "decorrelated",
    };
  }
}

// Export utility functions for standalone use
export const RetryUtils = {
  exponentialBackoff: (
    baseDelay: number,
    maxDelay: number,
    attempts: number,
  ): number[] => {
    const delays: number[] = [];
    for (let i = 0; i < attempts; i++) {
      const delay = Math.min(baseDelay * Math.pow(2, i), maxDelay);
      delays.push(delay);
    }
    return delays;
  },

  fullJitter: (delay: number): number => Math.random() * delay,

  equalJitter: (delay: number): number =>
    delay * 0.5 + Math.random() * delay * 0.5,

  sleep: (ms: number): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, ms)),

  isRetryableError: (error: Error): boolean => {
    const retryablePatterns = [
      "timeout",
      "connection",
      "network",
      "unavailable",
      "temporary",
      "internal server error",
      "bad gateway",
      "service unavailable",
      "gateway timeout",
    ];

    return retryablePatterns.some((pattern) =>
      error.message.toLowerCase().includes(pattern),
    );
  },
};
