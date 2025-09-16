// src/services/workflow-state.service.ts
import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { WorkflowStateEntity } from "../entities/postgres/workflow-state.entity";
import { EventEmitter2 } from "@nestjs/event-emitter";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";

export interface WorkflowSnapshot {
  workflowId: string;
  state: any;
  checkpointData: any;
  timestamp: Date;
}

export interface WorkflowQueueItem {
  workflowId: string;
  type: string;
  payload: any;
  priority: number;
  retryCount: number;
  scheduledAt?: Date;
}

@Injectable()
export class WorkflowStateService implements OnModuleInit {
  private readonly logger = new Logger(WorkflowStateService.name);
  private redis: Redis | null = null;
  private readonly localCache = new Map<string, WorkflowStateEntity>();
  private readonly maxCacheSize = 1000;
  private readonly queue: WorkflowQueueItem[] = [];

  constructor(
    @InjectRepository(WorkflowStateEntity)
    private readonly workflowStateRepo: Repository<WorkflowStateEntity>,
    private readonly configService: ConfigService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async onModuleInit() {
    await this.initializeRedis();
    this.setupEventListeners();
  }

  private async initializeRedis() {
    try {
      this.redis = new Redis({
        host: this.configService.get("REDIS_HOST"),
        port: this.configService.get("REDIS_PORT"),
        retryStrategy: (times) => Math.min(times * 50, 2000),
        maxRetriesPerRequest: 3,
      });

      this.redis.on("error", (err) => {
        this.logger.error("Redis error in WorkflowStateService:", err);
      });

      this.redis.on("connect", () => {
        this.logger.log("WorkflowStateService Redis connected");
      });

      // Subscribe to workflow events
      await this.subscribeToWorkflowEvents();
    } catch (error) {
      this.logger.error("Failed to initialize Redis:", error);
    }
  }

  private async subscribeToWorkflowEvents() {
    if (!this.redis) return;

    const subscriber = this.redis.duplicate();

    subscriber.on("message", async (channel, message) => {
      try {
        const data = JSON.parse(message);
        await this.handleWorkflowEvent(channel, data);
      } catch (error) {
        this.logger.error("Error handling workflow event:", error);
      }
    });

    await subscriber.subscribe(
      "workflow:created",
      "workflow:updated",
      "workflow:completed",
      "workflow:failed",
    );
  }

  private setupEventListeners() {
    // Listen for workflow state changes
    this.eventEmitter.on("workflow.state.changed", async (data) => {
      await this.saveState(data.workflowId, data.state, data.source);
    });

    // Listen for recovery requests
    this.eventEmitter.on("workflow.recovery.requested", async (workflowId) => {
      await this.recoverWorkflow(workflowId);
    });
  }

  async saveState(
    workflowId: string,
    state: any,
    source: string = "unknown",
  ): Promise<void> {
    try {
      // Save to all storage layers in parallel
      const savePromises = [];

      // 1. Save to PostgreSQL
      savePromises.push(this.saveToPostgres(workflowId, state, source));

      // 2. Save to Redis
      if (this.redis) {
        savePromises.push(this.saveToRedis(workflowId, state));
      }

      // 3. Update local cache
      this.updateLocalCache(workflowId, state, source);

      await Promise.allSettled(savePromises);

      // Emit event for successful save
      this.eventEmitter.emit("workflow.state.saved", {
        workflowId,
        source,
        timestamp: new Date(),
      });
    } catch (error) {
      this.logger.error(
        `Failed to save workflow state for ${workflowId}:`,
        error,
      );
      throw error;
    }
  }

  private async saveToPostgres(
    workflowId: string,
    state: any,
    source: string,
  ): Promise<void> {
    try {
      const existingState = await this.workflowStateRepo.findOne({
        where: { workflowId },
      });

      if (existingState) {
        existingState.state = state;
        existingState.status = state.status || existingState.status;
        existingState.source = source;
        existingState.lastUpdated = new Date();

        if (state.error) {
          existingState.error = state.error;
          existingState.retryCount++;
          existingState.lastRetryAt = new Date();
        }

        if (state.status === "completed") {
          existingState.completedAt = new Date();
        }

        await this.workflowStateRepo.save(existingState);
      } else {
        await this.workflowStateRepo.save({
          workflowId,
          state,
          status: state.status || "pending",
          source,
          orderId: state.orderId,
          customerId: state.customerId,
          amount: state.amount,
          metadata: {
            lastActivity: state.lastActivity,
            checkpointData: state.checkpointData,
          },
        });
      }
    } catch (error) {
      this.logger.error(
        `Failed to save to PostgreSQL for ${workflowId}:`,
        error,
      );
      throw error;
    }
  }

  private async saveToRedis(workflowId: string, state: any): Promise<void> {
    if (!this.redis) return;

    try {
      const key = `workflow:state:${workflowId}`;
      const ttl = 86400; // 24 hours

      await this.redis.setex(
        key,
        ttl,
        JSON.stringify({
          ...state,
          lastUpdated: new Date().toISOString(),
        }),
      );

      // Also save to sorted set for queries
      await this.redis.zadd(
        `workflows:by:status:${state.status || "pending"}`,
        Date.now(),
        workflowId,
      );
    } catch (error) {
      this.logger.error(`Failed to save to Redis for ${workflowId}:`, error);
    }
  }

  private updateLocalCache(workflowId: string, state: any, source: string) {
    const workflowState = {
      workflowId,
      state,
      status: state.status || "pending",
      source,
      lastUpdated: new Date(),
    } as WorkflowStateEntity;

    this.localCache.set(workflowId, workflowState);

    // Evict old entries if cache is full
    if (this.localCache.size > this.maxCacheSize) {
      const oldestKey = this.localCache.keys().next().value;
      this.localCache.delete(oldestKey);
    }
  }

  async getState(workflowId: string): Promise<WorkflowStateEntity | null> {
    // 1. Check local cache first
    const cached = this.localCache.get(workflowId);
    if (cached) {
      return cached;
    }

    // 2. Try Redis
    if (this.redis) {
      try {
        const data = await this.redis.get(`workflow:state:${workflowId}`);
        if (data) {
          const parsed = JSON.parse(data);
          const state = {
            workflowId,
            state: parsed,
            status: parsed.status,
            source: "redis",
            lastUpdated: new Date(parsed.lastUpdated),
          } as WorkflowStateEntity;

          this.updateLocalCache(workflowId, parsed, "redis");
          return state;
        }
      } catch (error) {
        this.logger.debug(`Redis fetch failed for ${workflowId}:`, error);
      }
    }

    // 3. Fallback to PostgreSQL
    try {
      const state = await this.workflowStateRepo.findOne({
        where: { workflowId },
      });

      if (state) {
        this.updateLocalCache(workflowId, state.state, "postgres");
        return state;
      }
    } catch (error) {
      this.logger.error(`PostgreSQL fetch failed for ${workflowId}:`, error);
    }

    return null;
  }

  async recoverWorkflow(workflowId: string): Promise<boolean> {
    this.logger.log(`Attempting to recover workflow ${workflowId}`);

    try {
      const state = await this.getState(workflowId);

      if (!state) {
        this.logger.warn(`No state found for workflow ${workflowId}`);
        return false;
      }

      // Check if workflow needs recovery
      if (state.status === "completed" || state.status === "cancelled") {
        this.logger.log(`Workflow ${workflowId} doesn't need recovery`);
        return false;
      }

      // Add to recovery queue
      this.enqueueWorkflow({
        workflowId,
        type: "recovery",
        payload: state.state,
        priority: 1,
        retryCount: state.retryCount || 0,
      });

      // Emit recovery event
      this.eventEmitter.emit("workflow.recovery.started", {
        workflowId,
        state: state.state,
        source: state.source,
      });

      return true;
    } catch (error) {
      this.logger.error(`Failed to recover workflow ${workflowId}:`, error);
      return false;
    }
  }

  async recoverAllPendingWorkflows(): Promise<number> {
    try {
      const pendingWorkflows = await this.workflowStateRepo.find({
        where: [
          { status: "pending" },
          { status: "running" },
          { status: "failed" },
        ],
        order: { lastUpdated: "ASC" },
      });

      let recoveredCount = 0;
      for (const workflow of pendingWorkflows) {
        const recovered = await this.recoverWorkflow(workflow.workflowId);
        if (recovered) recoveredCount++;
      }

      this.logger.log(`Recovered ${recoveredCount} workflows`);
      return recoveredCount;
    } catch (error) {
      this.logger.error("Failed to recover pending workflows:", error);
      return 0;
    }
  }

  private enqueueWorkflow(item: WorkflowQueueItem) {
    // Add to priority queue
    this.queue.push(item);
    this.queue.sort((a, b) => b.priority - a.priority);

    // Process queue
    this.processQueue();
  }

  private async processQueue() {
    if (this.queue.length === 0) return;

    const item = this.queue.shift();
    if (!item) return;

    try {
      await this.processWorkflowItem(item);
    } catch (error) {
      this.logger.error(
        `Failed to process workflow item ${item.workflowId}:`,
        error,
      );

      // Re-queue with lower priority if retry count is low
      if (item.retryCount < 3) {
        item.retryCount++;
        item.priority = Math.max(0, item.priority - 1);
        this.enqueueWorkflow(item);
      }
    }

    // Process next item if available
    if (this.queue.length > 0) {
      setTimeout(() => this.processQueue(), 100);
    }
  }

  private async processWorkflowItem(item: WorkflowQueueItem) {
    this.logger.log(
      `Processing workflow item: ${item.workflowId}, type: ${item.type}`,
    );

    switch (item.type) {
      case "recovery":
        await this.executeRecovery(item.workflowId, item.payload);
        break;
      case "retry":
        await this.executeRetry(item.workflowId, item.payload);
        break;
      default:
        this.logger.warn(`Unknown workflow item type: ${item.type}`);
    }
  }

  private async executeRecovery(workflowId: string, state: any) {
    // Emit event for recovery execution
    this.eventEmitter.emit("workflow.execute.recovery", {
      workflowId,
      state,
      timestamp: new Date(),
    });
  }

  private async executeRetry(workflowId: string, state: any) {
    // Emit event for retry execution
    this.eventEmitter.emit("workflow.execute.retry", {
      workflowId,
      state,
      timestamp: new Date(),
    });
  }

  private async handleWorkflowEvent(channel: string, data: any) {
    this.logger.debug(`Received workflow event on channel ${channel}:`, data);

    switch (channel) {
      case "workflow:created":
        await this.saveState(data.workflowId, data.state, "event");
        break;
      case "workflow:updated":
        await this.saveState(data.workflowId, data.state, "event");
        break;
      case "workflow:failed":
        await this.handleWorkflowFailure(data.workflowId, data.error);
        break;
      case "workflow:completed":
        await this.handleWorkflowCompletion(data.workflowId, data.result);
        break;
    }
  }

  private async handleWorkflowFailure(workflowId: string, error: string) {
    const state = await this.getState(workflowId);
    if (state) {
      state.state.status = "failed";
      state.state.error = error;
      await this.saveState(workflowId, state.state, "failure_handler");

      // Attempt recovery
      await this.recoverWorkflow(workflowId);
    }
  }

  private async handleWorkflowCompletion(workflowId: string, result: any) {
    const state = await this.getState(workflowId);
    if (state) {
      state.state.status = "completed";
      state.state.result = result;
      state.state.completedAt = new Date();
      await this.saveState(workflowId, state.state, "completion_handler");
    }
  }

  async getWorkflowsByStatus(
    status: string,
    limit: number = 100,
  ): Promise<WorkflowStateEntity[]> {
    // Try Redis first
    if (this.redis) {
      try {
        const workflowIds = await this.redis.zrevrange(
          `workflows:by:status:${status}`,
          0,
          limit - 1,
        );

        const workflows = await Promise.all(
          workflowIds.map((id) => this.getState(id)),
        );

        return workflows.filter((w) => w !== null) as WorkflowStateEntity[];
      } catch (error) {
        this.logger.debug("Redis query failed:", error);
      }
    }

    // Fallback to PostgreSQL
    return this.workflowStateRepo.find({
      where: { status },
      take: limit,
      order: { lastUpdated: "DESC" },
    });
  }

  async createSnapshot(workflowId: string): Promise<WorkflowSnapshot> {
    const state = await this.getState(workflowId);

    if (!state) {
      throw new Error(`Workflow ${workflowId} not found`);
    }

    const snapshot: WorkflowSnapshot = {
      workflowId,
      state: state.state,
      checkpointData: state.metadata?.checkpointData || {},
      timestamp: new Date(),
    };

    // Save snapshot to Redis with longer TTL
    if (this.redis) {
      await this.redis.setex(
        `workflow:snapshot:${workflowId}:${Date.now()}`,
        604800, // 7 days
        JSON.stringify(snapshot),
      );
    }

    return snapshot;
  }

  async getLatestSnapshot(
    workflowId: string,
  ): Promise<WorkflowSnapshot | null> {
    if (!this.redis) return null;

    try {
      const keys = await this.redis.keys(`workflow:snapshot:${workflowId}:*`);
      if (keys.length === 0) return null;

      // Sort keys by timestamp (embedded in key)
      keys.sort((a, b) => {
        const timestampA = parseInt(a.split(":").pop() || "0");
        const timestampB = parseInt(b.split(":").pop() || "0");
        return timestampB - timestampA;
      });

      const latestSnapshot = await this.redis.get(keys[0]);
      return latestSnapshot ? JSON.parse(latestSnapshot) : null;
    } catch (error) {
      this.logger.error("Failed to get snapshot:", error);
      return null;
    }
  }

  getQueueStatus() {
    return {
      queueLength: this.queue.length,
      items: this.queue.slice(0, 10), // First 10 items
      cacheSize: this.localCache.size,
    };
  }
}
