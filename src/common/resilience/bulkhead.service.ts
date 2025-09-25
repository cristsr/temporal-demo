import { Injectable, Logger } from '@nestjs/common';

export interface BulkheadOptions {
  name: string;
  maxConcurrent: number;
  maxQueue?: number;
  queueTimeoutMs?: number;
  onReject?: (reason: string) => void;
}

export interface BulkheadStats {
  name: string;
  maxConcurrent: number;
  currentActive: number;
  currentQueued: number;
  totalExecuted: number;
  totalRejected: number;
  totalTimeouts: number;
  averageExecutionTime: number;
  rejectionRate: number;
}

export class BulkheadRejectError extends Error {
  constructor(message: string, public readonly reason: 'capacity' | 'queue_full' | 'timeout') {
    super(message);
    this.name = 'BulkheadRejectError';
  }
}

interface QueuedRequest<T> {
  resolve: (value: T) => void;
  reject: (error: Error) => void;
  fn: () => Promise<T>;
  timestamp: number;
  timeoutHandle?: NodeJS.Timeout;
}

@Injectable()
export class BulkheadService {
  private readonly logger = new Logger(BulkheadService.name);
  private readonly bulkheads = new Map<string, {
    options: BulkheadOptions;
    activeRequests: Set<Promise<any>>;
    queue: QueuedRequest<any>[];
    stats: BulkheadStats;
  }>();

  /**
   * Create or get a bulkhead
   */
  private getBulkhead(options: BulkheadOptions) {
    if (this.bulkheads.has(options.name)) {
      return this.bulkheads.get(options.name)!;
    }

    const bulkhead = {
      options,
      activeRequests: new Set<Promise<any>>(),
      queue: [] as QueuedRequest<any>[],
      stats: {
        name: options.name,
        maxConcurrent: options.maxConcurrent,
        currentActive: 0,
        currentQueued: 0,
        totalExecuted: 0,
        totalRejected: 0,
        totalTimeouts: 0,
        averageExecutionTime: 0,
        rejectionRate: 0,
      },
    };

    this.bulkheads.set(options.name, bulkhead);
    this.logger.log(`Bulkhead created: ${options.name} (max concurrent: ${options.maxConcurrent})`);

    return bulkhead;
  }

  /**
   * Execute a function with bulkhead isolation
   */
  async execute<T>(
    fn: () => Promise<T>,
    options: BulkheadOptions,
  ): Promise<T> {
    const bulkhead = this.getBulkhead(options);
    const { activeRequests, queue, stats } = bulkhead;

    // Check if we can execute immediately
    if (activeRequests.size < options.maxConcurrent) {
      return this.executeImmediately(fn, bulkhead);
    }

    // Check if we can queue the request
    const maxQueue = options.maxQueue || options.maxConcurrent * 2;
    if (queue.length >= maxQueue) {
      stats.totalRejected++;
      stats.rejectionRate = stats.totalRejected / (stats.totalExecuted + stats.totalRejected);

      const error = new BulkheadRejectError(
        `Bulkhead ${options.name} queue is full (${queue.length}/${maxQueue})`,
        'queue_full',
      );

      this.logger.warn(`Bulkhead ${options.name} queue full, rejecting request`);

      if (options.onReject) {
        options.onReject('queue_full');
      }

      throw error;
    }

    // Queue the request
    return this.queueRequest(fn, bulkhead);
  }

  /**
   * Execute function immediately
   */
  private async executeImmediately<T>(
    fn: () => Promise<T>,
    bulkhead: ReturnType<typeof this.getBulkhead>,
  ): Promise<T> {
    const { activeRequests, stats } = bulkhead;
    const startTime = Date.now();

    stats.currentActive = activeRequests.size + 1;

    const promise = fn().finally(() => {
      const executionTime = Date.now() - startTime;
      stats.totalExecuted++;
      stats.averageExecutionTime = (
        (stats.averageExecutionTime * (stats.totalExecuted - 1) + executionTime) / stats.totalExecuted
      );
      stats.rejectionRate = stats.totalRejected / (stats.totalExecuted + stats.totalRejected);

      activeRequests.delete(promise);
      stats.currentActive = activeRequests.size;

      this.processQueue(bulkhead);
    });

    activeRequests.add(promise);
    return promise;
  }

  /**
   * Queue a request for later execution
   */
  private async queueRequest<T>(
    fn: () => Promise<T>,
    bulkhead: ReturnType<typeof this.getBulkhead>,
  ): Promise<T> {
    const { queue, stats, options } = bulkhead;

    return new Promise<T>((resolve, reject) => {
      const queuedRequest: QueuedRequest<T> = {
        resolve,
        reject,
        fn,
        timestamp: Date.now(),
      };

      // Set up timeout if specified
      if (options.queueTimeoutMs) {
        queuedRequest.timeoutHandle = setTimeout(() => {
          // Remove from queue
          const index = queue.indexOf(queuedRequest);
          if (index !== -1) {
            queue.splice(index, 1);
            stats.currentQueued = queue.length;
            stats.totalTimeouts++;

            const error = new BulkheadRejectError(
              `Bulkhead ${options.name} request timed out in queue after ${options.queueTimeoutMs}ms`,
              'timeout',
            );

            this.logger.warn(`Bulkhead ${options.name} queue timeout for request`);

            if (options.onReject) {
              options.onReject('timeout');
            }

            reject(error);
          }
        }, options.queueTimeoutMs);
      }

      queue.push(queuedRequest);
      stats.currentQueued = queue.length;

      this.logger.debug(`Request queued in bulkhead ${options.name} (${queue.length} in queue)`);
    });
  }

  /**
   * Process the next item in queue if there's capacity
   */
  private processQueue(bulkhead: ReturnType<typeof this.getBulkhead>): void {
    const { activeRequests, queue, stats, options } = bulkhead;

    if (activeRequests.size >= options.maxConcurrent || queue.length === 0) {
      return;
    }

    const queuedRequest = queue.shift()!;
    stats.currentQueued = queue.length;

    // Clear timeout if it exists
    if (queuedRequest.timeoutHandle) {
      clearTimeout(queuedRequest.timeoutHandle);
    }

    // Execute the queued request
    this.executeImmediately(queuedRequest.fn, bulkhead)
      .then(queuedRequest.resolve)
      .catch(queuedRequest.reject);

    this.logger.debug(`Processed queued request in bulkhead ${options.name} (${queue.length} remaining)`);
  }

  /**
   * Create a bulkhead wrapper for any async function
   */
  createWrapper<T extends any[], R>(
    name: string,
    fn: (...args: T) => Promise<R>,
    options: Omit<BulkheadOptions, 'name'>,
  ): (...args: T) => Promise<R> {
    const bulkheadOptions: BulkheadOptions = { ...options, name };

    return async (...args: T): Promise<R> => {
      return this.execute(() => fn(...args), bulkheadOptions);
    };
  }

  /**
   * Create bulkhead for different domains/services
   */
  createDomainBulkheads(domains: {
    [domainName: string]: {
      maxConcurrent: number;
      maxQueue?: number;
      queueTimeoutMs?: number;
    };
  }) {
    const domainWrappers = Object.entries(domains).reduce((acc, [domainName, config]) => {
      acc[domainName] = {
        execute: <T>(fn: () => Promise<T>) => {
          return this.execute(fn, {
            name: `domain_${domainName}`,
            ...config,
          });
        },
        wrapper: <T extends any[], R>(fn: (...args: T) => Promise<R>) => {
          return this.createWrapper(`domain_${domainName}`, fn, config);
        },
      };
      return acc;
    }, {} as any);

    return domainWrappers;
  }

  /**
   * Create adaptive bulkhead that adjusts based on performance
   */
  createAdaptiveBulkhead(options: {
    name: string;
    initialConcurrent: number;
    minConcurrent?: number;
    maxConcurrent?: number;
    adaptationIntervalMs?: number;
    targetSuccessRate?: number;
  }) {
    const {
      name,
      initialConcurrent,
      minConcurrent = 1,
      maxConcurrent = initialConcurrent * 3,
      adaptationIntervalMs = 30000, // 30 seconds
      targetSuccessRate = 0.95,
    } = options;

    let currentConcurrent = initialConcurrent;
    let adaptationTimeout: NodeJS.Timeout;

    const adapt = () => {
      const stats = this.getStats(name);
      if (!stats || stats.totalExecuted < 10) {
        return; // Not enough data
      }

      const successRate = 1 - stats.rejectionRate;

      if (successRate < targetSuccessRate && currentConcurrent > minConcurrent) {
        // Decrease concurrency
        currentConcurrent = Math.max(minConcurrent, currentConcurrent - 1);
        this.logger.log(`Adaptive bulkhead ${name}: Decreased concurrency to ${currentConcurrent} (success rate: ${successRate})`);
      } else if (successRate > targetSuccessRate && currentConcurrent < maxConcurrent) {
        // Increase concurrency
        currentConcurrent = Math.min(maxConcurrent, currentConcurrent + 1);
        this.logger.log(`Adaptive bulkhead ${name}: Increased concurrency to ${currentConcurrent} (success rate: ${successRate})`);
      }

      // Update bulkhead configuration
      const bulkhead = this.bulkheads.get(name);
      if (bulkhead) {
        bulkhead.options.maxConcurrent = currentConcurrent;
        bulkhead.stats.maxConcurrent = currentConcurrent;
      }
    };

    // Set up periodic adaptation
    adaptationTimeout = setInterval(adapt, adaptationIntervalMs);

    return {
      execute: <T>(fn: () => Promise<T>) => {
        return this.execute(fn, {
          name,
          maxConcurrent: currentConcurrent,
        });
      },
      getCurrentConcurrency: () => currentConcurrent,
      stopAdaptation: () => clearInterval(adaptationTimeout),
    };
  }

  /**
   * Get statistics for all bulkheads
   */
  getAllStats(): BulkheadStats[] {
    return Array.from(this.bulkheads.values()).map(b => ({ ...b.stats }));
  }

  /**
   * Get statistics for a specific bulkhead
   */
  getStats(name: string): BulkheadStats | null {
    const bulkhead = this.bulkheads.get(name);
    return bulkhead ? { ...bulkhead.stats } : null;
  }

  /**
   * Clear statistics for a specific bulkhead
   */
  clearStats(name: string): boolean {
    const bulkhead = this.bulkheads.get(name);
    if (bulkhead) {
      Object.assign(bulkhead.stats, {
        totalExecuted: 0,
        totalRejected: 0,
        totalTimeouts: 0,
        averageExecutionTime: 0,
        rejectionRate: 0,
      });
      return true;
    }
    return false;
  }

  /**
   * Get bulkheads with high rejection rates
   */
  getHighRejectionRateBulkheads(threshold: number = 0.1): BulkheadStats[] {
    return this.getAllStats().filter(stat =>
      stat.totalExecuted > 10 && stat.rejectionRate > threshold
    );
  }

  /**
   * Get system capacity utilization
   */
  getSystemUtilization() {
    const allStats = this.getAllStats();
    const totalCapacity = allStats.reduce((sum, stat) => sum + stat.maxConcurrent, 0);
    const totalActive = allStats.reduce((sum, stat) => sum + stat.currentActive, 0);
    const totalQueued = allStats.reduce((sum, stat) => sum + stat.currentQueued, 0);

    return {
      totalCapacity,
      totalActive,
      totalQueued,
      utilizationRate: totalCapacity > 0 ? totalActive / totalCapacity : 0,
      queuePressure: totalActive > 0 ? totalQueued / totalActive : 0,
      bulkheads: allStats.length,
    };
  }

  /**
   * Health check for bulkheads
   */
  healthCheck(): {
    healthy: boolean;
    utilization: ReturnType<typeof this.getSystemUtilization>;
    highRejectionCount: number;
    issues: string[];
  } {
    const utilization = this.getSystemUtilization();
    const highRejection = this.getHighRejectionRateBulkheads(0.2);
    const issues: string[] = [];

    if (utilization.utilizationRate > 0.9) {
      issues.push('High system utilization (>90%)');
    }

    if (utilization.queuePressure > 2) {
      issues.push('High queue pressure');
    }

    if (highRejection.length > 0) {
      issues.push(`High rejection rate bulkheads: ${highRejection.map(b => b.name).join(', ')}`);
    }

    return {
      healthy: issues.length === 0,
      utilization,
      highRejectionCount: highRejection.length,
      issues,
    };
  }

  /**
   * Shutdown all bulkheads
   */
  shutdown(): void {
    for (const [name, bulkhead] of this.bulkheads) {
      // Reject all queued requests
      while (bulkhead.queue.length > 0) {
        const queuedRequest = bulkhead.queue.shift()!;
        if (queuedRequest.timeoutHandle) {
          clearTimeout(queuedRequest.timeoutHandle);
        }
        queuedRequest.reject(new BulkheadRejectError('Bulkhead shutting down', 'capacity'));
      }

      this.logger.log(`Shutdown bulkhead: ${name}`);
    }

    this.bulkheads.clear();
  }
}