import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Observable, of } from "rxjs";
import { tap, catchError } from "rxjs/operators";
import { Reflector } from "@nestjs/core";
import Redis from "ioredis";
import * as CircuitBreaker from "opossum";
import { Counter, Histogram, register } from "prom-client";

import { CACHE_CONFIG_KEY, CacheOptions } from "../decorators/cache.decorator";
import { CircuitBreakerUtil } from "../utils/circuit-breaker.util";
import { RetryUtil } from "../utils/retry.util";
import { CacheKeyUtil } from "../utils/cache-key.util";

interface CacheEntry<T = any> {
  data: T;
  timestamp: number;
  ttl: number;
  version: string;
  hits: number;
  tags: string[];
  compressed?: boolean;
}

interface SingleflightEntry {
  promise: Promise<any>;
  timestamp: number;
  requestCount: number;
}

interface CacheMetrics {
  hits: number;
  misses: number;
  staleHits: number;
  errors: number;
  singleflightHits: number;
  circuitBreakerTrips: number;
  totalResponseTime: number;
  operations: number;
}

// Prometheus metrics
const cacheHitsCounter = new Counter({
  name: "resilience_lab_cache_hits_total",
  help: "Total number of cache hits",
  labelNames: ["level", "key_pattern"],
  registers: [register],
});

const cacheMissesCounter = new Counter({
  name: "resilience_lab_cache_misses_total",
  help: "Total number of cache misses",
  labelNames: ["key_pattern"],
  registers: [register],
});

const cacheOperationDuration = new Histogram({
  name: "resilience_lab_cache_operation_duration_seconds",
  help: "Duration of cache operations",
  labelNames: ["operation", "level"],
  buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 2, 5],
  registers: [register],
});

@Injectable()
export class CacheInterceptor implements NestInterceptor {
  private readonly logger = new Logger(CacheInterceptor.name);
  private redis: Redis | null = null;
  private readonly localCache = new Map<string, CacheEntry>();
  private readonly singleflightMap = new Map<string, SingleflightEntry>();
  private readonly circuitBreakers = new Map<string, CircuitBreaker>();
  private redisCircuitBreaker: CircuitBreaker | null = null;
  private readonly metrics: CacheMetrics = {
    hits: 0,
    misses: 0,
    staleHits: 0,
    errors: 0,
    singleflightHits: 0,
    circuitBreakerTrips: 0,
    totalResponseTime: 0,
    operations: 0,
  };

  private readonly config: any;
  private readonly circuitBreakerUtil: CircuitBreakerUtil;
  private readonly retryUtil: RetryUtil;
  private readonly cacheKeyUtil: CacheKeyUtil;
  private isRedisConnected = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly reflector: Reflector,
  ) {
    this.config = this.configService.get("cache") || {
      local: { maxSize: 1000, ttl: 300, cleanupInterval: 300000 },
      distributed: { defaultTtl: 600, maxTtl: 3600, keyPrefix: "cache:" },
      swr: {
        enabled: true,
        defaultStaleTime: 900,
        maxStaleTime: 1800,
        backgroundRevalidation: true,
      },
      singleflight: { enabled: true, timeout: 30000, cleanupInterval: 60000 },
      circuitBreaker: {
        enabled: true,
        timeout: 5000,
        errorThresholdPercentage: 50,
        resetTimeout: 30000,
        requestVolumeThreshold: 10,
        services: {},
      },
      retry: {
        enabled: true,
        maxAttempts: 3,
        baseDelay: 1000,
        maxDelay: 10000,
        jitter: true,
        jitterType: "full",
        backoffCoefficient: 2,
        operations: {},
      },
      metrics: { enabled: true, logInterval: 30000 },
      performance: {
        compressionEnabled: false,
        compressionThreshold: 1024,
        maxValueSize: 1048576,
      },
    };

    this.circuitBreakerUtil = new CircuitBreakerUtil(
      this.config.circuitBreaker,
    );
    this.retryUtil = new RetryUtil(this.config.retry);
    this.cacheKeyUtil = new CacheKeyUtil();

    this.initializeRedis();
    this.setupCleanupTasks();
    this.setupMetricsLogging();
  }

  private initializeRedis() {
    const redisHost = this.configService.get("REDIS_HOST") || "localhost";
    const redisPort = this.configService.get("REDIS_PORT") || 6379;

    try {
      // Create Redis client with single host
      this.redis = new Redis({
        host: redisHost,
        port: redisPort,
        password: this.configService.get("REDIS_PASSWORD"),
        db: this.configService.get("REDIS_DB") || 0,
        retryStrategy: (times) => {
          const delay = Math.min(times * 50, 2000);
          this.logger.debug(`Redis retry attempt ${times}, delay: ${delay}ms`);
          return delay;
        },
        maxRetriesPerRequest: 3,
        enableOfflineQueue: false,
        connectTimeout: 5000,
        keyPrefix: this.config.distributed.keyPrefix,
        lazyConnect: false,
      });

      // Setup Redis event handlers
      this.redis.on("error", (err) => {
        this.logger.error("Redis error:", err.message);
        this.isRedisConnected = false;
        this.metrics.errors++;
      });

      this.redis.on("ready", () => {
        this.logger.log("✅ Redis connected and ready");
        this.isRedisConnected = true;
      });

      this.redis.on("connect", () => {
        this.logger.log("🔗 Redis connected");
        this.isRedisConnected = true;
      });

      this.redis.on("close", () => {
        this.logger.warn("🔴 Redis connection closed");
        this.isRedisConnected = false;
      });

      this.redis.on("reconnecting", () => {
        this.logger.debug("🔄 Redis reconnecting...");
      });

      // Create circuit breaker for Redis operations
      this.redisCircuitBreaker = this.circuitBreakerUtil.createCircuitBreaker(
        async () => {
          if (!this.redis) throw new Error("Redis not initialized");
          await this.redis.ping();
          return true;
        },
        "redis-cache",
        {
          onOpen: () => {
            this.logger.warn("🔴 Redis circuit breaker OPEN");
            this.metrics.circuitBreakerTrips++;
            this.isRedisConnected = false;
          },
          onHalfOpen: () => {
            this.logger.log("🟡 Redis circuit breaker HALF-OPEN");
          },
          onClose: () => {
            this.logger.log("🟢 Redis circuit breaker CLOSED");
            this.isRedisConnected = true;
          },
        },
      );
    } catch (error) {
      this.logger.error("Failed to initialize Redis:", error);
      this.redis = null;
      this.isRedisConnected = false;
    }
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const cacheOptions = this.reflector.get<CacheOptions>(
      CACHE_CONFIG_KEY,
      context.getHandler(),
    );

    if (!cacheOptions || !cacheOptions.enabled) {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest();
    const cacheKey = this.cacheKeyUtil.generateKey(request, cacheOptions);
    const startTime = process.hrtime.bigint();

    return new Observable((observer) => {
      this.getOrLoad(
        cacheKey,
        () => this.executeWithResilience(next, cacheOptions),
        cacheOptions,
      )
        .then((result) => {
          const duration = Number(process.hrtime.bigint() - startTime) / 1e9;
          this.recordMetrics(true, duration, cacheOptions);
          observer.next(result);
          observer.complete();
        })
        .catch((error) => {
          const duration = Number(process.hrtime.bigint() - startTime) / 1e9;
          this.recordMetrics(false, duration, cacheOptions);
          observer.error(error);
        });
    });
  }

  private async getOrLoad<T>(
    key: string,
    loader: () => Promise<T>,
    options: CacheOptions,
  ): Promise<T> {
    const timer = cacheOperationDuration.startTimer({
      operation: "get_or_load",
      level: "combined",
    });

    try {
      // 1. Check local cache (L1)
      const localEntry = this.localCache.get(key);
      const now = Date.now();

      if (localEntry && this.isValidEntry(localEntry, now, options)) {
        this.metrics.hits++;
        localEntry.hits++;
        cacheHitsCounter.inc({
          level: "local",
          key_pattern: this.getKeyPattern(key),
        });
        this.logger.debug(`🎯 Cache L1 hit: ${key}`);
        timer({ level: "local" });
        return localEntry.data;
      }

      // 2. Check if stale but usable (SWR)
      if (
        localEntry &&
        options.staleWhileRevalidate &&
        this.isStaleButUsable(localEntry, now, options)
      ) {
        this.metrics.staleHits++;
        cacheHitsCounter.inc({
          level: "local_stale",
          key_pattern: this.getKeyPattern(key),
        });
        this.logger.debug(`🔄 Serving stale data for: ${key}`);

        // Background revalidation
        this.revalidateInBackground(key, loader, options).catch((err) => {
          this.logger.warn(`Background revalidation failed for ${key}:`, err);
        });

        timer({ level: "local_stale" });
        return localEntry.data;
      }

      // 3. Singleflight check
      const existingSingleflight = this.singleflightMap.get(key);
      if (
        existingSingleflight &&
        now - existingSingleflight.timestamp < this.config.singleflight.timeout
      ) {
        this.metrics.singleflightHits++;
        existingSingleflight.requestCount++;
        this.logger.debug(
          `⚡ Singleflight hit: ${key} (${existingSingleflight.requestCount} requests)`,
        );
        timer({ level: "singleflight" });
        return existingSingleflight.promise;
      }

      // 4. Check Redis (L2) if connected
      if (this.isRedisConnected && this.redis) {
        try {
          const redisData = await this.getFromRedisWithCircuitBreaker(key);

          if (redisData && this.isValidEntry(redisData, now, options)) {
            this.metrics.hits++;
            cacheHitsCounter.inc({
              level: "distributed",
              key_pattern: this.getKeyPattern(key),
            });
            this.logger.debug(`🌐 Cache L2 (Redis) hit: ${key}`);

            // Update local cache
            this.localCache.set(key, redisData);
            timer({ level: "distributed" });
            return redisData.data;
          }

          // Check if Redis data is stale but usable
          if (
            redisData &&
            options.staleWhileRevalidate &&
            this.isStaleButUsable(redisData, now, options)
          ) {
            this.metrics.staleHits++;
            cacheHitsCounter.inc({
              level: "distributed_stale",
              key_pattern: this.getKeyPattern(key),
            });
            this.logger.debug(`🔄 Serving stale data from Redis: ${key}`);

            // Update local cache with stale data
            this.localCache.set(key, redisData);

            // Background revalidation
            this.revalidateInBackground(key, loader, options).catch((err) => {
              this.logger.warn(
                `Background revalidation failed for ${key}:`,
                err,
              );
            });

            timer({ level: "distributed_stale" });
            return redisData.data;
          }
        } catch (error) {
          this.logger.debug(
            `Redis unavailable for key ${key}, using local cache only`,
          );
        }
      }

      // 5. Cache miss - load data with singleflight
      this.metrics.misses++;
      cacheMissesCounter.inc({ key_pattern: this.getKeyPattern(key) });

      const loadPromise = this.loadAndCache(key, loader, options);

      // Register singleflight
      this.singleflightMap.set(key, {
        promise: loadPromise,
        timestamp: now,
        requestCount: 1,
      });

      try {
        const result = await loadPromise;
        this.singleflightMap.delete(key);
        timer({ level: "miss" });
        return result;
      } catch (error) {
        this.singleflightMap.delete(key);
        throw error;
      }
    } finally {
      timer();
    }
  }

  private async getFromRedisWithCircuitBreaker(
    key: string,
  ): Promise<CacheEntry | null> {
    if (!this.redisCircuitBreaker || !this.redis) {
      return null;
    }

    try {
      return await this.retryUtil.executeWithRetry(
        async () => {
          const data = await this.redis!.get(key);
          if (!data) return null;
          return JSON.parse(data);
        },
        "redis-get",
        {
          maxAttempts: 2,
          baseDelay: 100,
          maxDelay: 500,
        },
      );
    } catch (error) {
      this.logger.debug(`Redis GET failed for ${key}:`, error.message);
      return null;
    }
  }

  private async setInRedisWithCircuitBreaker(
    key: string,
    entry: CacheEntry,
    ttl: number,
  ): Promise<void> {
    if (!this.isRedisConnected || !this.redis) {
      return;
    }

    try {
      await this.retryUtil.executeWithRetry(
        async () => {
          const serialized = JSON.stringify(entry);
          await this.redis!.setex(key, ttl, serialized);
        },
        "redis-set",
        {
          maxAttempts: 2,
          baseDelay: 100,
          maxDelay: 500,
        },
      );
    } catch (error) {
      this.logger.debug(`Redis SET failed for ${key}:`, error.message);
    }
  }

  private async loadAndCache<T>(
    key: string,
    loader: () => Promise<T>,
    options: CacheOptions,
  ): Promise<T> {
    const timer = cacheOperationDuration.startTimer({
      operation: "load_and_cache",
      level: "source",
    });

    try {
      this.logger.debug(`📥 Loading data for key: ${key}`);
      const data = await loader();

      const entry: CacheEntry<T> = {
        data,
        timestamp: Date.now(),
        ttl: options.ttl || this.config.distributed.defaultTtl,
        version: "1.0",
        hits: 1,
        tags: options.tags || [],
        compressed: false,
      };

      // Save to local cache
      this.localCache.set(key, entry);

      // Save to Redis if available
      const totalTtl = entry.ttl + (options.staleWhileRevalidate || 0);
      await this.setInRedisWithCircuitBreaker(key, entry, totalTtl);

      timer();
      return data;
    } catch (error) {
      this.logger.error(`Failed to load data for key ${key}:`, error);
      throw error;
    }
  }

  private async revalidateInBackground<T>(
    key: string,
    loader: () => Promise<T>,
    options: CacheOptions,
  ) {
    try {
      this.logger.debug(`🔄 Background revalidation for: ${key}`);
      const data = await loader();

      const entry: CacheEntry<T> = {
        data,
        timestamp: Date.now(),
        ttl: options.ttl || this.config.distributed.defaultTtl,
        version: "1.0",
        hits: 1,
        tags: options.tags || [],
        compressed: false,
      };

      this.localCache.set(key, entry);

      const totalTtl = entry.ttl + (options.staleWhileRevalidate || 0);
      await this.setInRedisWithCircuitBreaker(key, entry, totalTtl);

      this.logger.debug(`✅ Background revalidation completed for: ${key}`);
    } catch (error) {
      this.logger.warn(`❌ Background revalidation failed for ${key}:`, error);
      this.metrics.errors++;
    }
  }

  private async executeWithResilience<T>(
    next: CallHandler,
    options: CacheOptions,
  ): Promise<T> {
    return this.retryUtil.executeWithRetry(
      () => next.handle().toPromise(),
      "cache-operation",
      {
        maxAttempts: 3,
        baseDelay: 100,
        maxDelay: 1000,
        jitter: true,
        jitterType: "full",
      },
    );
  }

  private isValidEntry(
    entry: CacheEntry,
    now: number,
    options: CacheOptions,
  ): boolean {
    const age = (now - entry.timestamp) / 1000;
    return age < entry.ttl;
  }

  private isStaleButUsable(
    entry: CacheEntry,
    now: number,
    options: CacheOptions,
  ): boolean {
    const age = (now - entry.timestamp) / 1000;
    const maxStaleAge = entry.ttl + (options.staleWhileRevalidate || 0);
    return age >= entry.ttl && age < maxStaleAge;
  }

  private getKeyPattern(key: string): string {
    return key.split(":")[0] || "unknown";
  }

  private recordMetrics(
    success: boolean,
    duration: number,
    options: CacheOptions,
  ) {
    this.metrics.operations++;
    this.metrics.totalResponseTime += duration;

    if (!success) {
      this.metrics.errors++;
    }
  }

  private setupCleanupTasks() {
    // Local cache cleanup every 5 minutes
    setInterval(() => {
      this.cleanupLocalCache();
    }, this.config.local.cleanupInterval);

    // Singleflight cleanup every minute
    setInterval(() => {
      this.cleanupSingleflight();
    }, this.config.singleflight.cleanupInterval);
  }

  private setupMetricsLogging() {
    if (this.config.metrics.enabled) {
      setInterval(() => {
        this.logMetrics();
      }, this.config.metrics.logInterval);
    }
  }

  private cleanupLocalCache(): void {
    const maxSize = this.config.local.maxSize;

    if (this.localCache.size <= maxSize) {
      return;
    }

    const now = Date.now();
    const entries = Array.from(this.localCache.entries())
      .map(([key, entry]) => ({
        key,
        entry,
        score: this.calculateLRUScore(entry, now),
      }))
      .sort((a, b) => a.score - b.score);

    const toRemove = entries.slice(0, this.localCache.size - maxSize);
    toRemove.forEach(({ key }) => this.localCache.delete(key));

    if (toRemove.length > 0) {
      this.logger.debug(
        `🧹 Cleaned up ${toRemove.length} entries from local cache`,
      );
    }
  }

  private calculateLRUScore(entry: CacheEntry, now: number): number {
    const age = now - entry.timestamp;
    const hitRatio = entry.hits / Math.max(1, entry.hits);
    return age / (hitRatio * 1000);
  }

  private cleanupSingleflight(): void {
    const now = Date.now();
    const expiredKeys: string[] = [];

    this.singleflightMap.forEach((entry, key) => {
      if (now - entry.timestamp > this.config.singleflight.timeout) {
        expiredKeys.push(key);
      }
    });

    expiredKeys.forEach((key) => this.singleflightMap.delete(key));

    if (expiredKeys.length > 0) {
      this.logger.debug(
        `🧹 Cleaned up ${expiredKeys.length} expired singleflight entries`,
      );
    }
  }

  private logMetrics(): void {
    const totalRequests = this.metrics.hits + this.metrics.misses;
    const hitRatio =
      totalRequests > 0
        ? ((this.metrics.hits / totalRequests) * 100).toFixed(2)
        : "0";
    const avgResponseTime =
      this.metrics.operations > 0
        ? (
            (this.metrics.totalResponseTime / this.metrics.operations) *
            1000
          ).toFixed(2)
        : "0";

    this.logger.log(
      `📊 Cache Metrics - ` +
        `Hit Ratio: ${hitRatio}%, ` +
        `Hits: ${this.metrics.hits}, ` +
        `Misses: ${this.metrics.misses}, ` +
        `Stale Hits: ${this.metrics.staleHits}, ` +
        `Singleflight Hits: ${this.metrics.singleflightHits}, ` +
        `CB Trips: ${this.metrics.circuitBreakerTrips}, ` +
        `Errors: ${this.metrics.errors}, ` +
        `Avg Response: ${avgResponseTime}ms, ` +
        `Local Cache Size: ${this.localCache.size}, ` +
        `Singleflight Active: ${this.singleflightMap.size}, ` +
        `Redis Connected: ${this.isRedisConnected}`,
    );
  }

  // ===== PUBLIC METHODS FOR MANAGEMENT =====

  async invalidateByTag(tag: string): Promise<void> {
    try {
      // Clear from local cache
      let clearedCount = 0;
      this.localCache.forEach((entry, key) => {
        if (entry.tags && entry.tags.includes(tag)) {
          this.localCache.delete(key);
          clearedCount++;
        }
      });

      this.logger.log(`🗑️ Invalidated ${clearedCount} keys for tag: ${tag}`);
    } catch (error) {
      this.logger.error(`Error invalidating tag ${tag}:`, error);
      this.metrics.errors++;
      throw error;
    }
  }

  async invalidateKey(key: string): Promise<void> {
    try {
      this.localCache.delete(key);

      if (this.isRedisConnected && this.redis) {
        await this.redis.del(key);
      }

      this.logger.debug(`🗑️ Invalidated key: ${key}`);
    } catch (error) {
      this.logger.error(`Error invalidating key ${key}:`, error);
      this.metrics.errors++;
      throw error;
    }
  }

  getMetrics() {
    const totalRequests = this.metrics.hits + this.metrics.misses;
    const hitRatio = totalRequests > 0 ? this.metrics.hits / totalRequests : 0;
    const avgResponseTime =
      this.metrics.operations > 0
        ? this.metrics.totalResponseTime / this.metrics.operations
        : 0;

    return {
      ...this.metrics,
      hitRatio: hitRatio * 100,
      avgResponseTime: avgResponseTime * 1000, // Convert to ms
      localCacheSize: this.localCache.size,
      singleflightActive: this.singleflightMap.size,
      redisConnected: this.isRedisConnected,
    };
  }

  async clearAllCache(): Promise<void> {
    try {
      this.localCache.clear();

      if (this.isRedisConnected && this.redis) {
        await this.redis.flushdb();
      }

      this.logger.log("🧹 All cache cleared");
    } catch (error) {
      this.logger.error("Error clearing all cache:", error);
      throw error;
    }
  }

  async getHealth(): Promise<any> {
    try {
      let redisStatus = { status: "unavailable" };

      if (this.redis) {
        try {
          await this.redis.ping();
          redisStatus = { status: "healthy" };
        } catch (error) {
          redisStatus = {
            status: "unhealthy" as any,
            error: error?.message ?? "Connection failed",
          } as any;
        }
      }

      return {
        redis: redisStatus,
        localCache: {
          size: this.localCache.size,
          maxSize: this.config.local.maxSize,
          utilizationPercent: (
            (this.localCache.size / this.config.local.maxSize) *
            100
          ).toFixed(2),
        },
        metrics: this.getMetrics(),
      };
    } catch (error) {
      return {
        redis: {
          status: "unhealthy",
          error: error?.message ?? "error",
        },
        localCache: {
          size: this.localCache.size,
          maxSize: this.config.local.maxSize,
        },
      };
    }
  }
}
