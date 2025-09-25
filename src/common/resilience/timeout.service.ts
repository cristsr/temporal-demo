import { Injectable, Logger } from '@nestjs/common';

export interface TimeoutOptions {
  timeoutMs: number;
  name?: string;
  onTimeout?: (timeoutMs: number) => void;
}

export interface TimeoutStats {
  name: string;
  totalExecutions: number;
  timeouts: number;
  successes: number;
  averageExecutionTime: number;
  timeoutRate: number;
}

export class TimeoutError extends Error {
  constructor(message: string, public readonly timeoutMs: number) {
    super(message);
    this.name = 'TimeoutError';
  }
}

@Injectable()
export class TimeoutService {
  private readonly logger = new Logger(TimeoutService.name);
  private readonly timeoutStats = new Map<string, TimeoutStats>();

  /**
   * Execute a function with timeout protection
   */
  async execute<T>(
    fn: () => Promise<T>,
    options: TimeoutOptions,
  ): Promise<T> {
    const { timeoutMs, name = 'default', onTimeout } = options;
    const startTime = Date.now();

    // Initialize stats if not exists
    if (!this.timeoutStats.has(name)) {
      this.timeoutStats.set(name, {
        name,
        totalExecutions: 0,
        timeouts: 0,
        successes: 0,
        averageExecutionTime: 0,
        timeoutRate: 0,
      });
    }

    const stats = this.timeoutStats.get(name)!;
    stats.totalExecutions++;

    return new Promise<T>((resolve, reject) => {
      let isCompleted = false;

      // Set up timeout
      const timeoutHandle = setTimeout(() => {
        if (!isCompleted) {
          isCompleted = true;
          stats.timeouts++;
          stats.timeoutRate = stats.timeouts / stats.totalExecutions;

          const error = new TimeoutError(
            `Operation '${name}' timed out after ${timeoutMs}ms`,
            timeoutMs,
          );

          this.logger.warn(`Timeout occurred for '${name}' after ${timeoutMs}ms`);

          if (onTimeout) {
            onTimeout(timeoutMs);
          }

          reject(error);
        }
      }, timeoutMs);

      // Execute the function
      fn()
        .then((result) => {
          if (!isCompleted) {
            isCompleted = true;
            clearTimeout(timeoutHandle);

            const executionTime = Date.now() - startTime;
            stats.successes++;
            stats.averageExecutionTime = (
              (stats.averageExecutionTime * (stats.successes - 1) + executionTime) / stats.successes
            );
            stats.timeoutRate = stats.timeouts / stats.totalExecutions;

            this.logger.debug(`Operation '${name}' completed in ${executionTime}ms`);
            resolve(result);
          }
        })
        .catch((error) => {
          if (!isCompleted) {
            isCompleted = true;
            clearTimeout(timeoutHandle);

            const executionTime = Date.now() - startTime;
            stats.averageExecutionTime = (
              (stats.averageExecutionTime * stats.successes + executionTime) / (stats.successes + 1)
            );
            stats.timeoutRate = stats.timeouts / stats.totalExecutions;

            this.logger.error(`Operation '${name}' failed after ${executionTime}ms:`, error.message);
            reject(error);
          }
        });
    });
  }

  /**
   * Create a timeout wrapper for any async function
   */
  createWrapper<T extends any[], R>(
    name: string,
    fn: (...args: T) => Promise<R>,
    timeoutMs: number,
    onTimeout?: (timeoutMs: number) => void,
  ): (...args: T) => Promise<R> {
    return async (...args: T): Promise<R> => {
      return this.execute(
        () => fn(...args),
        { timeoutMs, name, onTimeout },
      );
    };
  }

  /**
   * Create timeout wrapper with different timeouts for different scenarios
   */
  createAdaptiveWrapper<T extends any[], R>(
    name: string,
    fn: (...args: T) => Promise<R>,
    timeoutStrategy: {
      default: number;
      fast?: number;
      slow?: number;
      critical?: number;
    },
    scenarioDetector?: (...args: T) => 'default' | 'fast' | 'slow' | 'critical',
  ): (...args: T) => Promise<R> {
    return async (...args: T): Promise<R> => {
      const scenario = scenarioDetector ? scenarioDetector(...args) : 'default';
      const timeoutMs = timeoutStrategy[scenario] || timeoutStrategy.default;

      return this.execute(
        () => fn(...args),
        {
          timeoutMs,
          name: `${name}_${scenario}`,
          onTimeout: (timeout) => {
            this.logger.warn(`Adaptive timeout triggered for ${name} (${scenario}): ${timeout}ms`);
          },
        },
      );
    };
  }

  /**
   * Execute with progressive timeout (retry with increasing timeout)
   */
  async executeWithProgressiveTimeout<T>(
    fn: () => Promise<T>,
    options: {
      initialTimeoutMs: number;
      maxTimeoutMs: number;
      timeoutMultiplier?: number;
      maxAttempts?: number;
      name?: string;
    },
  ): Promise<T> {
    const {
      initialTimeoutMs,
      maxTimeoutMs,
      timeoutMultiplier = 2,
      maxAttempts = 3,
      name = 'progressive',
    } = options;

    let currentTimeout = initialTimeoutMs;
    let attempt = 0;
    let lastError: any;

    while (attempt < maxAttempts) {
      attempt++;

      try {
        return await this.execute(fn, {
          timeoutMs: Math.min(currentTimeout, maxTimeoutMs),
          name: `${name}_attempt_${attempt}`,
        });
      } catch (error) {
        lastError = error;

        if (!(error instanceof TimeoutError)) {
          // If it's not a timeout error, don't retry
          throw error;
        }

        if (attempt >= maxAttempts) {
          break;
        }

        this.logger.warn(
          `Progressive timeout attempt ${attempt}/${maxAttempts} failed for '${name}' with ${currentTimeout}ms timeout. Trying with ${Math.min(currentTimeout * timeoutMultiplier, maxTimeoutMs)}ms`,
        );

        currentTimeout *= timeoutMultiplier;
      }
    }

    throw lastError;
  }

  /**
   * Execute multiple functions in parallel with individual timeouts
   */
  async executeParallel<T>(
    operations: Array<{
      fn: () => Promise<T>;
      timeoutMs: number;
      name: string;
    }>,
    options: {
      failFast?: boolean;
      collectErrors?: boolean;
    } = {},
  ): Promise<T[]> {
    const { failFast = false, collectErrors = false } = options;

    const promises = operations.map(({ fn, timeoutMs, name }, index) =>
      this.execute(fn, { timeoutMs, name })
        .catch(error => {
          if (collectErrors) {
            return { error, index };
          }
          throw error;
        }),
    );

    if (failFast) {
      return Promise.all(promises) as Promise<T[]>;
    } else {
      const results = await Promise.allSettled(promises);
      const successes: T[] = [];
      const errors: any[] = [];

      results.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          if (collectErrors && (result.value as any)?.error) {
            errors.push({ ...(result.value as any), operation: operations[index].name });
          } else {
            successes.push(result.value as T);
          }
        } else {
          errors.push({ error: result.reason, operation: operations[index].name, index });
        }
      });

      if (errors.length > 0 && !collectErrors) {
        throw new Error(`Some operations failed: ${errors.map(e => e.operation).join(', ')}`);
      }

      return collectErrors ? { successes, errors } as any : successes;
    }
  }

  /**
   * Race multiple operations with timeout
   */
  async raceWithTimeout<T>(
    operations: Array<{
      fn: () => Promise<T>;
      name: string;
    }>,
    globalTimeoutMs: number,
  ): Promise<{ result: T; winner: string; executionTime: number }> {
    const startTime = Date.now();

    const promises = operations.map(({ fn, name }) =>
      fn().then(result => ({ result, winner: name })),
    );

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(new TimeoutError(
          `Race operation timed out after ${globalTimeoutMs}ms`,
          globalTimeoutMs,
        ));
      }, globalTimeoutMs);
    });

    const { result, winner } = await Promise.race([...promises, timeoutPromise]);
    const executionTime = Date.now() - startTime;

    this.logger.log(`Race won by '${winner}' in ${executionTime}ms`);

    return { result, winner, executionTime };
  }

  /**
   * Get statistics for all timeout operations
   */
  getAllStats(): TimeoutStats[] {
    return Array.from(this.timeoutStats.values());
  }

  /**
   * Get statistics for a specific timeout operation
   */
  getStats(name: string): TimeoutStats | null {
    return this.timeoutStats.get(name) || null;
  }

  /**
   * Clear statistics for a specific operation
   */
  clearStats(name: string): boolean {
    return this.timeoutStats.delete(name);
  }

  /**
   * Clear all statistics
   */
  clearAllStats(): void {
    this.timeoutStats.clear();
  }

  /**
   * Get operations that are experiencing high timeout rates
   */
  getHighTimeoutRateOperations(threshold: number = 0.1): TimeoutStats[] {
    return this.getAllStats().filter(stat =>
      stat.totalExecutions > 10 && stat.timeoutRate > threshold
    );
  }
}