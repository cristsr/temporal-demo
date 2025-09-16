import { SetMetadata } from "@nestjs/common";

export const CACHE_CONFIG_KEY = "cache:config";

export interface CacheOptions {
  enabled?: boolean;
  ttl?: number; // Time to live in seconds
  staleWhileRevalidate?: number; // Additional time to serve stale data
  tags?: string[]; // Tags for invalidation
  keyGenerator?: (req: any) => string; // Custom key generator
  condition?: (req: any) => boolean; // Conditional caching
  vary?: string[]; // Headers to vary cache by
  compression?: boolean; // Enable compression for this cache entry
  priority?: "low" | "normal" | "high"; // Cache priority
}

/**
 * Cache decorator for controller methods
 * Enables advanced caching with SWR, singleflight, and tag-based invalidation
 */
export const Cache = (options: CacheOptions = {}) => {
  const defaultOptions: CacheOptions = {
    enabled: true,
    ttl: 300, // 5 minutes default
    staleWhileRevalidate: 600, // 10 minutes additional stale time
    tags: [],
    compression: false,
    priority: "normal",
    ...options,
  };

  return SetMetadata(CACHE_CONFIG_KEY, defaultOptions);
};

/**
 * Predefined cache configurations for common scenarios
 */
export const CacheProfiles = {
  /**
   * Fast cache for frequently accessed data
   * Short TTL with aggressive SWR
   */
  Fast: (tags: string[] = []): CacheOptions => ({
    enabled: true,
    ttl: 60, // 1 minute
    staleWhileRevalidate: 300, // 5 minutes stale
    tags,
    priority: "high",
  }),

  /**
   * Standard cache for regular API responses
   * Balanced TTL with moderate SWR
   */
  Standard: (tags: string[] = []): CacheOptions => ({
    enabled: true,
    ttl: 300, // 5 minutes
    staleWhileRevalidate: 600, // 10 minutes stale
    tags,
    priority: "normal",
  }),

  /**
   * Long cache for stable data
   * Long TTL with extended SWR
   */
  Long: (tags: string[] = []): CacheOptions => ({
    enabled: true,
    ttl: 1800, // 30 minutes
    staleWhileRevalidate: 3600, // 1 hour stale
    tags,
    priority: "normal",
    compression: true,
  }),

  /**
   * Critical cache for essential data
   * Very long TTL with maximum SWR
   */
  Critical: (tags: string[] = []): CacheOptions => ({
    enabled: true,
    ttl: 3600, // 1 hour
    staleWhileRevalidate: 7200, // 2 hours stale
    tags,
    priority: "high",
    compression: true,
  }),

  /**
   * Product catalog cache
   * Optimized for product data with category tags
   */
  ProductCatalog: (additionalTags: string[] = []): CacheOptions => ({
    enabled: true,
    ttl: 600, // 10 minutes
    staleWhileRevalidate: 1800, // 30 minutes stale
    tags: ["product", "catalog", ...additionalTags],
    priority: "high",
    compression: true,
  }),

  /**
   * Order data cache
   * Shorter cache for transactional data
   */
  OrderData: (additionalTags: string[] = []): CacheOptions => ({
    enabled: true,
    ttl: 180, // 3 minutes
    staleWhileRevalidate: 300, // 5 minutes stale
    tags: ["order", ...additionalTags],
    priority: "normal",
  }),

  /**
   * User session cache
   * Short-lived cache for user-specific data
   */
  UserSession: (
    userId: string,
    additionalTags: string[] = [],
  ): CacheOptions => ({
    enabled: true,
    ttl: 300, // 5 minutes
    staleWhileRevalidate: 600, // 10 minutes stale
    tags: ["user", `user:${userId}`, ...additionalTags],
    priority: "normal",
    keyGenerator: (req) =>
      `user:${userId}:${req.url}:${JSON.stringify(req.query)}`,
  }),

  /**
   * Search results cache
   * Medium cache with search-specific tags
   */
  SearchResults: (additionalTags: string[] = []): CacheOptions => ({
    enabled: true,
    ttl: 420, // 7 minutes
    staleWhileRevalidate: 900, // 15 minutes stale
    tags: ["search", ...additionalTags],
    priority: "normal",
    compression: true,
    condition: (req) => {
      // Only cache search results with query parameters
      return req.query && Object.keys(req.query).length > 0;
    },
  }),

  /**
   * API aggregation cache
   * For expensive aggregated data
   */
  Aggregation: (additionalTags: string[] = []): CacheOptions => ({
    enabled: true,
    ttl: 900, // 15 minutes
    staleWhileRevalidate: 1800, // 30 minutes stale
    tags: ["aggregation", ...additionalTags],
    priority: "high",
    compression: true,
  }),

  /**
   * Static content cache
   * For rarely changing content
   */
  StaticContent: (additionalTags: string[] = []): CacheOptions => ({
    enabled: true,
    ttl: 3600, // 1 hour
    staleWhileRevalidate: 86400, // 24 hours stale
    tags: ["static", ...additionalTags],
    priority: "low",
    compression: true,
  }),

  /**
   * No cache - disable caching
   */
  None: (): CacheOptions => ({
    enabled: false,
  }),
};

/**
 * Conditional cache decorator
 * Only caches if condition is met
 */
export const CacheIf = (
  condition: (req: any) => boolean,
  options: CacheOptions = {},
) => {
  return Cache({
    ...options,
    condition,
  });
};

/**
 * Cache with custom key generator
 */
export const CacheWithKey = (
  keyGenerator: (req: any) => string,
  options: CacheOptions = {},
) => {
  return Cache({
    ...options,
    keyGenerator,
  });
};

/**
 * Cache that varies by specific headers
 */
export const CacheVaryBy = (headers: string[], options: CacheOptions = {}) => {
  return Cache({
    ...options,
    vary: headers,
  });
};

/**
 * Tagged cache decorator
 * Convenience decorator for adding tags
 */
export const TaggedCache = (
  tags: string[],
  options: Omit<CacheOptions, "tags"> = {},
) => {
  return Cache({
    ...options,
    tags,
  });
};

/**
 * Environment-aware cache decorator
 * Different cache behavior based on environment
 */
export const EnvCache = (
  prodOptions: CacheOptions,
  devOptions: CacheOptions = { enabled: false },
) => {
  const isProduction = process.env.NODE_ENV === "production";
  return Cache(isProduction ? prodOptions : devOptions);
};

/**
 * Metrics decorator for cache operations
 */
export const CACHE_METRICS_KEY = "cache:metrics";

export interface CacheMetricsOptions {
  track?: boolean;
  label?: string;
  customMetrics?: string[];
}

export const CacheMetrics = (options: CacheMetricsOptions = {}) => {
  const defaultOptions: CacheMetricsOptions = {
    track: true,
    label: "default",
    customMetrics: [],
    ...options,
  };

  return SetMetadata(CACHE_METRICS_KEY, defaultOptions);
};

/**
 * Combined cache and metrics decorator
 */
export const CacheWithMetrics = (
  cacheOptions: CacheOptions = {},
  metricsOptions: CacheMetricsOptions = {},
) => {
  return (target: any, propertyKey: string, descriptor: PropertyDescriptor) => {
    Cache(cacheOptions)(target, propertyKey, descriptor);
    CacheMetrics(metricsOptions)(target, propertyKey, descriptor);
  };
};
