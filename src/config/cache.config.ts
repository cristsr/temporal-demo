import { registerAs } from "@nestjs/config";

export const cacheConfig = registerAs("cache", () => ({
  // Cache local (L1)
  local: {
    maxSize: parseInt(process.env.CACHE_LOCAL_MAX_SIZE) || 1000,
    ttl: parseInt(process.env.CACHE_LOCAL_TTL) || 300, // 5 minutes
    cleanupInterval:
      parseInt(process.env.CACHE_LOCAL_CLEANUP_INTERVAL) || 300000, // 5 minutes
  },

  // Cache distribuido Redis (L2)
  distributed: {
    defaultTtl: parseInt(process.env.CACHE_DISTRIBUTED_TTL) || 600, // 10 minutes
    maxTtl: parseInt(process.env.CACHE_DISTRIBUTED_MAX_TTL) || 3600, // 1 hour
    keyPrefix: process.env.CACHE_KEY_PREFIX || "cache:",
  },

  // Stale-While-Revalidate configuration
  swr: {
    enabled: process.env.CACHE_SWR_ENABLED !== "false",
    defaultStaleTime: parseInt(process.env.CACHE_SWR_STALE_TIME) || 900, // 15 minutes
    maxStaleTime: parseInt(process.env.CACHE_SWR_MAX_STALE_TIME) || 1800, // 30 minutes
    backgroundRevalidation:
      process.env.CACHE_SWR_BACKGROUND_REVALIDATION !== "false",
  },

  // Singleflight configuration
  singleflight: {
    enabled: process.env.CACHE_SINGLEFLIGHT_ENABLED !== "false",
    timeout: parseInt(process.env.CACHE_SINGLEFLIGHT_TIMEOUT) || 30000, // 30 seconds
    cleanupInterval:
      parseInt(process.env.CACHE_SINGLEFLIGHT_CLEANUP_INTERVAL) || 60000, // 1 minute
  },

  // Circuit Breaker configuration per dependency
  circuitBreaker: {
    enabled: process.env.CIRCUIT_BREAKER_ENABLED !== "false",
    timeout: parseInt(process.env.CIRCUIT_BREAKER_TIMEOUT) || 10000, // 10 seconds
    errorThresholdPercentage:
      parseInt(process.env.CIRCUIT_BREAKER_ERROR_THRESHOLD) || 50,
    resetTimeout: parseInt(process.env.CIRCUIT_BREAKER_RESET_TIMEOUT) || 30000, // 30 seconds
    monitoringPeriod:
      parseInt(process.env.CIRCUIT_BREAKER_MONITORING_PERIOD) || 60000, // 1 minute
    requestVolumeThreshold:
      parseInt(process.env.CIRCUIT_BREAKER_REQUEST_VOLUME_THRESHOLD) || 20,

    // Per-service configuration
    services: {
      postgres: {
        timeout: parseInt(process.env.CB_POSTGRES_TIMEOUT) || 5000,
        errorThresholdPercentage:
          parseInt(process.env.CB_POSTGRES_ERROR_THRESHOLD) || 30,
        resetTimeout: parseInt(process.env.CB_POSTGRES_RESET_TIMEOUT) || 20000,
      },
      mongo: {
        timeout: parseInt(process.env.CB_MONGO_TIMEOUT) || 8000,
        errorThresholdPercentage:
          parseInt(process.env.CB_MONGO_ERROR_THRESHOLD) || 40,
        resetTimeout: parseInt(process.env.CB_MONGO_RESET_TIMEOUT) || 25000,
      },
      redis: {
        timeout: parseInt(process.env.CB_REDIS_TIMEOUT) || 3000,
        errorThresholdPercentage:
          parseInt(process.env.CB_REDIS_ERROR_THRESHOLD) || 60,
        resetTimeout: parseInt(process.env.CB_REDIS_RESET_TIMEOUT) || 15000,
      },
      temporal: {
        timeout: parseInt(process.env.CB_TEMPORAL_TIMEOUT) || 15000,
        errorThresholdPercentage:
          parseInt(process.env.CB_TEMPORAL_ERROR_THRESHOLD) || 25,
        resetTimeout: parseInt(process.env.CB_TEMPORAL_RESET_TIMEOUT) || 45000,
      },
    },
  },

  // Retry configuration with exponential backoff + jitter
  retry: {
    enabled: process.env.RETRY_ENABLED !== "false",
    maxAttempts: parseInt(process.env.RETRY_MAX_ATTEMPTS) || 3,
    baseDelay: parseInt(process.env.RETRY_BASE_DELAY) || 1000, // 1 second
    maxDelay: parseInt(process.env.RETRY_MAX_DELAY) || 10000, // 10 seconds
    backoffCoefficient:
      parseFloat(process.env.RETRY_BACKOFF_COEFFICIENT) || 2.0,
    jitter: process.env.RETRY_JITTER !== "false",
    jitterType: process.env.RETRY_JITTER_TYPE || "full", // 'full', 'equal', 'decorrelated'

    // Per-operation type configuration
    operations: {
      database: {
        maxAttempts: parseInt(process.env.RETRY_DB_MAX_ATTEMPTS) || 3,
        baseDelay: parseInt(process.env.RETRY_DB_BASE_DELAY) || 500,
        maxDelay: parseInt(process.env.RETRY_DB_MAX_DELAY) || 5000,
      },
      cache: {
        maxAttempts: parseInt(process.env.RETRY_CACHE_MAX_ATTEMPTS) || 2,
        baseDelay: parseInt(process.env.RETRY_CACHE_BASE_DELAY) || 200,
        maxDelay: parseInt(process.env.RETRY_CACHE_MAX_DELAY) || 2000,
      },
      temporal: {
        maxAttempts: parseInt(process.env.RETRY_TEMPORAL_MAX_ATTEMPTS) || 5,
        baseDelay: parseInt(process.env.RETRY_TEMPORAL_BASE_DELAY) || 2000,
        maxDelay: parseInt(process.env.RETRY_TEMPORAL_MAX_DELAY) || 30000,
      },
    },
  },

  // Metrics and monitoring
  metrics: {
    enabled: process.env.CACHE_METRICS_ENABLED !== "false",
    logInterval: parseInt(process.env.CACHE_METRICS_LOG_INTERVAL) || 30000, // 30 seconds
    detailedMetrics: process.env.CACHE_METRICS_DETAILED === "true",
    exportPrometheus: process.env.CACHE_METRICS_PROMETHEUS !== "false",
  },

  // Tag-based invalidation
  tags: {
    enabled: process.env.CACHE_TAGS_ENABLED !== "false",
    separator: process.env.CACHE_TAGS_SEPARATOR || ":",
    maxTagsPerKey: parseInt(process.env.CACHE_TAGS_MAX_PER_KEY) || 10,
    tagTtl: parseInt(process.env.CACHE_TAGS_TTL) || 86400, // 24 hours
  },

  // Performance and limits
  performance: {
    compressionEnabled: process.env.CACHE_COMPRESSION_ENABLED === "true",
    compressionThreshold:
      parseInt(process.env.CACHE_COMPRESSION_THRESHOLD) || 1024, // 1KB
    maxValueSize: parseInt(process.env.CACHE_MAX_VALUE_SIZE) || 1048576, // 1MB
    batchSize: parseInt(process.env.CACHE_BATCH_SIZE) || 100,
    concurrentOperations:
      parseInt(process.env.CACHE_CONCURRENT_OPERATIONS) || 10,
  },

  // Development and debugging
  debug: {
    enabled:
      process.env.NODE_ENV === "development" ||
      process.env.CACHE_DEBUG === "true",
    logCacheHits: process.env.CACHE_DEBUG_LOG_HITS === "true",
    logCacheMisses: process.env.CACHE_DEBUG_LOG_MISSES === "true",
    logCircuitBreakerEvents: process.env.CACHE_DEBUG_LOG_CB_EVENTS === "true",
    logRetryAttempts: process.env.CACHE_DEBUG_LOG_RETRIES === "true",
  },
}));
