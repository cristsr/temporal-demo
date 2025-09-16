// src/services/temporal.service.ts
import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Connection, Client } from "@temporalio/client";
import { Worker, NativeConnection } from "@temporalio/worker";

export interface TemporalHealth {
  connected: boolean;
  connectionAttempts: number;
  lastError?: string;
  lastSuccessfulConnection?: Date;
  workerStatus: "stopped" | "starting" | "running" | "error";
  activeWorkflows?: number;
  taskQueue?: string;
}

@Injectable()
export class TemporalService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TemporalService.name);
  private client: Client | null = null;
  private worker: Worker | null = null;
  private connection: Connection | null = null;
  private nativeConnection: NativeConnection | null = null;
  private isConnected = false;
  private connectionAttempts = 0;
  private reconnectTimer: NodeJS.Timer | null = null;
  private healthCheckTimer: NodeJS.Timer | null = null;
  private lastError: string | null = null;
  private lastSuccessfulConnection: Date | null = null;
  private workerStatus: TemporalHealth["workerStatus"] = "stopped";
  private isShuttingDown = false;

  private readonly config: {
    enabled: boolean;
    address: string;
    namespace: string;
    taskQueue: string;
    maxConnectionAttempts: number;
    reconnectInterval: number;
    connectionTimeout: number;
    gracefulShutdownTimeout: number;
    healthCheckInterval: number;
  };

  constructor(private readonly configService: ConfigService) {
    // Load configuration with defaults
    this.config = {
      enabled: this.configService.get("TEMPORAL_ENABLED", "true") === "true",
      address: `${this.configService.get("TEMPORAL_HOST", "localhost")}:${this.configService.get("TEMPORAL_PORT", "7233")}`,
      namespace: this.configService.get("TEMPORAL_NAMESPACE", "default"),
      taskQueue: this.configService.get(
        "TEMPORAL_TASK_QUEUE",
        "resilience-lab",
      ),
      maxConnectionAttempts: -1, // Infinite retries
      reconnectInterval: 30000, // 30 seconds
      connectionTimeout: 10000, // 10 seconds
      gracefulShutdownTimeout: 10000, // 10 seconds
      healthCheckInterval: 60000, // 60 seconds
    };

    this.logger.log("Temporal service initialized with config:", {
      address: this.config.address,
      namespace: this.config.namespace,
      taskQueue: this.config.taskQueue,
      enabled: this.config.enabled,
    });
  }

  async onModuleInit() {
    if (!this.config.enabled) {
      this.logger.warn("🚫 Temporal is disabled in configuration");
      return;
    }

    this.logger.log("🔄 Initializing Temporal service...");

    // Start connection in background
    this.initializeConnectionAsync().catch((error) => {
      this.logger.error("Initial Temporal connection failed:", error.message);
    });

    // Setup periodic health checks
    this.setupHealthCheck();
  }

  async onModuleDestroy() {
    this.logger.log("🔌 Shutting down Temporal service...");
    this.isShuttingDown = true;
    await this.disconnect();
  }

  private async initializeConnectionAsync(): Promise<void> {
    if (this.isShuttingDown) {
      return;
    }

    try {
      this.connectionAttempts++;
      this.logger.debug(
        `🔌 Attempting Temporal connection (attempt ${this.connectionAttempts}) to ${this.config.address}`,
      );

      // Create native connection for worker
      this.nativeConnection = await this.createNativeConnectionWithTimeout();

      // Create client connection
      this.connection = await this.createClientConnectionWithTimeout();

      // Create client
      this.client = new Client({
        connection: this.connection,
        namespace: this.config.namespace,
      });

      // Test the connection
      await this.testConnection();

      this.isConnected = true;
      this.lastSuccessfulConnection = new Date();
      this.lastError = null;
      this.connectionAttempts = 0; // Reset on successful connection

      this.logger.log(
        `✅ Temporal connected successfully to ${this.config.address}`,
      );

      // Start worker after successful connection
      await this.startWorker();
    } catch (error) {
      this.handleConnectionError(error);
    }
  }

  private async createNativeConnectionWithTimeout(): Promise<NativeConnection> {
    return Promise.race([
      NativeConnection.connect({
        address: this.config.address,
      }),
      new Promise<never>((_, reject) => {
        setTimeout(
          () => reject(new Error("Native connection timeout")),
          this.config.connectionTimeout,
        );
      }),
    ]);
  }

  private async createClientConnectionWithTimeout(): Promise<Connection> {
    return Promise.race([
      Connection.connect({
        address: this.config.address,
      }),
      new Promise<never>((_, reject) => {
        setTimeout(
          () => reject(new Error("Client connection timeout")),
          this.config.connectionTimeout,
        );
      }),
    ]);
  }

  private async testConnection(): Promise<void> {
    if (!this.client) {
      throw new Error("Client not initialized");
    }

    // Try to list workflows to test connection
    await this.client.workflow.list({
      query: 'WorkflowType="TestConnection"',
      pageSize: 1,
    });
  }

  private handleConnectionError(error: any): void {
    this.isConnected = false;
    this.lastError = error.message || "Unknown error";
    this.workerStatus = "error";

    this.logger.error(
      `❌ Temporal connection failed (attempt ${this.connectionAttempts}): ${this.lastError}`,
    );

    // Clean up failed connections
    this.cleanupConnections();

    // Schedule reconnection if not shutting down
    if (
      !this.isShuttingDown &&
      (this.config.maxConnectionAttempts === -1 ||
        this.connectionAttempts < this.config.maxConnectionAttempts)
    ) {
      this.scheduleReconnection();
    } else if (
      this.config.maxConnectionAttempts > 0 &&
      this.connectionAttempts >= this.config.maxConnectionAttempts
    ) {
      this.logger.error(
        `Maximum connection attempts (${this.config.maxConnectionAttempts}) reached. Giving up.`,
      );
    }
  }

  private cleanupConnections(): void {
    if (this.worker) {
      this.worker.shutdown();
      this.worker = null;
    }
    if (this.nativeConnection) {
      this.nativeConnection.close().catch(() => {});
      this.nativeConnection = null;
    }
    if (this.connection) {
      this.connection.close().catch(() => {});
      this.connection = null;
    }
    this.client = null;
  }

  private scheduleReconnection(): void {
    if (this.reconnectTimer || this.isShuttingDown) {
      return;
    }

    this.logger.log(
      `⏰ Scheduling Temporal reconnection in ${this.config.reconnectInterval / 1000}s`,
    );

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.isShuttingDown) {
        this.initializeConnectionAsync().catch((error) => {
          this.logger.debug("Reconnection attempt failed:", error.message);
        });
      }
    }, this.config.reconnectInterval);
  }

  private async startWorker(): Promise<void> {
    if (!this.nativeConnection || !this.isConnected || this.isShuttingDown) {
      this.logger.warn("Cannot start worker: no connection or shutting down");
      return;
    }

    try {
      this.workerStatus = "starting";
      this.logger.log("🔨 Starting Temporal worker...");

      // Import activities dynamically
      const activities = await import("../activities");

      this.worker = await Worker.create({
        connection: this.nativeConnection,
        namespace: this.config.namespace,
        taskQueue: this.config.taskQueue,
        workflowsPath: require.resolve("../workflows"),
        activities,
        maxConcurrentActivityTaskExecutions: 10,
        maxConcurrentWorkflowTaskExecutions: 10,
        reuseV8Context: true,
        debugMode: process.env.NODE_ENV === "development",
      });

      // Start worker in background
      const workerRun = this.worker.run();

      workerRun.catch((error) => {
        if (!this.isShuttingDown) {
          this.logger.error("Worker execution failed:", error);
          this.workerStatus = "error";
          this.scheduleReconnection();
        }
      });

      this.workerStatus = "running";
      this.logger.log(
        `✅ Temporal worker started on task queue: ${this.config.taskQueue}`,
      );
    } catch (error) {
      this.workerStatus = "error";
      this.logger.error("Failed to start Temporal worker:", error);

      // Don't throw to allow the service to continue
      // Schedule reconnection to try again
      if (!this.isShuttingDown) {
        this.scheduleReconnection();
      }
    }
  }

  private setupHealthCheck(): void {
    this.healthCheckTimer = setInterval(() => {
      if (!this.isShuttingDown) {
        this.performHealthCheck().catch((error) => {
          this.logger.debug("Health check failed:", error.message);
        });
      }
    }, this.config.healthCheckInterval);
  }

  private async performHealthCheck(): Promise<void> {
    if (!this.isConnected || !this.client || this.isShuttingDown) {
      return;
    }

    try {
      await this.testConnection();
      this.logger.debug("✅ Temporal health check passed");
    } catch (error) {
      this.logger.warn("❌ Temporal health check failed:", error.message);
      this.isConnected = false;
      this.lastError = error.message;

      if (!this.isShuttingDown) {
        // Trigger reconnection
        this.cleanupConnections();
        this.scheduleReconnection();
      }
    }
  }

  // ===== PUBLIC METHODS =====

  async startWorkflow(
    workflowType: string,
    args: any[],
    options: any = {},
  ): Promise<any> {
    if (!this.isConnected || !this.client) {
      throw new Error("Temporal service unavailable - not connected");
    }

    try {
      const handle = await this.client.workflow.start(workflowType, {
        args,
        taskQueue: this.config.taskQueue,
        workflowId: options.workflowId || `${workflowType}-${Date.now()}`,
        ...options,
      });

      this.logger.log(
        `🚀 Started workflow: ${workflowType} (${handle.workflowId})`,
      );
      return handle;
    } catch (error) {
      this.logger.error(`Failed to start workflow ${workflowType}:`, error);
      throw error;
    }
  }

  async startOrderWorkflow(workflowId: string, input: any): Promise<any> {
    // The workflow name must match the export name in workflows/index.ts
    return this.startWorkflow("OrderWorkflow", [input], { workflowId });
  }

  async getWorkflowHandle(workflowId: string): Promise<any> {
    if (!this.isConnected || !this.client) {
      throw new Error("Temporal service unavailable");
    }

    return this.client.workflow.getHandle(workflowId);
  }

  async getWorkflowStatus(workflowId: string): Promise<any> {
    try {
      const handle = await this.getWorkflowHandle(workflowId);
      const description = await handle.describe();

      return {
        status: description.status.name,
        workflowId: description.workflowId,
        runId: description.runId,
        startTime: description.startTime,
        closeTime: description.closeTime,
        executionTime: description.executionTime,
        historyLength: description.historyLength,
        memo: description.memo,
        searchAttributes: description.searchAttributes,
      };
    } catch (error) {
      this.logger.error(
        `Failed to get workflow status for ${workflowId}:`,
        error,
      );
      throw error;
    }
  }

  async cancelWorkflow(workflowId: string): Promise<void> {
    const handle = await this.getWorkflowHandle(workflowId);
    await handle.cancel();
    this.logger.log(`Workflow ${workflowId} cancelled`);
  }

  async terminateWorkflow(workflowId: string, reason?: string): Promise<void> {
    const handle = await this.getWorkflowHandle(workflowId);
    await handle.terminate(reason);
    this.logger.log(`Workflow ${workflowId} terminated`);
  }

  async queryWorkflow(
    workflowId: string,
    queryType: string,
    ...args: any[]
  ): Promise<any> {
    const handle = await this.getWorkflowHandle(workflowId);
    return handle.query(queryType, ...args);
  }

  async signalWorkflow(
    workflowId: string,
    signalName: string,
    ...args: any[]
  ): Promise<void> {
    const handle = await this.getWorkflowHandle(workflowId);
    await handle.signal(signalName, ...args);
    this.logger.log(`Signal '${signalName}' sent to workflow ${workflowId}`);
  }

  async listWorkflows(query?: string): Promise<any[]> {
    if (!this.isConnected || !this.client) {
      this.logger.warn("Cannot list workflows: Temporal not connected");
      return [];
    }

    try {
      const workflows: any[] = [];
      const iterable = this.client.workflow.list({
        query: query || "",
        pageSize: 100,
      });

      for await (const workflow of iterable) {
        workflows.push({
          workflowId: workflow.workflowId,
          runId: workflow.runId,
          status: workflow.status?.name,
          startTime: workflow.startTime,
          closeTime: workflow.closeTime,
          executionTime: workflow.executionTime,
          type: workflow.type,
          taskQueue: workflow.taskQueue,
        });
      }

      return workflows;
    } catch (error) {
      this.logger.error("Failed to list workflows:", error);
      return [];
    }
  }

  async getWorkflowResult(workflowId: string): Promise<any> {
    const handle = await this.getWorkflowHandle(workflowId);
    return handle.result();
  }

  async forceReconnect(): Promise<void> {
    this.logger.log("🔄 Force reconnection requested");

    // Cancel any pending reconnection
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer as unknown as number);
      this.reconnectTimer = null;
    }

    // Disconnect and cleanup
    await this.disconnect();

    // Reset state
    this.connectionAttempts = 0;
    this.lastError = null;
    this.isShuttingDown = false;

    // Reconnect
    await this.initializeConnectionAsync();
  }

  async disconnect(): Promise<void> {
    this.logger.log("🔌 Disconnecting from Temporal...");

    // Clear timers
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer as unknown as number);
      this.reconnectTimer = null;
    }

    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer as unknown as number);
      this.healthCheckTimer = null;
    }

    // Shutdown worker gracefully
    if (this.worker) {
      try {
        this.logger.log("Shutting down Temporal worker...");
        await Promise.race([
          this.worker.shutdown(),
          new Promise((_, reject) =>
            setTimeout(
              () => reject(new Error("Worker shutdown timeout")),
              this.config.gracefulShutdownTimeout,
            ),
          ),
        ]);
        this.workerStatus = "stopped";
        this.logger.log("✅ Temporal worker shut down gracefully");
      } catch (error) {
        this.logger.warn("Worker shutdown timeout or error:", error.message);
      }
      this.worker = null;
    }

    // Close connections
    this.cleanupConnections();

    this.isConnected = false;
    this.workerStatus = "stopped";
  }

  // ===== HEALTH AND STATUS =====

  getHealth(): TemporalHealth {
    return {
      connected: this.isConnected,
      connectionAttempts: this.connectionAttempts,
      lastError: this.lastError,
      lastSuccessfulConnection: this.lastSuccessfulConnection,
      workerStatus: this.workerStatus,
      taskQueue: this.config.taskQueue,
    };
  }

  isAvailable(): boolean {
    return (
      this.isConnected &&
      this.client !== null &&
      this.workerStatus === "running"
    );
  }

  getClient(): Client | null {
    return this.client;
  }

  getConnectionInfo(): any {
    return {
      address: this.config.address,
      namespace: this.config.namespace,
      taskQueue: this.config.taskQueue,
      enabled: this.config.enabled,
      connected: this.isConnected,
      connectionAttempts: this.connectionAttempts,
      workerStatus: this.workerStatus,
      lastError: this.lastError,
      lastSuccessfulConnection: this.lastSuccessfulConnection,
    };
  }
}
