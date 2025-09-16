// src/interceptors/cache.interceptor.ts - Resilient Version
import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from "@nestjs/common";
import { Observable, of } from "rxjs";
import { tap, catchError } from "rxjs/operators";
import { ConfigService } from "@nestjs/config";
import Redis, { Cluster } from "ioredis";
import { LRUCache } from "lru-cache";

interface CacheEntry {
  data: any;
  timestamp: number;
  ttl: number;
  tags: string[];
}

interface CacheHealth {
  redis: {
    status: "healthy" | "degraded" | "unhealthy";
    primaryConnected: boolean;
    secondaryConnected: boolean;
    lastError?: string;
  };
  localCache: {
    size: number;
    maxSize: number;
    utilizationPercent: number;
  };
  metrics: {
    hits: number;
    misses: number;
    errors: number;
    hitRatio: number;
  };
  mode: "full" | "local_only" | "mock";
}

@Injectable()
export class CacheInterceptor implements NestInterceptor {
  private readonly logger = new Logger(CacheInterceptor.name);

  // Multi-tier cache system
  private redis: Redis | null = null;
  private redisSecondary: Redis | null = null;
  private localCache: LRUCache<string, CacheEntry>;

  // Service state
  private redisConnected = false;
  private redisSecondaryConnected = false;
  private lastRedisError: string | null = null;
  private cacheMode: "full" | "local_only" | "mock" = "local_only";

  // Metrics
  private metrics = {
    hits: 0,
    misses: 0,
    errors: 0,
    operations: 0,
  };

  // Singleflight pattern - prevent cache stampede
  private inflightRequests = new Map<string, Promise<any>>();

  constructor(private readonly configService: ConfigService) {
    this.initializeLocalCache();
    this.initializeRedisConnections();
  }

  private initializeLocalCache() {
    const maxSize = this.configService.get("cache.local.maxSize", 1000);

    this.localCache = new LRUCache<string, CacheEntry>({
      max: maxSize,
      ttl: 1000 * 60 * 15, // 15 minutes default TTL
      allowStale: true,
      updateAgeOnGet: true,
      updateAgeOnHas: false,
    });

    this.logger.log(`✅ Local cache initialized with max size: ${maxSize}`);
  }

  private initializeRedisConnections() {
    // Initialize primary Redis with resilience
    this.initializePrimaryRedis();

    // Initialize secondary Redis if configured
    const secondaryHost = this.configService.get("REDIS_SECONDARY_HOST");
    if (secondaryHost) {
      this.initializeSecondaryRedis();
    }
  }

  private async initializePrimaryRedis() {
    try {
      const redisHost = this.configService.get("REDIS_HOST", "localhost");
      const redisPort = this.configService.get("REDIS_PORT", 6379);
      const redisPassword = this.configService.get("REDIS_PASSWORD");

      this.redis = new Redis({
        host: redisHost,
        port: redisPort,
        password: redisPassword,
        retryStrategy: (times) => {
          if (times > 3) return null; // Stop retrying after 3 attempts
          return Math.min(times * 100, 3000);
        },
        maxRetriesPerRequest: 2,
        lazyConnect: true,
        enableOfflineQueue: false,
        connectTimeout: 3000,
        commandTimeout: 2000,
      });

      // Event handlers
      this.redis.on("connect", () => {
        this.redisConnected = true;
        this.lastRedisError = null;
        this.updateCacheMode();
        this.logger.log("✅ Redis primary connected");
      });

      this.redis.on("error", (error) => {
        this.redisConnected = false;
        this.lastRedisError = error.message;
        this.updateCacheMode();
        this.logger.debug(`Redis primary error: ${error.message}`);
      });

      this.redis.on("close", () => {
        this.redisConnected = false;
        this.updateCacheMode();
        this.logger.debug("Redis primary connection closed");
      });

      // Try to connect
      await this.redis.connect().catch((error) => {
        this.logger.warn(`Redis primary connection failed: ${error.message}`);
        this.redis = null;
      });
    } catch (error) {
      this.logger.warn(`Failed to initialize primary Redis: ${error.message}`);
      this.redis = null;
    }
  }

  private async initializeSecondaryRedis() {
    try {
      const secondaryHost = this.configService.get("REDIS_SECONDARY_HOST");
      const secondaryPort = this.configService.get(
        "REDIS_SECONDARY_PORT",
        6380,
      );
      const redisPassword = this.configService.get("REDIS_PASSWORD");

      this.redisSecondary = new Redis({
        host: secondaryHost,
        port: secondaryPort,
        password: redisPassword,
        retryStrategy: (times) => {
          if (times > 2) return null;
          return Math.min(times * 200, 5000);
        },
        maxRetriesPerRequest: 1,
        lazyConnect: true,
        enableOfflineQueue: false,
        connectTimeout: 3000,
      });

      this.redisSecondary.on("connect", () => {
        this.redisSecondaryConnected = true;
        this.updateCacheMode();
        this.logger.log("✅ Redis secondary connected");
      });

      this.redisSecondary.on("error", (error) => {
        this.redisSecondaryConnected = false;
        this.logger.debug(`Redis secondary error: ${error.message}`);
      });

      await this.redisSecondary.connect().catch(() => {
        this.redisSecondary = null;
      });
    } catch (error) {
      this.logger.warn(
        `Secondary Redis initialization failed: ${error.message}`,
      );
      this.redisSecondary = null;
    }
  }

  private updateCacheMode() {
    if (this.redisConnected || this.redisSecondaryConnected) {
      this.cacheMode = "full";
    } else {
      this.cacheMode = "local_only";
    }
  }

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    const request = context.switchToHttp().getRequest();
    const handler = context.getHandler();

    // Check if caching is enabled for this endpoint
    const cacheOptions = Reflect.getMetadata("cache:config", handler);
    if (!cacheOptions?.enabled) {
      return next.handle();
    }

    const cacheKey = this.generateCacheKey(request, cacheOptions);

    // Try to get from cache
    const cachedData = await this.getFromCache(cacheKey);
    if (cachedData) {
      this.metrics.hits++;
      return of(cachedData);
    }

    this.metrics.misses++;

    // Singleflight pattern - prevent multiple identical requests
    if (this.inflightRequests.has(cacheKey)) {
      return new Observable((subscriber) => {
        this.inflightRequests
          .get(cacheKey)!
          .then((result) => {
            subscriber.next(result);
            subscriber.complete();
          })
          .catch((error) => subscriber.error(error));
      });
    }

    // Execute request and cache result
    const requestPromise = next.handle().toPromise();
    this.inflightRequests.set(cacheKey, requestPromise);

    return next.handle().pipe(
      tap(async (data) => {
        // Remove from inflight
        this.inflightRequests.delete(cacheKey);

        // Cache the result
        await this.setInCache(cacheKey, data, cacheOptions);
      }),
      catchError(async (error) => {
        // Remove from inflight on error
        this.inflightRequests.delete(cacheKey);

        // Check if we have stale data to serve
        const staleData = await this.getStaleFromCache(cacheKey);
        if (staleData) {
          this.logger.warn(`Serving stale data due to error: ${error.message}`);
          return of(staleData);
        }

        // If no stale data and we're in mock mode, return mock response
        if (this.cacheMode === "mock") {
          return of(this.generateMockResponse(request));
        }

        throw error;
      }),
    );
  }

  private generateCacheKey(request: any, options: any): string {
    if (options.keyGenerator) {
      return options.keyGenerator(request);
    }

    const url = request.url;
    const method = request.method;
    const query = JSON.stringify(request.query || {});
    const userId = request.user?.id || "anonymous";

    return `cache:${method}:${url}:${query}:${userId}`;
  }

  private async getFromCache(key: string): Promise<any> {
    try {
      // 1. Try local cache first (fastest)
      const localEntry = this.localCache.get(key);
      if (localEntry && !this.isExpired(localEntry)) {
        return localEntry.data;
      }

      // 2. Try primary Redis
      if (this.redis && this.redisConnected) {
        const redisData = await this.redis.get(key);
        if (redisData) {
          const parsed = JSON.parse(redisData);

          // Update local cache
          this.localCache.set(key, parsed);
          return parsed.data;
        }
      }

      // 3. Try secondary Redis
      if (this.redisSecondary && this.redisSecondaryConnected) {
        const redisData = await this.redisSecondary.get(key);
        if (redisData) {
          const parsed = JSON.parse(redisData);

          // Update local cache and primary Redis if available
          this.localCache.set(key, parsed);
          if (this.redis && this.redisConnected) {
            this.redis.setex(key, parsed.ttl, redisData).catch(() => {});
          }
          return parsed.data;
        }
      }

      // 4. Check if we have expired local data we can use (stale-while-revalidate)
      if (localEntry) {
        const staleTime = localEntry.timestamp + localEntry.ttl * 1000 + 300000; // 5 minutes stale
        if (Date.now() < staleTime) {
          return localEntry.data;
        }
      }

      return null;
    } catch (error) {
      this.metrics.errors++;
      this.logger.debug(`Cache get error for key ${key}: ${error.message}`);

      // Try to return stale data on error
      const localEntry = this.localCache.get(key);
      return localEntry ? localEntry.data : null;
    }
  }

  private async getStaleFromCache(key: string): Promise<any> {
    const localEntry = this.localCache.get(key);
    return localEntry ? localEntry.data : null;
  }

  private async setInCache(
    key: string,
    data: any,
    options: any,
  ): Promise<void> {
    const ttl = options.ttl || 300; // 5 minutes default
    const entry: CacheEntry = {
      data,
      timestamp: Date.now(),
      ttl,
      tags: options.tags || [],
    };

    try {
      // Always store in local cache
      this.localCache.set(key, entry);

      // Try to store in Redis
      const serialized = JSON.stringify(entry);

      if (this.redis && this.redisConnected) {
        await this.redis.setex(key, ttl, serialized);

        // Store tags for invalidation
        if (entry.tags.length > 0) {
          const pipeline = this.redis.pipeline();
          entry.tags.forEach((tag) => {
            pipeline.sadd(`tag:${tag}`, key);
            pipeline.expire(`tag:${tag}`, ttl + 300); // Tags live longer
          });
          pipeline.exec().catch(() => {});
        }
      }

      // Also try secondary Redis
      if (this.redisSecondary && this.redisSecondaryConnected) {
        this.redisSecondary.setex(key, ttl, serialized).catch(() => {});
      }
    } catch (error) {
      this.metrics.errors++;
      this.logger.debug(`Cache set error for key ${key}: ${error.message}`);
    }
  }

  private isExpired(entry: CacheEntry): boolean {
    return Date.now() > entry.timestamp + entry.ttl * 1000;
  }

  private generateMockResponse(request: any): any {
    const path = request.route?.path || request.url;

    // Generate appropriate mock based on endpoint
    if (path.includes("orders")) {
      return {
        success: true,
        data: {
          id: "mock-order-" + Date.now(),
          status: "mock",
          amount: 100.0,
          items: [],
        },
        message: "Mock response - all services unavailable",
        cached: false,
        mock: true,
      };
    }

    if (path.includes("products")) {
      return {
        success: true,
        data: [
          {
            id: "mock-product-1",
            name: "Mock Product",
            price: 50.0,
            category: "mock",
            inStock: true,
          },
        ],
        pagination: { page: 1, limit: 20, total: 1 },
        message: "Mock response - catalog service unavailable",
        cached: false,
        mock: true,
      };
    }

    // Generic mock response
    return {
      success: true,
      data: null,
      message: "Mock response - services unavailable",
      cached: false,
      mock: true,
      timestamp: new Date().toISOString(),
    };
  }

  // Public methods for cache management
  async invalidateByTag(tag: string): Promise<void> {
    try {
      if (this.redis && this.redisConnected) {
        const keys = await this.redis.smembers(`tag:${tag}`);
        if (keys.length > 0) {
          const pipeline = this.redis.pipeline();
          keys.forEach((key) => pipeline.del(key));
          pipeline.del(`tag:${tag}`);
          await pipeline.exec();
        }
      }

      // Also clear from local cache by checking tags
      for (const [key, entry] of this.localCache) {
        if (entry.tags.includes(tag)) {
          this.localCache.delete(key);
        }
      }

      this.logger.log(`Cache invalidated for tag: ${tag}`);
    } catch (error) {
      this.logger.error(
        `Failed to invalidate cache tag ${tag}: ${error.message}`,
      );
    }
  }

  async clearAllCache(): Promise<void> {
    try {
      // Clear local cache
      this.localCache.clear();

      // Clear Redis
      if (this.redis && this.redisConnected) {
        await this.redis.flushdb();
      }

      if (this.redisSecondary && this.redisSecondaryConnected) {
        await this.redisSecondary.flushdb();
      }

      this.logger.log("All cache cleared");
    } catch (error) {
      this.logger.error(`Failed to clear all cache: ${error.message}`);
    }
  }

  getHealth(): CacheHealth {
    const localCacheSize = this.localCache.size;
    const maxSize = this.localCache.max || 1000;

    return {
      redis: {
        status: this.redisConnected
          ? "healthy"
          : this.redisSecondaryConnected
            ? "degraded"
            : "unhealthy",
        primaryConnected: this.redisConnected,
        secondaryConnected: this.redisSecondaryConnected,
        lastError: this.lastRedisError,
      },
      localCache: {
        size: localCacheSize,
        maxSize,
        utilizationPercent: Math.round((localCacheSize / maxSize) * 100),
      },
      metrics: {
        ...this.metrics,
        hitRatio:
          this.metrics.operations > 0
            ? Math.round(
                (this.metrics.hits /
                  (this.metrics.hits + this.metrics.misses)) *
                  100,
              )
            : 0,
      },
      mode: this.cacheMode,
    };
  }

  getMetrics() {
    return {
      ...this.metrics,
      hitRatio:
        this.metrics.operations > 0
          ? Math.round(
              (this.metrics.hits / (this.metrics.hits + this.metrics.misses)) *
                100,
            )
          : 0,
      localCacheSize: this.localCache.size,
      mode: this.cacheMode,
      timestamp: new Date().toISOString(),
    };
  }
}
