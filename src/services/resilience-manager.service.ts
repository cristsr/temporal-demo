// src/services/resilience-manager.service.ts
import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { EventEmitter2 } from "@nestjs/event-emitter";
import Redis from "ioredis";
import * as CircuitBreaker from "opossum";

export interface WorkflowState {
  workflowId: string;
  state: any;
  status: string;
  lastUpdated: Date;
  source: "temporal" | "redis" | "postgres" | "memory" | "mock";
}

export interface ServiceHealth {
  name: string;
  status: "healthy" | "degraded" | "failed";
  lastCheck: Date;
  errorCount: number;
  circuit: "closed" | "open" | "half-open";
  lastError?: string;
}

interface FallbackStrategy {
  primary: string;
  secondary: string;
  tertiary?: string;
  quaternary?: string;
  snapshot?: boolean;
}

@Injectable()
export class ResilienceManagerService implements OnModuleInit {
  private readonly logger = new Logger(ResilienceManagerService.name);
  private readonly serviceHealth = new Map<string, ServiceHealth>();
  private readonly circuitBreakers = new Map<string, CircuitBreaker>();
  private readonly workflowSnapshots = new Map<string, WorkflowState>();

  // In-memory storage as ultimate fallback
  private readonly memoryStore = new Map<string, any>();
  private readonly memoryWorkflows = new Map<string, WorkflowState>();

  private redis: Redis | null = null;
  private redisSecondary: Redis | null = null;
  private healthCheckInterval: ReturnType<typeof setInterval>;
  private snapshotInterval: ReturnType<typeof setInterval>;

  // Mock mode when all services are down
  private mockMode = false;
  private servicesInitialized = false;

  // PostgreSQL availability flag
  private postgresAvailable = false;
  private mongoAvailable = false;
  private temporalAvailable = false;

  private readonly fallbackStrategies: Record<string, FallbackStrategy> = {
    workflow_state: {
      primary: "temporal",
      secondary: "redis",
      tertiary: "postgres",
      quaternary: "memory",
      snapshot: true,
    },
    cache: {
      primary: "redis",
      secondary: "redis_secondary",
      tertiary: "memory",
      snapshot: false,
    },
    database: {
      primary: "postgres",
      secondary: "redis_cache",
      tertiary: "memory",
      quaternary: "mock",
    },
  };

  constructor(
    private readonly configService: ConfigService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async onModuleInit() {
    this.logger.log("🚀 Initializing Resilience Manager Service");

    // Initialize with graceful failures
    await this.initializeServicesGracefully();

    // Start monitoring after initialization
    setTimeout(() => {
      this.startHealthMonitoring();
      this.startSnapshotting();
    }, 3000);

    this.servicesInitialized = true;
  }

  private async initializeServicesGracefully() {
    this.logger.log("Attempting to connect to services gracefully...");

    // Try Redis Primary
    await this.initializeRedisPrimary();

    // Try Redis Secondary
    await this.initializeRedisSecondary();

    // Initialize circuit breakers regardless of service availability
    this.initializeCircuitBreakers();

    // Check if we're in mock mode (all services down)
    this.checkMockMode();
  }

  private async initializeRedisPrimary() {
    try {
      const host = this.configService.get("REDIS_HOST", "localhost");
      const port = this.configService.get("REDIS_PORT", 6379);

      this.redis = new Redis({
        host,
        port,
        retryStrategy: (times) => {
          if (times > 3) {
            this.logger.warn(
              "Redis primary unavailable, switching to fallback",
            );
            this.updateServiceHealth(
              "redis_primary",
              "failed",
              "Connection failed",
            );
            return null; // Stop retrying
          }
          return Math.min(times * 50, 2000);
        },
        maxRetriesPerRequest: 3,
        lazyConnect: true,
        enableOfflineQueue: false,
      });

      this.redis.on("error", (err) => {
        this.logger.debug(
          "Primary Redis error (expected if Redis is down):",
          err.message,
        );
        this.updateServiceHealth("redis_primary", "failed", err.message);
      });

      this.redis.on("connect", () => {
        this.logger.log("✅ Primary Redis connected");
        this.updateServiceHealth("redis_primary", "healthy");
      });

      // Try to connect but don't fail if it doesn't work
      await this.redis.connect().catch((err) => {
        this.logger.warn("Primary Redis not available, continuing without it");
        this.redis = null;
      });
    } catch (error) {
      this.logger.warn(
        "Failed to initialize primary Redis, continuing without it",
      );
      this.redis = null;
    }
  }

  private async initializeRedisSecondary() {
    try {
      const secondaryHost = this.configService.get("REDIS_SECONDARY_HOST");
      if (!secondaryHost) {
        this.logger.debug("Secondary Redis not configured");
        return;
      }

      const port = this.configService.get("REDIS_SECONDARY_PORT", 6380);

      this.redisSecondary = new Redis({
        host: secondaryHost,
        port,
        retryStrategy: (times) => {
          if (times > 2) {
            this.updateServiceHealth(
              "redis_secondary",
              "failed",
              "Connection failed",
            );
            return null;
          }
          return Math.min(times * 100, 5000);
        },
        lazyConnect: true,
        enableOfflineQueue: false,
      });

      this.redisSecondary.on("connect", () => {
        this.logger.log("✅ Secondary Redis connected");
        this.updateServiceHealth("redis_secondary", "healthy");
      });

      await this.redisSecondary.connect().catch((err) => {
        this.logger.debug("Secondary Redis not available");
        this.redisSecondary = null;
      });
    } catch (error) {
      this.logger.debug("Secondary Redis initialization failed");
      this.redisSecondary = null;
    }
  }

  private initializeCircuitBreakers() {
    // Create circuit breakers with fallback handling
    const services = ["temporal", "postgres", "mongo", "redis"];

    services.forEach((service) => {
      const breaker = new CircuitBreaker(
        async (operation: () => Promise<any>) => {
          try {
            return await operation();
          } catch (error) {
            // Log but don't crash
            this.logger.debug(
              `Circuit breaker ${service} operation failed:`,
              error.message,
            );
            throw error;
          }
        },
        {
          timeout: this.getServiceTimeout(service),
          errorThresholdPercentage: 50,
          resetTimeout: 30000,
          name: service,
        },
      );

      breaker.on("open", () => {
        this.logger.warn(`🔴 ${service} circuit breaker opened`);
        this.updateServiceHealth(service, "failed");
        this.handleServiceFailure(service);
      });

      breaker.on("halfOpen", () => {
        this.logger.log(`🟡 ${service} circuit breaker half-open`);
        this.updateServiceHealth(service, "degraded");
      });

      breaker.on("close", () => {
        this.logger.log(`🟢 ${service} circuit breaker closed`);
        this.updateServiceHealth(service, "healthy");
      });

      this.circuitBreakers.set(service, breaker);
    });
  }

  private getServiceTimeout(service: string): number {
    const timeouts: Record<string, number> = {
      temporal: 5000,
      postgres: 3000,
      mongo: 3000,
      redis: 2000,
    };
    return timeouts[service] || 3000;
  }

  private checkMockMode() {
    const redisHealthy = this.redis !== null || this.redisSecondary !== null;
    const servicesHealthy =
      this.postgresAvailable || this.mongoAvailable || this.temporalAvailable;

    this.mockMode = !redisHealthy && !servicesHealthy;

    if (this.mockMode) {
      this.logger.warn("⚠️ All services down - entering MOCK mode");
      this.logger.warn(
        "System will use in-memory storage and return mock responses",
      );

      // Initialize mock data
      this.initializeMockData();
    }
  }

  private initializeMockData() {
    // Pre-populate some mock workflow states
    const mockWorkflows = [
      {
        workflowId: "mock-workflow-1",
        state: { status: "completed", orderId: "mock-order-1" },
        status: "completed",
        lastUpdated: new Date(),
        source: "mock" as const,
      },
      {
        workflowId: "mock-workflow-2",
        state: { status: "running", orderId: "mock-order-2" },
        status: "running",
        lastUpdated: new Date(),
        source: "mock" as const,
      },
    ];

    mockWorkflows.forEach((workflow) => {
      this.memoryWorkflows.set(workflow.workflowId, workflow);
    });
  }

  private startHealthMonitoring() {
    this.healthCheckInterval = setInterval(async () => {
      await this.performHealthChecks();
    }, 5000);
  }

  private async performHealthChecks() {
    // Only check services that might be available
    if (this.redis) {
      await this.checkRedisHealth();
    }

    // Check other services through their respective modules
    // Don't fail if they're not available

    this.checkMockMode();
    this.emitHealthStatus();
  }

  private async checkRedisHealth() {
    const breaker = this.circuitBreakers.get("redis");
    if (!breaker || !this.redis) return;

    try {
      await breaker.fire(async () => {
        await this.redis!.ping();
        return true;
      });
      this.updateServiceHealth("redis_primary", "healthy");
    } catch (error) {
      this.updateServiceHealth("redis_primary", "failed", error.message);
    }
  }

  private updateServiceHealth(
    service: string,
    status: "healthy" | "degraded" | "failed",
    error?: string,
  ) {
    const current = this.serviceHealth.get(service) || {
      name: service,
      status: "healthy",
      lastCheck: new Date(),
      errorCount: 0,
      circuit: "closed",
    };

    current.status = status;
    current.lastCheck = new Date();
    current.lastError = error;

    if (status === "failed") {
      current.errorCount++;
    } else {
      current.errorCount = 0;
    }

    const breaker = this.circuitBreakers.get(
      service.replace("_primary", "").replace("_secondary", ""),
    );
    if (breaker) {
      current.circuit = breaker.opened
        ? "open"
        : breaker.halfOpen
          ? "half-open"
          : "closed";
    }

    this.serviceHealth.set(service, current);
  }

  private handleServiceFailure(service: string) {
    this.logger.warn(`Handling ${service} failure with fallback strategy`);

    switch (service) {
      case "temporal":
        this.temporalAvailable = false;
        break;
      case "postgres":
        this.postgresAvailable = false;
        break;
      case "mongo":
        this.mongoAvailable = false;
        break;
    }

    this.checkMockMode();
  }

  // Public method to save workflow state with full fallback chain
  async saveWorkflowState(workflowId: string, state: any): Promise<void> {
    const workflowState: WorkflowState = {
      workflowId,
      state,
      status: state.status || "running",
      lastUpdated: new Date(),
      source: "memory",
    };

    // Always save to memory first (fastest, most reliable)
    this.memoryWorkflows.set(workflowId, workflowState);

    // Try Redis if available
    if (this.redis) {
      try {
        await this.redis.setex(
          `workflow:state:${workflowId}`,
          3600,
          JSON.stringify(workflowState),
        );
        workflowState.source = "redis";
      } catch (error) {
        this.logger.debug("Failed to save to Redis:", error.message);
      }
    }

    // Try secondary Redis if primary failed
    if (!workflowState.source && this.redisSecondary) {
      try {
        await this.redisSecondary.setex(
          `workflow:state:${workflowId}`,
          3600,
          JSON.stringify(workflowState),
        );
        workflowState.source = "redis";
      } catch (error) {
        this.logger.debug("Failed to save to secondary Redis:", error.message);
      }
    }

    // Note: PostgreSQL save would be handled by the injected repository
    // For now, we're using memory as the ultimate fallback

    this.logger.log(`Workflow ${workflowId} saved to ${workflowState.source}`);
  }

  // Public method to get workflow state with full fallback chain
  async getWorkflowState(workflowId: string): Promise<WorkflowState | null> {
    // Check memory first (fastest)
    const memoryState = this.memoryWorkflows.get(workflowId);
    if (memoryState) {
      return { ...memoryState, source: "memory" };
    }

    // Try Redis
    if (this.redis) {
      try {
        const data = await this.redis.get(`workflow:state:${workflowId}`);
        if (data) {
          const parsed = JSON.parse(data);
          return { ...parsed, source: "redis" };
        }
      } catch (error) {
        this.logger.debug("Redis fetch failed:", error.message);
      }
    }

    // Try secondary Redis
    if (this.redisSecondary) {
      try {
        const data = await this.redisSecondary.get(
          `workflow:state:${workflowId}`,
        );
        if (data) {
          const parsed = JSON.parse(data);
          return { ...parsed, source: "redis" };
        }
      } catch (error) {
        this.logger.debug("Secondary Redis fetch failed:", error.message);
      }
    }

    // If in mock mode, return a mock response
    if (this.mockMode) {
      return {
        workflowId,
        state: {
          status: "mock",
          message: "All services down - returning mock data",
          timestamp: new Date(),
        },
        status: "mock",
        lastUpdated: new Date(),
        source: "mock",
      };
    }

    return null;
  }

  private startSnapshotting() {
    this.snapshotInterval = setInterval(async () => {
      await this.createSnapshots();
    }, 30000);
  }

  private async createSnapshots() {
    try {
      // Snapshot all in-memory workflows
      this.memoryWorkflows.forEach((workflow, id) => {
        this.workflowSnapshots.set(id, { ...workflow });
      });

      // Clean old snapshots (keep last 100)
      if (this.workflowSnapshots.size > 100) {
        const entries = Array.from(this.workflowSnapshots.entries());
        const toRemove = entries
          .sort(
            (a, b) => a[1].lastUpdated.getTime() - b[1].lastUpdated.getTime(),
          )
          .slice(0, entries.length - 100);

        toRemove.forEach(([key]) => this.workflowSnapshots.delete(key));
      }

      this.logger.debug(
        `Created snapshots for ${this.workflowSnapshots.size} workflows`,
      );
    } catch (error) {
      this.logger.error("Snapshot creation failed:", error);
    }
  }

  private emitHealthStatus() {
    const status = {
      services: Array.from(this.serviceHealth.values()),
      timestamp: new Date(),
      mockMode: this.mockMode,
      fallbackActive: this.isFallbackActive(),
    };

    this.eventEmitter.emit("health.status.update", status);
  }

  private isFallbackActive(): boolean {
    return Array.from(this.serviceHealth.values()).some(
      (service) => service.status === "failed",
    );
  }

  // Public API methods
  getHealthStatus() {
    const services = Array.from(this.serviceHealth.values());

    return {
      mockMode: this.mockMode,
      servicesInitialized: this.servicesInitialized,
      services: services.length > 0 ? services : this.getDefaultServiceStatus(),
      circuitBreakers: Array.from(this.circuitBreakers.entries()).map(
        ([name, breaker]) => ({
          name,
          state: breaker.opened
            ? "open"
            : breaker.halfOpen
              ? "half-open"
              : "closed",
          stats: breaker.stats,
        }),
      ),
      snapshots: this.workflowSnapshots.size,
      memoryWorkflows: this.memoryWorkflows.size,
      fallbackActive: this.isFallbackActive(),
      timestamp: new Date(),
    };
  }

  private getDefaultServiceStatus(): ServiceHealth[] {
    return [
      {
        name: "redis_primary",
        status: this.redis ? "healthy" : "failed",
        lastCheck: new Date(),
        errorCount: this.redis ? 0 : 1,
        circuit: "closed",
        lastError: this.redis ? undefined : "Not connected",
      },
      {
        name: "postgres",
        status: this.postgresAvailable ? "healthy" : "failed",
        lastCheck: new Date(),
        errorCount: this.postgresAvailable ? 0 : 1,
        circuit: "closed",
        lastError: this.postgresAvailable ? undefined : "Not available",
      },
      {
        name: "mongo",
        status: this.mongoAvailable ? "healthy" : "failed",
        lastCheck: new Date(),
        errorCount: this.mongoAvailable ? 0 : 1,
        circuit: "closed",
        lastError: this.mongoAvailable ? undefined : "Not available",
      },
      {
        name: "temporal",
        status: this.temporalAvailable ? "healthy" : "failed",
        lastCheck: new Date(),
        errorCount: this.temporalAvailable ? 0 : 1,
        circuit: "closed",
        lastError: this.temporalAvailable ? undefined : "Not available",
      },
    ];
  }

  async activateFallback(service: string) {
    this.logger.warn(`Manually activating fallback for ${service}`);
    this.handleServiceFailure(service);
  }

  async cleanup() {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
    }
    if (this.snapshotInterval) {
      clearInterval(this.snapshotInterval);
    }
    if (this.redis) {
      this.redis.disconnect();
    }
    if (this.redisSecondary) {
      this.redisSecondary.disconnect();
    }
  }
}
