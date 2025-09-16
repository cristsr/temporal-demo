// src/controllers/system.controller.ts
import {
  Controller,
  Get,
  Post,
  Param,
  HttpException,
  HttpStatus,
  Logger,
  Inject,
} from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { InjectRepository } from "@nestjs/typeorm";
import { InjectModel } from "@nestjs/mongoose";
import { Repository } from "typeorm";
import { Model } from "mongoose";
import { Cluster } from "ioredis";

import { MetricsService } from "../services/metrics.service";
import { CacheInterceptor } from "../interceptors/cache.interceptor";
import { TemporalService } from "../services/temporal.service";
import { Order } from "../entities/postgres";
import { Product } from "../entities/mongo";
import { ResilienceManagerService } from "@/services";

interface ServiceStatus {
  name: string;
  status: "operational" | "degraded" | "offline";
  latency?: number;
  lastCheck: Date;
  error?: string;
  metadata?: Record<string, any>;
}

interface SystemHealth {
  status: "healthy" | "degraded" | "unhealthy";
  timestamp: string;
  version: string;
  environment: string;
  uptime: number;
  services: Record<string, ServiceStatus>;
  checks: Record<string, boolean>;
  summary: string;
}

@ApiTags("system")
@Controller("system")
export class SystemController {
  private readonly logger = new Logger(SystemController.name);
  private serviceStatuses: Map<string, ServiceStatus> = new Map();
  private lastHealthCheck: Date = new Date();
  private redis: Cluster | null = null;

  constructor(
    private readonly metricsService: MetricsService,
    private readonly cacheInterceptor: CacheInterceptor,
    private readonly temporalService: TemporalService,
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    @InjectModel(Product.name)
    private readonly productModel: Model<Product>,
    private readonly resilienceManager: ResilienceManagerService,
  ) {
    this.initializeServiceMonitoring();
  }

  private initializeServiceMonitoring(): void {
    // Check services every 10 seconds
    setInterval(() => {
      this.checkAllServices().catch((error) => {
        this.logger.error("Error checking services:", error);
      });
    }, 10000);

    // Initial check
    this.checkAllServices();
  }

  private async checkAllServices(): Promise<void> {
    await Promise.all([
      this.checkPostgres(),
      this.checkMongo(),
      this.checkRedis(),
      this.checkTemporal(),
    ]);
    this.lastHealthCheck = new Date();
  }

  private async checkPostgres(): Promise<void> {
    const startTime = Date.now();
    try {
      await this.orderRepository.query("SELECT 1");
      this.updateServiceStatus("postgres", {
        name: "postgres",
        status: "operational",
        latency: Date.now() - startTime,
        lastCheck: new Date(),
        metadata: {
          database: "resilience_lab",
          host: process.env.POSTGRES_HOST || "localhost",
        },
      });
    } catch (error) {
      this.updateServiceStatus("postgres", {
        name: "postgres",
        status: "offline",
        latency: Date.now() - startTime,
        lastCheck: new Date(),
        error: error.message,
      });
    }
  }

  private async checkMongo(): Promise<void> {
    const startTime = Date.now();
    try {
      const result = await this.productModel.db.db.admin().ping();
      this.updateServiceStatus("mongodb", {
        name: "mongodb",
        status: result ? "operational" : "degraded",
        latency: Date.now() - startTime,
        lastCheck: new Date(),
        metadata: {
          database: "catalog",
          host: process.env.MONGO_HOST || "localhost",
        },
      });
    } catch (error) {
      this.updateServiceStatus("mongodb", {
        name: "mongodb",
        status: "offline",
        latency: Date.now() - startTime,
        lastCheck: new Date(),
        error: error.message,
      });
    }
  }

  private async checkRedis(): Promise<void> {
    const startTime = Date.now();
    try {
      const cacheHealth = await this.cacheInterceptor.getHealth();
      const status =
        cacheHealth.redis.status === "healthy"
          ? "operational"
          : cacheHealth.redis.status === "unhealthy"
            ? "offline"
            : "degraded";

      this.updateServiceStatus("redis", {
        name: "redis",
        status,
        latency: Date.now() - startTime,
        lastCheck: new Date(),
        metadata: {
          localCacheSize: cacheHealth.localCache.size,
          localCacheUtilization: cacheHealth.localCache.utilizationPercent,
          cacheMetrics: cacheHealth.metrics,
        },
      });
    } catch (error) {
      this.updateServiceStatus("redis", {
        name: "redis",
        status: "offline",
        latency: Date.now() - startTime,
        lastCheck: new Date(),
        error: error.message,
      });
    }
  }

  private async checkTemporal(): Promise<void> {
    const startTime = Date.now();
    try {
      const temporalHealth = this.temporalService.getHealth();
      const status = temporalHealth.connected
        ? "operational"
        : temporalHealth.connectionAttempts > 0
          ? "degraded"
          : "offline";

      this.updateServiceStatus("temporal", {
        name: "temporal",
        status,
        latency: Date.now() - startTime,
        lastCheck: new Date(),
        metadata: {
          connectionAttempts: temporalHealth.connectionAttempts,
          workerStatus: temporalHealth.workerStatus,
          lastSuccessfulConnection: temporalHealth.lastSuccessfulConnection,
        },
        error: temporalHealth.lastError,
      });
    } catch (error) {
      this.updateServiceStatus("temporal", {
        name: "temporal",
        status: "offline",
        latency: Date.now() - startTime,
        lastCheck: new Date(),
        error: error.message,
      });
    }
  }

  private updateServiceStatus(name: string, status: ServiceStatus): void {
    this.serviceStatuses.set(name, status);

    // Update metrics
    this.metricsService.setGauge(
      "service_status",
      status.status === "operational"
        ? 1
        : status.status === "degraded"
          ? 0.5
          : 0,
      { service: name },
    );

    if (status.latency) {
      this.metricsService.observeHistogram(
        "service_check_latency",
        status.latency / 1000,
        { service: name },
      );
    }
  }

  @Get("health")
  @ApiOperation({
    summary: "Health check endpoint with real-time service status",
  })
  async healthCheck(): Promise<SystemHealth> {
    try {
      // Force fresh check if last check is older than 30 seconds
      if (Date.now() - this.lastHealthCheck.getTime() > 30000) {
        await this.checkAllServices();
      }

      const healthSummary = this.metricsService.getHealthSummary();
      const services: Record<string, ServiceStatus> = {};

      this.serviceStatuses.forEach((status, name) => {
        services[name] = status;
      });

      // Add metrics service status
      services.metrics = {
        name: "metrics",
        status: healthSummary.status === "healthy" ? "operational" : "degraded",
        lastCheck: new Date(),
      };

      // Calculate overall status
      const serviceStatuses = Object.values(services).map((s) => s.status);
      const operationalCount = serviceStatuses.filter(
        (s) => s === "operational",
      ).length;
      const degradedCount = serviceStatuses.filter(
        (s) => s === "degraded",
      ).length;
      const offlineCount = serviceStatuses.filter(
        (s) => s === "offline",
      ).length;

      let overallStatus: "healthy" | "degraded" | "unhealthy";
      if (offlineCount > 0) {
        overallStatus = "unhealthy";
      } else if (degradedCount > 0) {
        overallStatus = "degraded";
      } else {
        overallStatus = "healthy";
      }

      return {
        status: overallStatus,
        timestamp: new Date().toISOString(),
        version: process.env.npm_package_version || "1.0.0",
        environment: process.env.NODE_ENV || "development",
        uptime: process.uptime(),
        services,
        checks: {
          ...healthSummary.checks,
          allServicesOperational: operationalCount === serviceStatuses.length,
        },
        summary: `${operationalCount}/${serviceStatuses.length} services operational, ${degradedCount} degraded, ${offlineCount} offline`,
      };
    } catch (error) {
      this.logger.error("Health check failed:", error);
      return {
        status: "unhealthy",
        timestamp: new Date().toISOString(),
        version: process.env.npm_package_version || "1.0.0",
        environment: process.env.NODE_ENV || "development",
        uptime: process.uptime(),
        services: {},
        checks: {},
        summary: "Health check failed",
      };
    }
  }

  @Get("health/realtime")
  @ApiOperation({
    summary: "Real-time health status with WebSocket-like updates",
  })
  async getRealtimeHealth() {
    // Force fresh check
    await this.checkAllServices();

    const services: any[] = [];
    this.serviceStatuses.forEach((status, name) => {
      services.push({
        ...status,
        id: name,
      });
    });

    return {
      timestamp: new Date().toISOString(),
      services,
      summary: this.generateHealthSummary(),
      nextCheck: new Date(Date.now() + 10000).toISOString(), // Next check in 10 seconds
    };
  }

  @Get("services/:service/status")
  @ApiOperation({ summary: "Get detailed status for a specific service" })
  async getServiceStatus(@Param("service") service: string) {
    const validServices = [
      "postgres",
      "mongodb",
      "redis",
      "temporal",
      "metrics",
    ];

    if (!validServices.includes(service)) {
      throw new HttpException(
        {
          success: false,
          error: `Invalid service. Valid services are: ${validServices.join(", ")}`,
        },
        HttpStatus.BAD_REQUEST,
      );
    }

    // Force fresh check for this service
    switch (service) {
      case "postgres":
        await this.checkPostgres();
        break;
      case "mongodb":
        await this.checkMongo();
        break;
      case "redis":
        await this.checkRedis();
        break;
      case "temporal":
        await this.checkTemporal();
        break;
    }

    const status = this.serviceStatuses.get(service);
    if (!status) {
      throw new HttpException(
        {
          success: false,
          error: "Service status not available",
        },
        HttpStatus.NOT_FOUND,
      );
    }

    return {
      success: true,
      data: status,
      timestamp: new Date().toISOString(),
    };
  }

  @Post("services/:service/restart")
  @ApiOperation({ summary: "Attempt to restart/reconnect a service" })
  async restartService(@Param("service") service: string) {
    switch (service) {
      case "temporal":
        await this.temporalService.forceReconnect();
        return {
          success: true,
          message: "Temporal reconnection initiated",
          timestamp: new Date().toISOString(),
        };

      case "redis":
        // Redis will auto-reconnect, we can clear cache
        await this.cacheInterceptor.clearAllCache();
        return {
          success: true,
          message:
            "Redis cache cleared, reconnection will be attempted automatically",
          timestamp: new Date().toISOString(),
        };

      default:
        throw new HttpException(
          {
            success: false,
            error: `Service ${service} does not support restart`,
          },
          HttpStatus.BAD_REQUEST,
        );
    }
  }

  @Get("dashboard")
  @ApiOperation({ summary: "Get complete dashboard data" })
  async getDashboard() {
    await this.checkAllServices();

    const healthSummary = this.metricsService.getHealthSummary();
    const currentMetrics = this.metricsService.getCurrentMetrics();
    const cacheMetrics = this.cacheInterceptor.getMetrics();

    const services: any[] = [];
    this.serviceStatuses.forEach((status, name) => {
      services.push({
        ...status,
        id: name,
      });
    });

    return {
      success: true,
      data: {
        overview: {
          status: healthSummary.status,
          uptime: process.uptime(),
          environment: process.env.NODE_ENV,
        },
        services,
        metrics: {
          current: currentMetrics,
          cache: cacheMetrics,
        },
        system: {
          memory: process.memoryUsage(),
          cpu: process.cpuUsage(),
        },
        lastUpdate: new Date().toISOString(),
      },
    };
  }

  private generateHealthSummary(): string {
    let operational = 0;
    let degraded = 0;
    let offline = 0;

    this.serviceStatuses.forEach((status) => {
      switch (status.status) {
        case "operational":
          operational++;
          break;
        case "degraded":
          degraded++;
          break;
        case "offline":
          offline++;
          break;
      }
    });

    const total = operational + degraded + offline;
    return `${operational}/${total} operational, ${degraded} degraded, ${offline} offline`;
  }

  // Keep existing endpoints...
  @Get("metrics/cache")
  @ApiOperation({ summary: "Get cache metrics" })
  async getCacheMetrics() {
    try {
      const metrics = this.cacheInterceptor.getMetrics();
      return {
        success: true,
        data: metrics,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      this.logger.error("Error getting cache metrics:", error);
      throw new HttpException(
        {
          success: false,
          error: "Failed to retrieve cache metrics",
          code: "CACHE_METRICS_ERROR",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get("metrics/application")
  @ApiOperation({ summary: "Get application metrics" })
  async getApplicationMetrics() {
    try {
      const current = this.metricsService.getCurrentMetrics();
      const trends = this.metricsService.getMetricsTrends(1);

      return {
        success: true,
        data: {
          current,
          trends,
          timestamp: new Date().toISOString(),
        },
      };
    } catch (error) {
      this.logger.error("Error getting application metrics:", error);
      throw new HttpException(
        {
          success: false,
          error: "Failed to retrieve application metrics",
          code: "APP_METRICS_ERROR",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post("cache/invalidate/:tag")
  @ApiOperation({ summary: "Invalidate cache by tag" })
  async invalidateCacheByTag(@Param("tag") tag: string) {
    try {
      await this.cacheInterceptor.invalidateByTag(tag);
      return {
        success: true,
        message: `Cache invalidated for tag: ${tag}`,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      this.logger.error(`Error invalidating cache tag ${tag}:`, error);
      throw new HttpException(
        {
          success: false,
          error: "Failed to invalidate cache",
          code: "CACHE_INVALIDATION_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post("cache/clear")
  @ApiOperation({ summary: "Clear all cache" })
  async clearAllCache() {
    try {
      await this.cacheInterceptor.clearAllCache();
      return {
        success: true,
        message: "All cache cleared successfully",
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      this.logger.error("Error clearing all cache:", error);
      throw new HttpException(
        {
          success: false,
          error: "Failed to clear cache",
          code: "CACHE_CLEAR_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
  @Get("resilience/status")
  @ApiOperation({ summary: "Get resilience system status" })
  async getResilienceStatus() {
    try {
      const resilienceManager = this.resilienceManager.getHealthStatus();

      return {
        success: true,
        data: {
          ...resilienceManager,
          timestamp: new Date().toISOString(),
        },
      };
    } catch (error) {
      this.logger.error("Error getting resilience status:", error);
      return {
        success: false,
        error: "Failed to get resilience status",
        timestamp: new Date().toISOString(),
      };
    }
  }

  @Post("resilience/failover/:service")
  @ApiOperation({ summary: "Force failover for a specific service" })
  async forceFailover(@Param("service") service: string) {
    try {
      await this.resilienceManager.activateFallback(service);

      return {
        success: true,
        message: `Failover activated for ${service}`,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      this.logger.error(`Error forcing failover for ${service}:`, error);
      throw new HttpException(
        {
          success: false,
          error: `Failed to force failover: ${error.message}`,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get("resilience/workflows/:workflowId")
  @ApiOperation({ summary: "Get workflow state from resilience system" })
  async getWorkflowFromResilience(@Param("workflowId") workflowId: string) {
    try {
      const state = await this.resilienceManager.getWorkflowState(workflowId);

      if (!state) {
        throw new HttpException(
          {
            success: false,
            error: "Workflow not found in any storage layer",
          },
          HttpStatus.NOT_FOUND,
        );
      }

      return {
        success: true,
        data: state,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }

      this.logger.error(
        `Error getting workflow ${workflowId} from resilience:`,
        error,
      );
      throw new HttpException(
        {
          success: false,
          error: `Failed to get workflow: ${error.message}`,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
