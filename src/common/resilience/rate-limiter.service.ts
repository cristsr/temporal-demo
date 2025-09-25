import { Injectable, Logger } from '@nestjs/common';
import { RateLimiterRedis, RateLimiterRes } from 'rate-limiter-flexible';
import { RedisService } from '../cache/redis.service';

export interface RateLimitOptions {
  points: number;
  duration: number;
  blockDuration?: number;
  keyPrefix?: string;
  name?: string;
}

export interface RateLimitResult {
  allowed: boolean;
  remainingPoints?: number;
  msBeforeNext?: number;
  totalHits?: number;
}

export interface RateLimitStats {
  name: string;
  totalRequests: number;
  blockedRequests: number;
  blockRate: number;
  averageConsumption: number;
}

@Injectable()
export class RateLimiterService {
  private readonly logger = new Logger(RateLimiterService.name);
  private readonly limiters = new Map<string, RateLimiterRedis>();
  private readonly stats = new Map<string, RateLimitStats>();

  constructor(private readonly redisService: RedisService) {}

  /**
   * Create or get a rate limiter
   */
  private getLimiter(name: string, options: RateLimitOptions): RateLimiterRedis {
    if (this.limiters.has(name)) {
      return this.limiters.get(name)!;
    }

    const limiter = new RateLimiterRedis({
      storeClient: this.redisService.getClient(),
      keyPrefix: options.keyPrefix || `rl_${name}`,
      points: options.points,
      duration: options.duration,
      blockDuration: options.blockDuration || options.duration,
    });

    this.limiters.set(name, limiter);

    // Initialize stats
    this.stats.set(name, {
      name,
      totalRequests: 0,
      blockedRequests: 0,
      blockRate: 0,
      averageConsumption: 0,
    });

    this.logger.log(`Rate limiter created: ${name} (${options.points} points per ${options.duration}s)`);
    return limiter;
  }

  /**
   * Check if request is allowed under rate limit
   */
  async checkLimit(
    key: string,
    limiterName: string,
    options: RateLimitOptions,
    points: number = 1,
  ): Promise<RateLimitResult> {
    const limiter = this.getLimiter(limiterName, options);
    const stats = this.stats.get(limiterName)!;

    stats.totalRequests++;

    try {
      const res = await limiter.consume(key, points);

      // Update stats
      stats.averageConsumption = (
        (stats.averageConsumption * (stats.totalRequests - 1) + points) / stats.totalRequests
      );

      this.logger.debug(`Rate limit check PASSED for ${limiterName}:${key} (${res.remainingPoints} remaining)`);

      return {
        allowed: true,
        remainingPoints: res.remainingPoints,
        msBeforeNext: res.msBeforeNext,
        totalHits: stats.totalRequests,
      };
    } catch (rejRes: any) {
      if (rejRes instanceof RateLimiterRes) {
        stats.blockedRequests++;
        stats.blockRate = stats.blockedRequests / stats.totalRequests;

        this.logger.warn(`Rate limit EXCEEDED for ${limiterName}:${key} (retry after ${rejRes.msBeforeNext}ms)`);

        return {
          allowed: false,
          remainingPoints: 0,
          msBeforeNext: rejRes.msBeforeNext,
          totalHits: stats.totalRequests,
        };
      }

      // Unexpected error
      this.logger.error(`Rate limiter error for ${limiterName}:${key}:`, rejRes);
      throw rejRes;
    }
  }

  /**
   * Consume points without throwing on rate limit exceed
   */
  async consume(
    key: string,
    limiterName: string,
    options: RateLimitOptions,
    points: number = 1,
  ): Promise<RateLimitResult> {
    return this.checkLimit(key, limiterName, options, points);
  }

  /**
   * Get remaining points for a key
   */
  async getRemainingPoints(
    key: string,
    limiterName: string,
    options: RateLimitOptions,
  ): Promise<number> {
    const limiter = this.getLimiter(limiterName, options);

    try {
      const res = await limiter.get(key);
      return res ? res.remainingPoints : options.points;
    } catch (error) {
      this.logger.error(`Error getting remaining points for ${limiterName}:${key}:`, error);
      return 0;
    }
  }

  /**
   * Reset rate limit for a key
   */
  async reset(key: string, limiterName: string, options: RateLimitOptions): Promise<void> {
    const limiter = this.getLimiter(limiterName, options);

    try {
      await limiter.delete(key);
      this.logger.log(`Rate limit reset for ${limiterName}:${key}`);
    } catch (error) {
      this.logger.error(`Error resetting rate limit for ${limiterName}:${key}:`, error);
    }
  }

  /**
   * Create rate limiter for API endpoints
   */
  createApiLimiter(options: {
    requestsPerMinute: number;
    burstCapacity?: number;
    blockDurationMinutes?: number;
    name?: string;
  }) {
    const {
      requestsPerMinute,
      burstCapacity = requestsPerMinute,
      blockDurationMinutes = 1,
      name = 'api',
    } = options;

    return {
      checkRequest: (clientId: string, endpoint?: string) => {
        const key = endpoint ? `${clientId}:${endpoint}` : clientId;
        return this.checkLimit(key, name, {
          points: burstCapacity,
          duration: 60, // 1 minute
          blockDuration: blockDurationMinutes * 60,
          name,
        });
      },
    };
  }

  /**
   * Create rate limiter for user actions
   */
  createUserActionLimiter(options: {
    actionsPerHour: number;
    burstCapacity?: number;
    blockDurationHours?: number;
    name?: string;
  }) {
    const {
      actionsPerHour,
      burstCapacity = Math.min(actionsPerHour, 10),
      blockDurationHours = 1,
      name = 'user_action',
    } = options;

    return {
      checkAction: (userId: string, action?: string) => {
        const key = action ? `${userId}:${action}` : userId;
        return this.checkLimit(key, name, {
          points: burstCapacity,
          duration: 3600, // 1 hour
          blockDuration: blockDurationHours * 3600,
          name,
        });
      },
    };
  }

  /**
   * Create progressive rate limiter (penalties increase with violations)
   */
  createProgressiveLimiter(options: {
    basePoints: number;
    baseDuration: number;
    penaltyMultiplier?: number;
    maxPenaltyDuration?: number;
    name?: string;
  }) {
    const {
      basePoints,
      baseDuration,
      penaltyMultiplier = 2,
      maxPenaltyDuration = baseDuration * 8,
      name = 'progressive',
    } = options;

    return {
      checkWithPenalty: async (key: string, violationHistory?: number) => {
        const violations = violationHistory || 0;
        const penaltyDuration = Math.min(
          baseDuration * Math.pow(penaltyMultiplier, violations),
          maxPenaltyDuration,
        );

        return this.checkLimit(key, `${name}_penalty_${violations}`, {
          points: basePoints,
          duration: baseDuration,
          blockDuration: penaltyDuration,
          name: `${name}_penalty`,
        });
      },
    };
  }

  /**
   * Create sliding window rate limiter
   */
  createSlidingWindowLimiter(options: {
    maxRequests: number;
    windowSizeMs: number;
    name?: string;
  }) {
    const { maxRequests, windowSizeMs, name = 'sliding_window' } = options;

    return {
      checkWindow: (key: string) => {
        return this.checkLimit(key, name, {
          points: maxRequests,
          duration: Math.ceil(windowSizeMs / 1000),
          name,
        });
      },
    };
  }

  /**
   * Create rate limiter with different tiers
   */
  createTieredLimiter(tiers: {
    [tierName: string]: {
      requestsPerMinute: number;
      burstCapacity?: number;
      blockDurationMinutes?: number;
    };
  }) {
    const tierLimiters = Object.entries(tiers).reduce((acc, [tierName, config]) => {
      acc[tierName] = {
        checkRequest: (clientId: string) => {
          return this.checkLimit(clientId, `tier_${tierName}`, {
            points: config.burstCapacity || config.requestsPerMinute,
            duration: 60,
            blockDuration: (config.blockDurationMinutes || 1) * 60,
            name: `tier_${tierName}`,
          });
        },
      };
      return acc;
    }, {} as any);

    return {
      checkTier: (clientId: string, tier: string) => {
        if (!tierLimiters[tier]) {
          throw new Error(`Unknown tier: ${tier}`);
        }
        return tierLimiters[tier].checkRequest(clientId);
      },
      tiers: Object.keys(tiers),
    };
  }

  /**
   * Get statistics for all rate limiters
   */
  getAllStats(): RateLimitStats[] {
    return Array.from(this.stats.values());
  }

  /**
   * Get statistics for a specific rate limiter
   */
  getStats(name: string): RateLimitStats | null {
    return this.stats.get(name) || null;
  }

  /**
   * Clear statistics for a specific rate limiter
   */
  clearStats(name: string): boolean {
    const stats = this.stats.get(name);
    if (stats) {
      stats.totalRequests = 0;
      stats.blockedRequests = 0;
      stats.blockRate = 0;
      stats.averageConsumption = 0;
      return true;
    }
    return false;
  }

  /**
   * Get rate limiters with high block rates
   */
  getHighBlockRateLimiters(threshold: number = 0.1): RateLimitStats[] {
    return this.getAllStats().filter(stat =>
      stat.totalRequests > 100 && stat.blockRate > threshold
    );
  }

  /**
   * Health check for rate limiters
   */
  async healthCheck(): Promise<{
    healthy: boolean;
    limitersCount: number;
    highBlockRateCount: number;
    errors: string[];
  }> {
    const errors: string[] = [];
    const highBlockRate = this.getHighBlockRateLimiters(0.5); // 50% block rate

    if (highBlockRate.length > 0) {
      errors.push(`High block rate limiters: ${highBlockRate.map(l => l.name).join(', ')}`);
    }

    return {
      healthy: errors.length === 0,
      limitersCount: this.limiters.size,
      highBlockRateCount: highBlockRate.length,
      errors,
    };
  }
}