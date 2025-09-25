import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from './redis.service';
import { v4 as uuidv4 } from 'uuid';

export interface SingleFlightOptions {
  lockTtlMs?: number;
  waitTimeoutMs?: number;
  retryIntervalMs?: number;
}

@Injectable()
export class SingleFlightService {
  private readonly logger = new Logger(SingleFlightService.name);
  private readonly inflightRequests = new Map<string, Promise<any>>();
  private readonly defaultOptions: Required<SingleFlightOptions> = {
    lockTtlMs: 5000, // 5 seconds
    waitTimeoutMs: 3000, // 3 seconds
    retryIntervalMs: 100, // 100ms
  };

  constructor(private readonly redisService: RedisService) {}

  /**
   * Execute a function ensuring only one instance runs for the same key
   * Uses local in-memory deduplication first, then distributed Redis locks
   */
  async execute<T>(
    key: string,
    loader: () => Promise<T>,
    options: SingleFlightOptions = {},
  ): Promise<T> {
    const opts = { ...this.defaultOptions, ...options };

    // First, check local inflight requests (same process)
    if (this.inflightRequests.has(key)) {
      this.logger.debug(`SingleFlight: Waiting for local inflight request: ${key}`);
      return this.inflightRequests.get(key)!;
    }

    // Create the promise for this request
    const promise = this.executeWithDistributedLock(key, loader, opts);

    // Store it locally to prevent other local requests
    this.inflightRequests.set(key, promise);

    try {
      const result = await promise;
      return result;
    } finally {
      // Clean up the inflight request
      this.inflightRequests.delete(key);
    }
  }

  private async executeWithDistributedLock<T>(
    key: string,
    loader: () => Promise<T>,
    options: Required<SingleFlightOptions>,
  ): Promise<T> {
    const lockKey = `singleflight:${key}`;
    const lockValue = uuidv4();
    const startTime = Date.now();

    // Try to acquire the distributed lock
    const acquired = await this.redisService.acquireLock(
      lockKey,
      options.lockTtlMs,
      lockValue,
    );

    if (acquired) {
      // We got the lock, execute the loader
      this.logger.debug(`SingleFlight: Acquired lock for key: ${key}`);
      try {
        const result = await loader();
        this.logger.debug(`SingleFlight: Completed execution for key: ${key}`);
        return result;
      } catch (error) {
        this.logger.error(`SingleFlight: Error executing loader for key ${key}:`, error);
        throw error;
      } finally {
        // Always release the lock
        await this.redisService.releaseLock(lockKey, lockValue);
        this.logger.debug(`SingleFlight: Released lock for key: ${key}`);
      }
    } else {
      // Someone else has the lock, wait for them to finish
      this.logger.debug(`SingleFlight: Waiting for distributed lock for key: ${key}`);
      return this.waitForResult(key, options, startTime);
    }
  }

  private async waitForResult<T>(
    key: string,
    options: Required<SingleFlightOptions>,
    startTime: number,
  ): Promise<T> {
    const lockKey = `singleflight:${key}`;
    const resultKey = `singleflight:result:${key}`;

    while (Date.now() - startTime < options.waitTimeoutMs) {
      // Check if the lock is still held
      const lockExists = await this.redisService.exists(lockKey);

      if (!lockExists) {
        // Lock is gone, check if there's a cached result
        const result = await this.redisService.get(resultKey);
        if (result) {
          this.logger.debug(`SingleFlight: Found cached result for key: ${key}`);
          try {
            return JSON.parse(result);
          } catch (error) {
            this.logger.error(`SingleFlight: Error parsing cached result for key ${key}:`, error);
          }
        }

        // No cached result, the original request might have failed
        // Try to acquire the lock ourselves
        break;
      }

      // Wait a bit before checking again
      await this.sleep(options.retryIntervalMs);
    }

    // If we get here, either we timed out or the lock was released without a result
    // Try to acquire the lock and execute ourselves
    this.logger.warn(`SingleFlight: Timeout or no result for key ${key}, trying to acquire lock`);

    const lockValue = uuidv4();
    const acquired = await this.redisService.acquireLock(
      lockKey,
      options.lockTtlMs,
      lockValue,
    );

    if (!acquired) {
      throw new Error(`SingleFlight: Timeout waiting for result and failed to acquire lock for key: ${key}`);
    }

    // We got the lock after waiting, but no loader function available here
    // This is a fallback scenario - ideally shouldn't happen
    await this.redisService.releaseLock(lockKey, lockValue);
    throw new Error(`SingleFlight: No loader available for retry on key: ${key}`);
  }

  /**
   * Store the result of a successful execution for other waiters
   */
  async storeResult<T>(key: string, result: T, ttlSeconds: number = 30): Promise<void> {
    const resultKey = `singleflight:result:${key}`;
    try {
      await this.redisService.set(
        resultKey,
        JSON.stringify(result),
        ttlSeconds,
      );
      this.logger.debug(`SingleFlight: Stored result for key: ${key}`);
    } catch (error) {
      this.logger.error(`SingleFlight: Error storing result for key ${key}:`, error);
    }
  }

  /**
   * Execute with automatic result caching
   */
  async executeWithCaching<T>(
    key: string,
    loader: () => Promise<T>,
    options: SingleFlightOptions & { resultTtlSeconds?: number } = {},
  ): Promise<T> {
    const { resultTtlSeconds = 30, ...singleFlightOptions } = options;

    return this.execute(key, async () => {
      const result = await loader();
      // Store the result for other potential waiters
      await this.storeResult(key, result, resultTtlSeconds);
      return result;
    }, singleFlightOptions);
  }

  /**
   * Get statistics about current inflight requests
   */
  getStats() {
    return {
      inflightCount: this.inflightRequests.size,
      inflightKeys: Array.from(this.inflightRequests.keys()),
    };
  }

  /**
   * Clear all inflight requests (useful for testing or shutdown)
   */
  clear(): void {
    this.inflightRequests.clear();
    this.logger.log('SingleFlight: Cleared all inflight requests');
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}