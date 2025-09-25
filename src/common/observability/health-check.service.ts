import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface HealthStatus {
  status: 'healthy' | 'unhealthy' | 'degraded';
  timestamp: Date;
  uptime: number;
  version: string;
  checks: {
    [key: string]: {
      status: 'up' | 'down' | 'degraded';
      responseTime?: number;
      error?: string;
      details?: any;
    };
  };
}

export interface HealthCheckResult {
  name: string;
  status: 'up' | 'down' | 'degraded';
  responseTime: number;
  error?: string;
  details?: any;
}

@Injectable()
export class HealthCheckService {
  private readonly logger = new Logger(HealthCheckService.name);
  private readonly startTime = Date.now();

  constructor(private readonly configService: ConfigService) {}

  /**
   * Perform comprehensive health check
   */
  async checkHealth(): Promise<HealthStatus> {
    const startTime = Date.now();
    const checks: { [key: string]: any } = {};

    // Run all health checks in parallel
    const healthChecks = await Promise.allSettled([
      this.checkDatabase(),
      this.checkRedis(),
      this.checkTemporal(),
      this.checkCache(),
      this.checkResilienceComponents(),
      this.checkMemoryUsage(),
      this.checkDiskSpace(),
    ]);

    // Process results
    const [
      databaseCheck,
      redisCheck,
      temporalCheck,
      cacheCheck,
      resilienceCheck,
      memoryCheck,
      diskCheck,
    ] = healthChecks;

    if (databaseCheck.status === 'fulfilled') {
      checks.database = databaseCheck.value;
    } else {
      checks.database = { status: 'down', error: databaseCheck.reason?.message };
    }

    if (redisCheck.status === 'fulfilled') {
      checks.redis = redisCheck.value;
    } else {
      checks.redis = { status: 'down', error: redisCheck.reason?.message };
    }

    if (temporalCheck.status === 'fulfilled') {
      checks.temporal = temporalCheck.value;
    } else {
      checks.temporal = { status: 'down', error: temporalCheck.reason?.message };
    }

    if (cacheCheck.status === 'fulfilled') {
      checks.cache = cacheCheck.value;
    } else {
      checks.cache = { status: 'down', error: cacheCheck.reason?.message };
    }

    if (resilienceCheck.status === 'fulfilled') {
      checks.resilience = resilienceCheck.value;
    } else {
      checks.resilience = { status: 'down', error: resilienceCheck.reason?.message };
    }

    if (memoryCheck.status === 'fulfilled') {
      checks.memory = memoryCheck.value;
    } else {
      checks.memory = { status: 'down', error: memoryCheck.reason?.message };
    }

    if (diskCheck.status === 'fulfilled') {
      checks.disk = diskCheck.value;
    } else {
      checks.disk = { status: 'down', error: diskCheck.reason?.message };
    }

    // Determine overall status
    const overallStatus = this.determineOverallStatus(checks);

    const healthStatus: HealthStatus = {
      status: overallStatus,
      timestamp: new Date(),
      uptime: Date.now() - this.startTime,
      version: process.env.npm_package_version || '1.0.0',
      checks,
    };

    const totalTime = Date.now() - startTime;
    this.logger.debug(`Health check completed in ${totalTime}ms with status: ${overallStatus}`);

    return healthStatus;
  }

  /**
   * Check database connectivity
   */
  private async checkDatabase(): Promise<HealthCheckResult> {
    const startTime = Date.now();

    try {
      // This would be replaced with actual database check
      // For now, we'll simulate a check
      await this.simulateAsyncCheck(50, 0.05); // 50ms avg, 5% failure rate

      return {
        name: 'database',
        status: 'up',
        responseTime: Date.now() - startTime,
        details: {
          host: this.configService.get('POSTGRES_HOST'),
          database: this.configService.get('POSTGRES_DB'),
        },
      };
    } catch (error) {
      return {
        name: 'database',
        status: 'down',
        responseTime: Date.now() - startTime,
        error: error.message,
      };
    }
  }

  /**
   * Check Redis cluster connectivity
   */
  private async checkRedis(): Promise<HealthCheckResult> {
    const startTime = Date.now();

    try {
      // This would be replaced with actual Redis cluster check
      await this.simulateAsyncCheck(20, 0.02); // 20ms avg, 2% failure rate

      return {
        name: 'redis',
        status: 'up',
        responseTime: Date.now() - startTime,
        details: {
          clusterNodes: this.configService.get('REDIS_CLUSTER_HOSTS'),
          mode: 'cluster',
        },
      };
    } catch (error) {
      return {
        name: 'redis',
        status: 'down',
        responseTime: Date.now() - startTime,
        error: error.message,
      };
    }
  }

  /**
   * Check Temporal server connectivity
   */
  private async checkTemporal(): Promise<HealthCheckResult> {
    const startTime = Date.now();

    try {
      // This would be replaced with actual Temporal health check
      await this.simulateAsyncCheck(100, 0.03); // 100ms avg, 3% failure rate

      return {
        name: 'temporal',
        status: 'up',
        responseTime: Date.now() - startTime,
        details: {
          host: this.configService.get('TEMPORAL_HOST'),
          port: this.configService.get('TEMPORAL_PORT'),
        },
      };
    } catch (error) {
      return {
        name: 'temporal',
        status: 'down',
        responseTime: Date.now() - startTime,
        error: error.message,
      };
    }
  }

  /**
   * Check cache system health
   */
  private async checkCache(): Promise<HealthCheckResult> {
    const startTime = Date.now();

    try {
      // This would check L1 and L2 cache health
      await this.simulateAsyncCheck(10, 0.01); // 10ms avg, 1% failure rate

      return {
        name: 'cache',
        status: 'up',
        responseTime: Date.now() - startTime,
        details: {
          l1Cache: 'operational',
          l2Cache: 'operational',
          singleFlight: 'operational',
        },
      };
    } catch (error) {
      return {
        name: 'cache',
        status: 'down',
        responseTime: Date.now() - startTime,
        error: error.message,
      };
    }
  }

  /**
   * Check resilience components
   */
  private async checkResilienceComponents(): Promise<HealthCheckResult> {
    const startTime = Date.now();

    try {
      // Check circuit breakers, rate limiters, bulkheads
      const openCircuitBreakers = 0; // Would get actual count
      const highBlockRateLimiters = 0; // Would get actual count
      const overloadedBulkheads = 0; // Would get actual count

      const hasIssues = openCircuitBreakers > 0 || highBlockRateLimiters > 0 || overloadedBulkheads > 0;

      return {
        name: 'resilience',
        status: hasIssues ? 'degraded' : 'up',
        responseTime: Date.now() - startTime,
        details: {
          circuitBreakers: {
            total: 5, // Would get actual count
            open: openCircuitBreakers,
          },
          rateLimiters: {
            total: 3, // Would get actual count
            highBlockRate: highBlockRateLimiters,
          },
          bulkheads: {
            total: 4, // Would get actual count
            overloaded: overloadedBulkheads,
          },
        },
      };
    } catch (error) {
      return {
        name: 'resilience',
        status: 'down',
        responseTime: Date.now() - startTime,
        error: error.message,
      };
    }
  }

  /**
   * Check memory usage
   */
  private async checkMemoryUsage(): Promise<HealthCheckResult> {
    const startTime = Date.now();

    try {
      const memoryUsage = process.memoryUsage();
      const totalMemory = memoryUsage.heapTotal;
      const usedMemory = memoryUsage.heapUsed;
      const memoryUtilization = usedMemory / totalMemory;

      let status: 'up' | 'degraded' | 'down' = 'up';
      if (memoryUtilization > 0.9) {
        status = 'down';
      } else if (memoryUtilization > 0.8) {
        status = 'degraded';
      }

      return {
        name: 'memory',
        status,
        responseTime: Date.now() - startTime,
        details: {
          heapUsed: Math.round(usedMemory / 1024 / 1024), // MB
          heapTotal: Math.round(totalMemory / 1024 / 1024), // MB
          utilization: Math.round(memoryUtilization * 100), // %
          external: Math.round(memoryUsage.external / 1024 / 1024), // MB
          rss: Math.round(memoryUsage.rss / 1024 / 1024), // MB
        },
      };
    } catch (error) {
      return {
        name: 'memory',
        status: 'down',
        responseTime: Date.now() - startTime,
        error: error.message,
      };
    }
  }

  /**
   * Check disk space
   */
  private async checkDiskSpace(): Promise<HealthCheckResult> {
    const startTime = Date.now();

    try {
      // This would be replaced with actual disk space check
      const diskUtilization = Math.random() * 0.7; // Mock 0-70% utilization

      let status: 'up' | 'degraded' | 'down' = 'up';
      if (diskUtilization > 0.95) {
        status = 'down';
      } else if (diskUtilization > 0.85) {
        status = 'degraded';
      }

      return {
        name: 'disk',
        status,
        responseTime: Date.now() - startTime,
        details: {
          utilization: Math.round(diskUtilization * 100), // %
          available: '50GB', // Mock value
          total: '100GB', // Mock value
        },
      };
    } catch (error) {
      return {
        name: 'disk',
        status: 'down',
        responseTime: Date.now() - startTime,
        error: error.message,
      };
    }
  }

  /**
   * Check external service connectivity
   */
  async checkExternalService(
    serviceName: string,
    url: string,
    timeout: number = 5000,
  ): Promise<HealthCheckResult> {
    const startTime = Date.now();

    try {
      // This would make an actual HTTP request to the service
      await this.simulateAsyncCheck(200, 0.1); // 200ms avg, 10% failure rate

      return {
        name: serviceName,
        status: 'up',
        responseTime: Date.now() - startTime,
        details: { url },
      };
    } catch (error) {
      return {
        name: serviceName,
        status: 'down',
        responseTime: Date.now() - startTime,
        error: error.message,
        details: { url },
      };
    }
  }

  /**
   * Get readiness status (can handle traffic)
   */
  async checkReadiness(): Promise<{
    ready: boolean;
    checks: { [key: string]: any };
  }> {
    const criticalChecks = await Promise.allSettled([
      this.checkDatabase(),
      this.checkRedis(),
      this.checkTemporal(),
    ]);

    const checks: { [key: string]: any } = {};
    let ready = true;

    criticalChecks.forEach((result, index) => {
      const checkNames = ['database', 'redis', 'temporal'];
      const checkName = checkNames[index];

      if (result.status === 'fulfilled') {
        checks[checkName] = result.value;
        if (result.value.status === 'down') {
          ready = false;
        }
      } else {
        checks[checkName] = { status: 'down', error: result.reason?.message };
        ready = false;
      }
    });

    return { ready, checks };
  }

  /**
   * Get liveness status (application is running)
   */
  checkLiveness(): {
    alive: boolean;
    uptime: number;
    timestamp: Date;
  } {
    return {
      alive: true,
      uptime: Date.now() - this.startTime,
      timestamp: new Date(),
    };
  }

  /**
   * Determine overall health status
   */
  private determineOverallStatus(checks: { [key: string]: any }): 'healthy' | 'unhealthy' | 'degraded' {
    const statuses = Object.values(checks).map(check => check.status);

    if (statuses.includes('down')) {
      // If any critical component is down, system is unhealthy
      return 'unhealthy';
    }

    if (statuses.includes('degraded')) {
      // If any component is degraded, system is degraded
      return 'degraded';
    }

    return 'healthy';
  }

  /**
   * Simulate async check for demo purposes
   */
  private async simulateAsyncCheck(avgResponseTime: number, failureRate: number): Promise<void> {
    const responseTime = avgResponseTime + (Math.random() - 0.5) * avgResponseTime * 0.4;
    await new Promise(resolve => setTimeout(resolve, responseTime));

    if (Math.random() < failureRate) {
      throw new Error('Simulated check failure');
    }
  }

  /**
   * Get system information
   */
  getSystemInfo(): {
    nodejs: string;
    platform: string;
    arch: string;
    cpus: number;
    totalMemory: string;
    freeMemory: string;
    uptime: number;
  } {
    const totalMemory = Math.round(require('os').totalmem() / 1024 / 1024 / 1024 * 100) / 100;
    const freeMemory = Math.round(require('os').freemem() / 1024 / 1024 / 1024 * 100) / 100;

    return {
      nodejs: process.version,
      platform: process.platform,
      arch: process.arch,
      cpus: require('os').cpus().length,
      totalMemory: `${totalMemory}GB`,
      freeMemory: `${freeMemory}GB`,
      uptime: Math.round(process.uptime()),
    };
  }
}