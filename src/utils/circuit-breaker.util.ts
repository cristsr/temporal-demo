import * as CircuitBreaker from "opossum";
import { Logger } from "@nestjs/common";

export interface ServiceCircuitBreakerConfig {
  timeout?: number;
  errorThresholdPercentage?: number;
  resetTimeout?: number;
  requestVolumeThreshold?: number;
}

export interface CircuitBreakerConfig {
  enabled: boolean;
  timeout: number;
  errorThresholdPercentage: number;
  resetTimeout: number;
  monitoringPeriod: number;
  requestVolumeThreshold: number;
  services: Record<
    string,
    {
      timeout: number;
      errorThresholdPercentage: number;
      resetTimeout: number;
      requestVolumeThreshold?: number;
      enabled?: boolean;
    }
  >;
}

export interface CircuitBreakerCallbacks {
  onOpen?: (name: string) => void;
  onHalfOpen?: (name: string) => void;
  onClose?: (name: string) => void;
  onFallback?: (error: Error, name: string) => any;
  onSuccess?: (result: any, latency: number, name: string) => void;
  onFailure?: (error: Error, name: string) => void;
  onTimeout?: (name: string) => void;
}

export interface CircuitBreakerStats {
  failures: number;
  successes: number;
  requests: number;
  rejects: number;
  fires: number;
  timeouts: number;
  cacheHits: number;
  cacheMisses: number;
  percentiles: {
    p50: number;
    p90: number;
    p95: number;
    p99: number;
  };
  latencyMean: number;
}

export class CircuitBreakerUtil {
  private readonly logger = new Logger(CircuitBreakerUtil.name);
  private readonly config: CircuitBreakerConfig;
  private readonly instances = new Map<string, CircuitBreaker>();

  constructor(config: CircuitBreakerConfig) {
    this.config = config;
  }

  createCircuitBreaker<T>(
    action: () => Promise<T>,
    serviceName: string,
    callbacks: CircuitBreakerCallbacks = {},
  ): CircuitBreaker<any[], T> {
    if (!this.config.enabled) {
      // Return a pass-through circuit breaker when disabled
      return this.createPassThroughBreaker(action, serviceName);
    }

    const existingBreaker = this.instances.get(serviceName);
    if (existingBreaker) {
      return existingBreaker;
    }

    const serviceConfig: ServiceCircuitBreakerConfig =
      this.config.services[serviceName] || {};

    // Merge global and service-specific configuration
    const options = {
      timeout: serviceConfig.timeout || this.config.timeout,
      errorThresholdPercentage:
        serviceConfig.errorThresholdPercentage ||
        this.config.errorThresholdPercentage,
      resetTimeout: serviceConfig.resetTimeout || this.config.resetTimeout,
      name: serviceName,
      volumeThreshold:
        serviceConfig.requestVolumeThreshold ||
        this.config.requestVolumeThreshold,

      // Advanced configuration
      rollingCountTimeout: this.config.monitoringPeriod,
      rollingCountBuckets: 10,
      capacity: 50, // Sliding window capacity

      // Error filtering function
      errorFilter: (err: Error) => {
        return this.shouldTripCircuitBreaker(err, serviceName);
      },

      // Cache configuration
      cache: true,
      cacheGetKey: (...args: any[]) => {
        // Simple cache key generation
        return JSON.stringify(args);
      },
    };

    const circuitBreaker = new CircuitBreaker(action, options);

    // Setup event handlers
    this.setupEventHandlers(circuitBreaker, serviceName, callbacks);

    // Store instance for reuse
    this.instances.set(serviceName, circuitBreaker);

    this.logger.log(`🔧 Circuit breaker created for service: ${serviceName}`);
    return circuitBreaker;
  }

  private createPassThroughBreaker<T>(
    action: () => Promise<T>,
    serviceName: string,
  ): CircuitBreaker<any[], T> {
    // Create a circuit breaker that always stays closed
    const options = {
      timeout: 0, // No timeout
      errorThresholdPercentage: 100, // Never trip
      resetTimeout: 1000,
      name: `${serviceName}-passthrough`,
      volumeThreshold: Number.MAX_SAFE_INTEGER,
    };

    return new CircuitBreaker(action, options);
  }

  private setupEventHandlers(
    circuitBreaker: CircuitBreaker,
    serviceName: string,
    callbacks: CircuitBreakerCallbacks,
  ): void {
    // State change events
    circuitBreaker.on("open", () => {
      this.logger.warn(`🔴 Circuit breaker OPEN for service: ${serviceName}`);
      this.logBreakerStats(circuitBreaker, serviceName);
      if (callbacks.onOpen) callbacks.onOpen(serviceName);
    });

    circuitBreaker.on("halfOpen", () => {
      this.logger.log(
        `🟡 Circuit breaker HALF-OPEN for service: ${serviceName}`,
      );
      if (callbacks.onHalfOpen) callbacks.onHalfOpen(serviceName);
    });

    circuitBreaker.on("close", () => {
      this.logger.log(`🟢 Circuit breaker CLOSED for service: ${serviceName}`);
      if (callbacks.onClose) callbacks.onClose(serviceName);
    });

    // Operation events
    circuitBreaker.on("success", (result: any, latency: number) => {
      this.logger.debug(`✅ Success in ${serviceName}: ${latency}ms`);

      // Warn on slow responses (80% of timeout)
      const warningThreshold = circuitBreaker.options.timeout * 0.8;
      if (latency > warningThreshold) {
        this.logger.warn(
          `⚠️ Slow response from ${serviceName}: ${latency}ms (threshold: ${warningThreshold}ms)`,
        );
      }

      if (callbacks.onSuccess)
        callbacks.onSuccess(result, latency, serviceName);
    });

    circuitBreaker.on("failure", (error: Error) => {
      this.logger.warn(`❌ Failure in ${serviceName}:`, {
        error: error.message,
        type: error.constructor.name,
        stack: error.stack?.split("\n")[0], // First line of stack only
      });

      if (callbacks.onFailure) callbacks.onFailure(error, serviceName);
    });

    circuitBreaker.on("timeout", () => {
      this.logger.warn(
        `⏰ Timeout in ${serviceName} after ${circuitBreaker.options.timeout}ms`,
      );
      if (callbacks.onTimeout) callbacks.onTimeout(serviceName);
    });

    circuitBreaker.on("fallback", (error: Error) => {
      this.logger.warn(
        `⚡ Fallback triggered for ${serviceName}:`,
        error.message,
      );
      if (callbacks.onFallback) {
        return callbacks.onFallback(error, serviceName);
      }
    });

    // Cache events
    circuitBreaker.on("cacheHit", () => {
      this.logger.debug(`💾 Cache hit for ${serviceName}`);
    });

    circuitBreaker.on("cacheMiss", () => {
      this.logger.debug(`💸 Cache miss for ${serviceName}`);
    });

    // Health monitoring
    circuitBreaker.on("semaphoreLocked", (error: Error) => {
      this.logger.warn(
        `🔒 Semaphore locked for ${serviceName}:`,
        error.message,
      );
    });

    // Stats collection every minute
    const statsInterval = setInterval(() => {
      if (circuitBreaker.stats.fires > 0) {
        this.logBreakerStats(circuitBreaker, serviceName);
      }
    }, 60000);

    // Cleanup interval when circuit breaker is destroyed
    circuitBreaker.on("shutdown", () => {
      clearInterval(statsInterval);
      this.instances.delete(serviceName);
      this.logger.log(
        `🔧 Circuit breaker destroyed for service: ${serviceName}`,
      );
    });
  }

  private shouldTripCircuitBreaker(error: Error, serviceName: string): boolean {
    // Don't trip circuit breaker for certain types of errors
    const nonTrippingErrors = [
      "ValidationError",
      "UnauthorizedError",
      "ForbiddenError",
      "NotFoundError",
      "BadRequestError",
      "ConflictError",
    ];

    if (nonTrippingErrors.includes(error.name)) {
      this.logger.debug(
        `🔵 Non-tripping error in ${serviceName}: ${error.name}`,
      );
      return false;
    }

    // Don't trip for business logic errors
    const businessErrorPatterns = [
      "invalid credentials",
      "user not found",
      "insufficient permissions",
      "validation failed",
      "duplicate entry",
      "quota exceeded",
    ];

    const errorMessage = error.message.toLowerCase();
    if (
      businessErrorPatterns.some((pattern) => errorMessage.includes(pattern))
    ) {
      this.logger.debug(
        `🔵 Business logic error in ${serviceName}: ${error.message}`,
      );
      return false;
    }

    // Trip for infrastructure and service errors
    const trippingPatterns = [
      "connection",
      "timeout",
      "unavailable",
      "network",
      "internal server error",
      "bad gateway",
      "service unavailable",
      "gateway timeout",
    ];

    if (trippingPatterns.some((pattern) => errorMessage.includes(pattern))) {
      this.logger.debug(
        `🔴 Infrastructure error in ${serviceName}: ${error.message}`,
      );
      return true;
    }

    // Default: trip for unknown errors
    this.logger.debug(
      `🟡 Unknown error in ${serviceName}, will trip: ${error.message}`,
    );
    return true;
  }

  private logBreakerStats(
    circuitBreaker: CircuitBreaker,
    serviceName: string,
  ): void {
    const stats = circuitBreaker.stats;
    const errorRate =
      stats.requests > 0
        ? ((stats.failures / stats.requests) * 100).toFixed(2)
        : "0";
    const successRate =
      stats.requests > 0
        ? ((stats.successes / stats.requests) * 100).toFixed(2)
        : "0";

    this.logger.log(
      `📊 Circuit Breaker Stats [${serviceName}] - ` +
        `State: ${
          circuitBreaker.opened
            ? "OPEN"
            : circuitBreaker.halfOpen
              ? "HALF-OPEN"
              : "CLOSED"
        }, ` +
        `Requests: ${stats.requests}, ` +
        `Success Rate: ${successRate}%, ` +
        `Error Rate: ${errorRate}%, ` +
        `Avg Latency: ${stats?.latencyMean?.toFixed(0)}ms, ` +
        `P95: ${stats?.percentiles?.p95?.toFixed(0)}ms, ` +
        `Timeouts: ${stats.timeouts}, ` +
        `Cache Hit Rate: ${
          stats.cacheHits + stats.cacheMisses > 0
            ? (
                (stats.cacheHits / (stats.cacheHits + stats.cacheMisses)) *
                100
              ).toFixed(1)
            : "0"
        }%`,
    );
  }

  // Public utility methods
  getCircuitBreakerStats(serviceName: string): CircuitBreakerStats | null {
    const circuitBreaker = this.instances.get(serviceName);
    if (!circuitBreaker) return null;

    return {
      failures: circuitBreaker.stats.failures,
      successes: circuitBreaker.stats.successes,
      requests: circuitBreaker.stats.requests,
      rejects: circuitBreaker.stats.rejects,
      fires: circuitBreaker.stats.fires,
      timeouts: circuitBreaker.stats.timeouts,
      cacheHits: circuitBreaker.stats.cacheHits,
      cacheMisses: circuitBreaker.stats.cacheMisses,
      percentiles: {
        p50: circuitBreaker.stats.percentiles["0.5"] || 0,
        p90: circuitBreaker.stats.percentiles["0.9"] || 0,
        p95: circuitBreaker.stats.percentiles["0.95"] || 0,
        p99: circuitBreaker.stats.percentiles["0.99"] || 0,
      },
      latencyMean: circuitBreaker.stats.latencyMean,
    };
  }

  getAllCircuitBreakersStats(): Record<string, any> {
    const stats: Record<string, any> = {};

    this.instances.forEach((circuitBreaker, serviceName) => {
      stats[serviceName] = {
        state: circuitBreaker.opened
          ? "OPEN"
          : circuitBreaker.halfOpen
            ? "HALF_OPEN"
            : "CLOSED",
        enabled: circuitBreaker.options.enabled !== false,
        stats: this.getCircuitBreakerStats(serviceName),
        config: {
          timeout: circuitBreaker.options.timeout,
          errorThresholdPercentage:
            circuitBreaker.options.errorThresholdPercentage,
          resetTimeout: circuitBreaker.options.resetTimeout,
          volumeThreshold: circuitBreaker.options.volumeThreshold,
        },
      };
    });

    return stats;
  }

  resetCircuitBreaker(serviceName: string): boolean {
    const circuitBreaker = this.instances.get(serviceName);
    if (!circuitBreaker) return false;

    circuitBreaker.close();
    this.logger.log(
      `🔄 Circuit breaker manually reset for service: ${serviceName}`,
    );
    return true;
  }

  destroyCircuitBreaker(serviceName: string): boolean {
    const circuitBreaker = this.instances.get(serviceName);
    if (!circuitBreaker) return false;

    circuitBreaker.shutdown();
    this.instances.delete(serviceName);
    this.logger.log(`🗑️ Circuit breaker destroyed for service: ${serviceName}`);
    return true;
  }

  createServiceSpecificBreaker<T>(
    action: () => Promise<T>,
    serviceName: keyof CircuitBreakerConfig["services"],
    callbacks: CircuitBreakerCallbacks = {},
  ): CircuitBreaker<any[], T> {
    return this.createCircuitBreaker(action, serviceName as string, callbacks);
  }

  // Health check for all circuit breakers
  getHealthStatus(): {
    healthy: string[];
    degraded: string[];
    unhealthy: string[];
    summary: {
      total: number;
      healthy: number;
      degraded: number;
      unhealthy: number;
    };
  } {
    const healthy: string[] = [];
    const degraded: string[] = [];
    const unhealthy: string[] = [];

    this.instances.forEach((circuitBreaker, serviceName) => {
      if (circuitBreaker.opened) {
        unhealthy.push(serviceName);
      } else if (circuitBreaker.halfOpen) {
        degraded.push(serviceName);
      } else {
        healthy.push(serviceName);
      }
    });

    return {
      healthy,
      degraded,
      unhealthy,
      summary: {
        total: this.instances.size,
        healthy: healthy.length,
        degraded: degraded.length,
        unhealthy: unhealthy.length,
      },
    };
  }
}
