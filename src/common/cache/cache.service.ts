import { Injectable, Inject, Logger } from '@nestjs/common';
import { RedisService } from './redis.service';
import { L1CacheService } from './l1-cache.service';
import { SingleFlightService } from './singleflight.service';
import { MemoryCacheService } from './memory-cache.service';
import { CacheModuleOptions } from '../../config/cache.config';

export interface CacheGetOptions {
  domain?: string;
  ttlSeconds?: number;
  useStaleWhileRevalidate?: boolean;
  skipL1?: boolean;
  skipL2?: boolean;
}

export interface CacheSetOptions {
  domain?: string;
  l1TtlMs?: number;
  l2TtlSeconds?: number;
  skipL1?: boolean;
  skipL2?: boolean;
}

export interface CacheStats {
  l1: {
    size: number;
    max: number;
    calculatedSize: number;
  };
  singleFlight: {
    inflightCount: number;
    inflightKeys: string[];
  };
}

@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);

  constructor(
    @Inject('CACHE_OPTIONS') private readonly options: CacheModuleOptions,
    private readonly redisService: RedisService,
    private readonly l1CacheService: L1CacheService,
    private readonly singleFlightService: SingleFlightService,
    private readonly memoryCacheService: MemoryCacheService,
  ) {
    // Setup invalidation listener asynchronously to avoid blocking initialization
    this.setupInvalidationListenerAsync();
  }

  /**
   * Get value from cache with 2-level hierarchy and SingleFlight
   */
  async get<T>(
    key: string,
    loader: () => Promise<T>,
    options: CacheGetOptions = {},
  ): Promise<T> {
    const domain = options.domain || 'default';
    const domainConfig = this.options.domains[domain];

    // Try L1 cache first
    if (!options.skipL1) {
      const l1Value = this.l1CacheService.get<T>(key);
      if (l1Value !== null) {
        // Check if we should use stale-while-revalidate
        if (options.useStaleWhileRevalidate && domainConfig?.staleWhileRevalidate) {
          if (this.l1CacheService.isStale(key)) {
            // Return stale data and refresh in background
            this.refreshInBackground(key, loader, options);
            this.logger.debug(`Cache SWR: Returning stale data for key: ${key}`);
          }
        }
        return l1Value;
      }
    }

    // Try L2 cache (Redis with Memory fallback)
    if (!options.skipL2) {
      // First try Redis
      try {
        this.logger.debug(`Cache L2 Redis ATTEMPT: ${key}`);
        const redisValue = await this.redisService.get(key);
        if (redisValue !== null) {
          const parsedValue = JSON.parse(redisValue) as T;

          // Store in L1 for faster access next time
          if (!options.skipL1) {
            this.l1CacheService.set(key, parsedValue, domain);
          }

          this.logger.debug(`Cache L2 Redis HIT: ${key}`);
          return parsedValue;
        } else {
          this.logger.debug(`Cache L2 Redis MISS: ${key}`);
        }
      } catch (error) {
        this.logger.warn(`Cache L2 Redis error for key ${key}, trying memory cache:`, error.message || error);

        // Fallback to memory cache if Redis fails
        try {
          this.logger.debug(`Cache L2 Memory ATTEMPT: ${key}`);
          const memoryValue = await this.memoryCacheService.get(key);
          if (memoryValue !== null) {
            const parsedValue = JSON.parse(memoryValue) as T;

            // Store in L1 for faster access next time
            if (!options.skipL1) {
              this.l1CacheService.set(key, parsedValue, domain);
            }

            this.logger.debug(`Cache L2 Memory HIT: ${key}`);
            return parsedValue;
          } else {
            this.logger.debug(`Cache L2 Memory MISS: ${key}`);
          }
        } catch (memoryError) {
          this.logger.error(`Cache L2 Memory error for key ${key}:`, memoryError.message || memoryError);
        }
      }
    }

    // Cache miss - use SingleFlight to load data
    this.logger.debug(`Cache MISS: ${key} - loading from origin`);
    return this.singleFlightService.execute(
      key,
      async () => {
        const value = await loader();

        // Store in both levels
        await this.set(key, value, {
          domain,
          l1TtlMs: options.ttlSeconds ? options.ttlSeconds * 1000 : undefined,
          l2TtlSeconds: options.ttlSeconds,
          skipL1: options.skipL1,
          skipL2: options.skipL2,
        });

        return value;
      },
    );
  }

  /**
   * Set value in cache
   */
  async set<T>(
    key: string,
    value: T,
    options: CacheSetOptions = {},
  ): Promise<void> {
    const domain = options.domain || 'default';
    const domainConfig = this.options.domains[domain];

    // Store in L1 cache
    if (!options.skipL1) {
      const l1Ttl = options.l1TtlMs || domainConfig?.l1Ttl || this.options.l1Cache.ttl;
      this.l1CacheService.set(key, value, domain, l1Ttl);
    }

    // Store in L2 cache (Redis with Memory fallback)
    if (!options.skipL2) {
      const l2Ttl = options.l2TtlSeconds || Math.floor((domainConfig?.l2Ttl || 1800000) / 1000);
      const serializedValue = JSON.stringify(value);

      // Try Redis first
      try {
        await this.redisService.set(key, serializedValue, l2Ttl);
        this.logger.debug(`Cache SET Redis: ${key} [L1: ${!options.skipL1}, L2: Redis]`);
      } catch (error) {
        this.logger.warn(`Cache L2 Redis SET error for key ${key}, using memory cache:`, error.message || error);

        // Fallback to memory cache
        try {
          await this.memoryCacheService.set(key, serializedValue, l2Ttl);
          this.logger.debug(`Cache SET Memory: ${key} [L1: ${!options.skipL1}, L2: Memory]`);
        } catch (memoryError) {
          this.logger.error(`Cache L2 Memory SET error for key ${key}:`, memoryError.message || memoryError);
        }
      }
    }
  }

  /**
   * Delete value from cache
   */
  async delete(key: string): Promise<void> {
    // Delete from L1
    this.l1CacheService.delete(key);

    // Delete from L2 (both Redis and Memory)
    try {
      await this.redisService.del(key);
      this.logger.debug(`Cache DEL Redis: ${key}`);
    } catch (error) {
      this.logger.warn(`Cache L2 Redis DEL error for key ${key}:`, error.message || error);
    }

    try {
      await this.memoryCacheService.del(key);
      this.logger.debug(`Cache DEL Memory: ${key}`);
    } catch (error) {
      this.logger.warn(`Cache L2 Memory DEL error for key ${key}:`, error.message || error);
    }
  }

  /**
   * Check if key exists in cache
   */
  async exists(key: string): Promise<boolean> {
    // Check L1 first
    if (this.l1CacheService.has(key)) {
      return true;
    }

    // Check L2
    try {
      const exists = await this.redisService.exists(key);
      return exists === 1;
    } catch (error) {
      this.logger.error(`Cache EXISTS error for key ${key}:`, error);
      return false;
    }
  }

  /**
   * Invalidate cache by key pattern
   */
  async invalidatePattern(pattern: RegExp, domain?: string): Promise<void> {
    // Invalidate L1
    this.l1CacheService.invalidateByPattern(pattern);

    // For L2, we would need to scan keys (expensive in Redis)
    // Instead, we publish an invalidation event
    const invalidationEvent = {
      type: 'pattern',
      pattern: pattern.source,
      domain,
      timestamp: Date.now(),
    };

    try {
      await this.redisService.publish(
        'cache:invalidate',
        JSON.stringify(invalidationEvent),
      );
      this.logger.log(`Cache invalidated pattern: ${pattern} [domain: ${domain}]`);
    } catch (error) {
      this.logger.error(`Cache invalidation error for pattern ${pattern}:`, error);
    }
  }

  /**
   * Invalidate cache by domain
   */
  async invalidateDomain(domain: string): Promise<void> {
    // Invalidate L1
    this.l1CacheService.invalidateByDomain(domain);

    // Publish domain invalidation event
    const invalidationEvent = {
      type: 'domain',
      domain,
      timestamp: Date.now(),
    };

    try {
      await this.redisService.publish(
        'cache:invalidate',
        JSON.stringify(invalidationEvent),
      );
      this.logger.log(`Cache invalidated domain: ${domain}`);
    } catch (error) {
      this.logger.error(`Cache domain invalidation error for domain ${domain}:`, error);
    }
  }

  /**
   * Invalidate specific key
   */
  async invalidateKey(key: string): Promise<void> {
    await this.delete(key);

    // Publish key invalidation event
    const invalidationEvent = {
      type: 'key',
      key,
      timestamp: Date.now(),
    };

    try {
      await this.redisService.publish(
        'cache:invalidate',
        JSON.stringify(invalidationEvent),
      );
      this.logger.log(`Cache invalidated key: ${key}`);
    } catch (error) {
      this.logger.error(`Cache key invalidation error for key ${key}:`, error);
    }
  }

  /**
   * Get cache statistics
   */
  getStats(): CacheStats {
    return {
      l1: this.l1CacheService.getStats(),
      singleFlight: this.singleFlightService.getStats(),
    };
  }

  /**
   * Clear all cache
   */
  async clear(): Promise<void> {
    this.l1CacheService.clear();
    this.singleFlightService.clear();

    // Publish clear event
    try {
      await this.redisService.publish(
        'cache:invalidate',
        JSON.stringify({ type: 'clear', timestamp: Date.now() }),
      );
      this.logger.log('Cache cleared');
    } catch (error) {
      this.logger.error('Cache clear error:', error);
    }
  }

  /**
   * Refresh data in background (for stale-while-revalidate)
   */
  private async refreshInBackground<T>(
    key: string,
    loader: () => Promise<T>,
    options: CacheGetOptions,
  ): Promise<void> {
    try {
      // Use SingleFlight to avoid duplicate background refreshes
      await this.singleFlightService.execute(
        `refresh:${key}`,
        async () => {
          const freshValue = await loader();
          await this.set(key, freshValue, {
            domain: options.domain,
            l1TtlMs: options.ttlSeconds ? options.ttlSeconds * 1000 : undefined,
            l2TtlSeconds: options.ttlSeconds,
          });
          this.logger.debug(`Cache background refresh completed: ${key}`);
          return freshValue;
        },
      );
    } catch (error) {
      this.logger.error(`Cache background refresh error for key ${key}:`, error);
    }
  }

  /**
   * Setup Redis pub/sub for cache invalidation asynchronously
   */
  private async setupInvalidationListenerAsync(): Promise<void> {
    // Add delay to allow Redis cluster to initialize
    setTimeout(async () => {
      await this.attemptSetupInvalidationListener();
    }, 5000); // Wait 5 seconds
  }

  /**
   * Attempt to setup invalidation listener with retries
   */
  private async attemptSetupInvalidationListener(retries: number = 3): Promise<void> {
    try {
      await this.redisService.subscribe('cache:invalidate', (message) => {
        try {
          const event = JSON.parse(message);
          this.handleInvalidationEvent(event);
        } catch (error) {
          this.logger.error('Cache invalidation event parsing error:', error);
        }
      });
      this.logger.log('Cache invalidation listener setup successfully');
    } catch (error) {
      this.logger.warn(`Cache invalidation listener setup failed (${retries} retries left):`, error.message || error);

      if (retries > 0) {
        // Retry after exponential backoff
        const delay = Math.pow(2, 4 - retries) * 1000; // 2s, 4s, 8s
        setTimeout(() => {
          this.attemptSetupInvalidationListener(retries - 1);
        }, delay);
      } else {
        this.logger.error('Cache invalidation listener setup failed permanently. Cache invalidation via pub/sub will not work.');
      }
    }
  }

  /**
   * Handle invalidation events from Redis pub/sub
   */
  private handleInvalidationEvent(event: any): void {
    switch (event.type) {
      case 'key':
        this.l1CacheService.delete(event.key);
        break;
      case 'domain':
        this.l1CacheService.invalidateByDomain(event.domain);
        break;
      case 'pattern':
        this.l1CacheService.invalidateByPattern(new RegExp(event.pattern));
        break;
      case 'clear':
        this.l1CacheService.clear();
        break;
      default:
        this.logger.warn(`Unknown invalidation event type: ${event.type}`);
    }
  }
}