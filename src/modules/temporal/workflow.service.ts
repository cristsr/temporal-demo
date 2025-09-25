import { Injectable, Logger } from "@nestjs/common";
import { TemporalService } from "./temporal.service";
import { v4 as uuidv4 } from "uuid";
import { WorkflowExecutionStatusName } from "@temporalio/client";

export interface OrderWorkflowInput {
  orderId: number;
  customerId: number;
  items: Array<{
    productId: number;
    quantity: number;
    unitPrice: number;
  }>;
  totalAmount: number;
  shippingAddress?: string;
  metadata?: Record<string, any>;
}

export interface OrderWorkflowResult {
  orderId: number;
  status: "completed" | "failed" | "cancelled";
  paymentId?: string;
  shippingId?: string;
  completedAt?: Date;
  failureReason?: string;
  compensationSteps?: string[];
}

export interface WorkflowExecutionInfo {
  workflowId: string;
  runId: string;
  status: string;
  startTime?: Date;
  closeTime?: Date;
  result?: any;
  error?: string;
}

@Injectable()
export class WorkflowService {
  private readonly logger = new Logger(WorkflowService.name);

  constructor(private readonly temporalService: TemporalService) {}

  /**
   * Start order processing workflow
   */
  async startOrderProcessing(
    orderData: OrderWorkflowInput,
    options?: {
      workflowId?: string;
      priority?: "high" | "normal" | "low";
      timeout?: string;
    },
  ): Promise<{ workflowId: string; runId: string }> {
    const workflowId =
      options?.workflowId || `order-${orderData.orderId}-${uuidv4()}`;

    try {
      // Determine task queue based on priority
      const taskQueue = this.getTaskQueueByPriority(
        options?.priority || "normal",
      );

      const workflowStarted = await this.temporalService.startWorkflow(
        "orderProcessingWorkflow",
        workflowId,
        [orderData],
        {
          taskQueue,
          workflowExecutionTimeout: options?.timeout || "1h",
          workflowRunTimeout: "30m",
          workflowTaskTimeout: "1m",
        },
      );

      // Handle case where Temporal is not available
      if (!workflowStarted) {
        this.logger.warn(`Temporal not available, order ${orderData.orderId} processed without workflow`);
        return { workflowId, runId: `local-${uuidv4()}` };
      }

      const handle = await this.temporalService.getWorkflowHandle(workflowId);
      if (!handle) {
        this.logger.warn(`Cannot get workflow handle for ${workflowId}, Temporal not available`);
        return { workflowId, runId: `local-${uuidv4()}` };
      }

      const description = await handle.describe();

      this.logger.log(
        `Order processing workflow started: ${workflowId} for order ${orderData.orderId}`,
      );

      return {
        workflowId,
        runId: description.runId,
      };
    } catch (error) {
      this.logger.error(
        `Failed to start order processing workflow for order ${orderData.orderId}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * Get order workflow status
   */
  async getOrderWorkflowStatus(
    workflowId: string,
  ): Promise<WorkflowExecutionInfo> {
    try {
      const status = await this.temporalService.getWorkflowStatus(workflowId);

      if (!status) {
        this.logger.warn(`Cannot get workflow status for ${workflowId}: Temporal client not available`);
        return {
          workflowId,
          runId: 'unknown',
          status: 'UNKNOWN',
          error: 'Temporal client not available'
        };
      }

      let result: any = null;
      let error: string | undefined = undefined;

      // Try to get result if workflow is completed
      if (status.status.name === "COMPLETED") {
        try {
          result = await this.temporalService.getWorkflowResult(workflowId);
        } catch (err) {
          this.logger.warn(
            `Could not get result for completed workflow ${workflowId}:`,
            err.message,
          );
        }
      } else if (
        status.status?.name === "FAILED" ||
        status.status?.name === "TERMINATED"
      ) {
        error = `Workflow ${status.status.name}`;
      }

      return {
        workflowId: status.workflowId,
        runId: status.runId,
        status: status.status.name,
        startTime: status.startTime,
        closeTime: status.closeTime,
        result,
        error,
      };
    } catch (error) {
      this.logger.error(
        `Failed to get workflow status for ${workflowId}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * Cancel order processing
   */
  async cancelOrderProcessing(
    workflowId: string,
    reason: string = "Cancelled by user",
  ): Promise<void> {
    try {
      // Send cancellation signal to workflow first
      await this.temporalService.signalWorkflow(workflowId, "cancelOrder", [
        reason,
      ]);

      this.logger.log(
        `Sent cancellation signal to workflow ${workflowId}: ${reason}`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to cancel order processing workflow ${workflowId}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * Update order shipping address
   */
  async updateShippingAddress(
    workflowId: string,
    newAddress: string,
  ): Promise<void> {
    try {
      await this.temporalService.signalWorkflow(
        workflowId,
        "updateShippingAddress",
        [newAddress],
      );

      this.logger.log(`Updated shipping address for workflow ${workflowId}`);
    } catch (error) {
      this.logger.error(
        `Failed to update shipping address for workflow ${workflowId}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * Get current order state from workflow
   */
  async getOrderState(workflowId: string): Promise<any> {
    try {
      const state = await this.temporalService.queryWorkflow(
        workflowId,
        "getOrderState",
      );

      return state;
    } catch (error) {
      this.logger.error(
        `Failed to get order state for workflow ${workflowId}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * Get workflow execution history
   */
  async getOrderWorkflowHistory(workflowId: string) {
    try {
      const history = await this.temporalService.getWorkflowHistory(workflowId);

      // Process history to extract meaningful events
      const processedHistory = history.map((event) => ({
        eventId: event.eventId,
        eventTime: event.eventTime,
        eventType: event.eventType,
        taskId: event.taskId,
      }));

      return processedHistory;
    } catch (error) {
      this.logger.error(
        `Failed to get workflow history for ${workflowId}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * List all order workflows
   */
  async listOrderWorkflows(options?: {
    status?: string;
    orderId?: number;
    customerId?: number;
    pageSize?: number;
  }) {
    try {
      let query = 'WorkflowType="orderProcessingWorkflow"';

      if (options?.status) {
        query += ` AND ExecutionStatus="${options.status}"`;
      }

      if (options?.orderId) {
        query += ` AND WorkflowId LIKE "order-${options.orderId}-%"`;
      }

      const workflows = await this.temporalService.listWorkflows({
        query,
        pageSize: options?.pageSize,
      });

      return workflows.map((workflow) => ({
        workflowId: workflow.workflowId,
        runId: workflow.runId,
        status: workflow.status,
        startTime: workflow.startTime,
        closeTime: workflow.closeTime,
        orderId: this.extractOrderIdFromWorkflowId(workflow.workflowId),
      }));
    } catch (error) {
      this.logger.error("Failed to list order workflows:", error);
      throw error;
    }
  }

  /**
   * Retry failed workflow from last checkpoint
   */
  async retryFailedOrder(
    originalWorkflowId: string,
    orderData: OrderWorkflowInput,
  ): Promise<{ workflowId: string; runId: string }> {
    try {
      // Create new workflow ID for retry
      const retryWorkflowId = `${originalWorkflowId}-retry-${Date.now()}`;

      const result = await this.startOrderProcessing(orderData, {
        workflowId: retryWorkflowId,
        priority: "high", // Retries get higher priority
      });

      this.logger.log(
        `Retry workflow started: ${retryWorkflowId} (original: ${originalWorkflowId})`,
      );

      return result;
    } catch (error) {
      this.logger.error(
        `Failed to retry workflow ${originalWorkflowId}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * Get workflow metrics and statistics
   */
  async getWorkflowMetrics(options?: {
    timeRange?: { start: Date; end: Date };
    status?: string;
  }) {
    try {
      const workflows = await this.listOrderWorkflows({
        status: options?.status,
      });

      const metrics = {
        total: workflows.length,
        completed: workflows.filter((w) => w.status === "COMPLETED").length,
        failed: workflows.filter((w) => w.status === "FAILED").length,
        running: workflows.filter((w) => w.status === "RUNNING").length,
        cancelled: workflows.filter((w) => w.status === "CANCELLED").length,
        averageExecutionTime: 0,
        successRate: 0,
      };

      // Calculate success rate
      if (metrics.total > 0) {
        metrics.successRate = metrics.completed / metrics.total;
      }

      // Calculate average execution time for completed workflows
      const completedWithTime = workflows.filter(
        (w) => w.status === "COMPLETED" && w.startTime && w.closeTime,
      );

      if (completedWithTime.length > 0) {
        const totalTime = completedWithTime.reduce((sum, w) => {
          const duration =
            new Date(w.closeTime!).getTime() - new Date(w.startTime!).getTime();
          return sum + duration;
        }, 0);
        metrics.averageExecutionTime = totalTime / completedWithTime.length;
      }

      return metrics;
    } catch (error) {
      this.logger.error("Failed to get workflow metrics:", error);
      throw error;
    }
  }

  /**
   * Batch process multiple orders
   */
  async batchProcessOrders(
    orders: OrderWorkflowInput[],
    options?: {
      concurrency?: number;
      priority?: "high" | "normal" | "low";
    },
  ): Promise<Array<{ workflowId: string; runId: string; orderId: number }>> {
    const concurrency = options?.concurrency || 5;
    const results: Array<{
      workflowId: string;
      runId: string;
      orderId: number;
    }> = [];

    // Process orders in batches
    for (let i = 0; i < orders.length; i += concurrency) {
      const batch = orders.slice(i, i + concurrency);

      const batchPromises = batch.map(async (order) => {
        try {
          const result = await this.startOrderProcessing(order, {
            priority: options?.priority,
          });
          return { ...result, orderId: order.orderId };
        } catch (error) {
          this.logger.error(
            `Failed to start workflow for order ${order.orderId}:`,
            error,
          );
          throw error;
        }
      });

      const batchResults = await Promise.all(batchPromises);
      results.push(...batchResults);

      this.logger.log(
        `Processed batch ${Math.floor(i / concurrency) + 1} (${batch.length} orders)`,
      );
    }

    return results;
  }

  /**
   * Get task queue based on priority
   */
  private getTaskQueueByPriority(priority: "high" | "normal" | "low"): string {
    switch (priority) {
      case "high":
        return "ecommerce-high-priority-queue";
      case "low":
        return "ecommerce-low-priority-queue";
      default:
        return "ecommerce-task-queue";
    }
  }

  /**
   * Extract order ID from workflow ID
   */
  private extractOrderIdFromWorkflowId(workflowId: string): number | null {
    const match = workflowId.match(/order-(\d+)-/);
    return match ? parseInt(match[1], 10) : null;
  }
}
