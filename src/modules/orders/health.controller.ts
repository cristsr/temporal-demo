import { Controller, Get, HttpStatus, Logger } from "@nestjs/common";
import { ApiTags, ApiOperation, ApiResponse } from "@nestjs/swagger";
import { HealthCheckService } from "../../common/observability/health-check.service";
import { MetricsService } from "../../common/observability/metrics.service";
import { ResilienceService } from "../../common/resilience/resilience.service";
import { CacheService } from "../../common/cache/cache.service";

@ApiTags("System")
@Controller()
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(
    private readonly healthCheckService: HealthCheckService,
    private readonly metricsService: MetricsService,
    private readonly resilienceService: ResilienceService,
    private readonly cacheService: CacheService,
  ) {}

  @Get("health")
  @ApiOperation({ summary: "Get application health status" })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Health status retrieved successfully",
  })
  async getHealth() {
    const startTime = Date.now();

    try {
      const health = await this.healthCheckService.checkHealth();

      this.metricsService.recordHttpRequest(
        "GET",
        "/health",
        HttpStatus.OK,
        Date.now() - startTime,
      );

      return health;
    } catch (error) {
      this.logger.error("Health check failed:", error);

      this.metricsService.recordHttpRequest(
        "GET",
        "/health",
        HttpStatus.INTERNAL_SERVER_ERROR,
        Date.now() - startTime,
      );

      return {
        status: "unhealthy",
        error: error.message,
        timestamp: new Date(),
      };
    }
  }

  @Get("health/ready")
  @ApiOperation({ summary: "Check if application is ready to serve traffic" })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Readiness check passed",
  })
  @ApiResponse({
    status: HttpStatus.SERVICE_UNAVAILABLE,
    description: "Application not ready",
  })
  async getReadiness() {
    const startTime = Date.now();

    try {
      console.log(123);
      const readiness = await this.healthCheckService.checkReadiness();

      const statusCode = readiness.ready
        ? HttpStatus.OK
        : HttpStatus.SERVICE_UNAVAILABLE;

      this.metricsService.recordHttpRequest(
        "GET",
        "/health/ready",
        statusCode,
        Date.now() - startTime,
      );

      return readiness;
    } catch (error) {
      this.logger.error("Readiness check failed:", error);

      this.metricsService.recordHttpRequest(
        "GET",
        "/health/ready",
        HttpStatus.SERVICE_UNAVAILABLE,
        Date.now() - startTime,
      );

      return {
        ready: false,
        error: error.message,
        timestamp: new Date(),
      };
    }
  }

  @Get("health/live")
  @ApiOperation({ summary: "Check if application is alive" })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Liveness check passed",
  })
  async getLiveness() {
    const startTime = Date.now();

    const liveness = this.healthCheckService.checkLiveness();

    this.metricsService.recordHttpRequest(
      "GET",
      "/health/live",
      HttpStatus.OK,
      Date.now() - startTime,
    );

    return liveness;
  }

  @Get("metrics")
  @ApiOperation({ summary: "Get Prometheus metrics" })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Metrics retrieved successfully",
    schema: {
      type: "string",
    },
  })
  async getMetrics(): Promise<string> {
    const startTime = Date.now();

    try {
      const metrics = await this.metricsService.getMetrics();

      this.metricsService.recordHttpRequest(
        "GET",
        "/metrics",
        HttpStatus.OK,
        Date.now() - startTime,
      );

      return metrics;
    } catch (error) {
      this.logger.error("Failed to get metrics:", error);

      this.metricsService.recordHttpRequest(
        "GET",
        "/metrics",
        HttpStatus.INTERNAL_SERVER_ERROR,
        Date.now() - startTime,
      );

      throw error;
    }
  }

  @Get("system/info")
  @ApiOperation({ summary: "Get system information" })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "System information retrieved successfully",
  })
  async getSystemInfo() {
    const startTime = Date.now();

    try {
      const systemInfo = this.healthCheckService.getSystemInfo();
      const resilienceHealth = await this.resilienceService.healthCheck();
      const cacheStats = this.cacheService.getStats();

      const info = {
        system: systemInfo,
        resilience: resilienceHealth,
        cache: cacheStats,
        timestamp: new Date(),
      };

      this.metricsService.recordHttpRequest(
        "GET",
        "/system/info",
        HttpStatus.OK,
        Date.now() - startTime,
      );

      return info;
    } catch (error) {
      this.logger.error("Failed to get system info:", error);

      this.metricsService.recordHttpRequest(
        "GET",
        "/system/info",
        HttpStatus.INTERNAL_SERVER_ERROR,
        Date.now() - startTime,
      );

      throw error;
    }
  }

  @Get("system/resilience")
  @ApiOperation({ summary: "Get resilience components status" })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Resilience status retrieved successfully",
  })
  async getResilienceStatus() {
    const startTime = Date.now();

    try {
      const health = await this.resilienceService.healthCheck();
      const stats = this.resilienceService.getAllStats();
      const poorPerforming =
        this.resilienceService.getPoorPerformingOperations();

      const resilienceStatus = {
        health,
        statistics: stats,
        poorPerformingOperations: poorPerforming,
        timestamp: new Date(),
      };

      this.metricsService.recordHttpRequest(
        "GET",
        "/system/resilience",
        HttpStatus.OK,
        Date.now() - startTime,
      );

      return resilienceStatus;
    } catch (error) {
      this.logger.error("Failed to get resilience status:", error);

      this.metricsService.recordHttpRequest(
        "GET",
        "/system/resilience",
        HttpStatus.INTERNAL_SERVER_ERROR,
        Date.now() - startTime,
      );

      throw error;
    }
  }

  @Get("system/cache")
  @ApiOperation({ summary: "Get cache statistics" })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Cache statistics retrieved successfully",
  })
  async getCacheStats() {
    const startTime = Date.now();

    try {
      const stats = this.cacheService.getStats();

      this.metricsService.recordHttpRequest(
        "GET",
        "/system/cache",
        HttpStatus.OK,
        Date.now() - startTime,
      );

      return {
        statistics: stats,
        timestamp: new Date(),
      };
    } catch (error) {
      this.logger.error("Failed to get cache stats:", error);

      this.metricsService.recordHttpRequest(
        "GET",
        "/system/cache",
        HttpStatus.INTERNAL_SERVER_ERROR,
        Date.now() - startTime,
      );

      throw error;
    }
  }
}
