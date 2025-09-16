// src/controllers/temporal-order.controller.ts
import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Query,
  HttpException,
  HttpStatus,
  Logger,
  UseInterceptors,
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiQuery,
  ApiParam,
} from "@nestjs/swagger";
import { TemporalService } from "../services/temporal.service";
import { CacheInterceptor } from "../interceptors/cache.interceptor";
import { MetricsInterceptor } from "../interceptors/metrics.interceptor";
import { v4 as uuidv4 } from "uuid";

interface OrderWorkflowInput {
  orderId: string;
  customerId: string;
  amount: number;
  items: Array<{ id: string; quantity: number }>;
  address: string;
  failureProbability?: number;
}

interface WorkflowResponse {
  success: boolean;
  message: string;
  data?: any;
  error?: string;
  code?: string;
}

@ApiTags("temporal-orders")
@Controller("temporal/orders")
@UseInterceptors(MetricsInterceptor)
export class TemporalOrderController {
  private readonly logger = new Logger(TemporalOrderController.name);

  constructor(private readonly temporalService: TemporalService) {}

  @Post("start")
  @ApiOperation({ summary: "Start a new order workflow" })
  @ApiResponse({ status: 201, description: "Workflow started successfully" })
  @ApiResponse({ status: 500, description: "Failed to start workflow" })
  async startOrderWorkflow(
    @Body()
    orderData: {
      customerId?: string;
      amount?: number;
      items?: Array<{ id: string; quantity: number }>;
      address?: string;
      failureProbability?: number;
    },
  ): Promise<WorkflowResponse> {
    try {
      // Validate input
      if (orderData.amount && orderData.amount <= 0) {
        throw new HttpException(
          {
            success: false,
            error: "Invalid amount: must be greater than 0",
            code: "INVALID_INPUT",
          },
          HttpStatus.BAD_REQUEST,
        );
      }

      const orderId = uuidv4();
      const workflowId = `order-workflow-${orderId}`;

      const input: OrderWorkflowInput = {
        orderId,
        customerId: orderData.customerId || `customer-${uuidv4()}`,
        amount: orderData.amount || 100,
        items: orderData.items || [{ id: "item1", quantity: 1 }],
        address: orderData.address || "123 Main St, Test City, TC 12345",
        failureProbability: orderData.failureProbability || 15,
      };

      const handle = await this.temporalService.startOrderWorkflow(
        workflowId,
        input,
      );

      this.logger.log(`Started order workflow: ${workflowId}`, {
        orderId,
        customerId: input.customerId,
        amount: input.amount,
      });

      return {
        success: true,
        message: "Order workflow started successfully",
        data: {
          workflowId: handle.workflowId,
          runId: handle.runId,
          orderId,
          input,
          startTime: new Date().toISOString(),
        },
      };
    } catch (error) {
      this.logger.error("Error starting order workflow:", error);

      if (error instanceof HttpException) {
        throw error;
      }

      throw new HttpException(
        {
          success: false,
          error: `Failed to start order workflow: ${error.message}`,
          code: "WORKFLOW_START_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get("status/:workflowId")
  @ApiOperation({ summary: "Get workflow status and details" })
  @ApiParam({ name: "workflowId", description: "Workflow ID to query" })
  @ApiResponse({ status: 200, description: "Workflow status retrieved" })
  @ApiResponse({ status: 404, description: "Workflow not found" })
  async getWorkflowStatus(
    @Param("workflowId") workflowId: string,
  ): Promise<WorkflowResponse> {
    try {
      const status = await this.temporalService.getWorkflowStatus(workflowId);

      return {
        success: true,
        message: "Workflow status retrieved successfully",
        data: status,
      };
    } catch (error) {
      this.logger.error(
        `Error getting workflow status for ${workflowId}:`,
        error,
      );

      if (error.message.includes("not found")) {
        throw new HttpException(
          {
            success: false,
            error: `Workflow ${workflowId} not found`,
            code: "WORKFLOW_NOT_FOUND",
          },
          HttpStatus.NOT_FOUND,
        );
      }

      throw new HttpException(
        {
          success: false,
          error: `Failed to get workflow status: ${error.message}`,
          code: "WORKFLOW_STATUS_ERROR",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get("result/:workflowId")
  @ApiOperation({ summary: "Get workflow execution result" })
  @ApiParam({
    name: "workflowId",
    description: "Workflow ID to get result for",
  })
  async getWorkflowResult(
    @Param("workflowId") workflowId: string,
  ): Promise<WorkflowResponse> {
    try {
      const result = await this.temporalService.getWorkflowResult(workflowId);

      return {
        success: true,
        message: "Workflow result retrieved successfully",
        data: result,
      };
    } catch (error) {
      this.logger.error(
        `Error getting workflow result for ${workflowId}:`,
        error,
      );

      throw new HttpException(
        {
          success: false,
          error: `Failed to get workflow result: ${error.message}`,
          code: "WORKFLOW_RESULT_ERROR",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post("cancel/:workflowId")
  @ApiOperation({ summary: "Cancel a running workflow" })
  @ApiParam({ name: "workflowId", description: "Workflow ID to cancel" })
  async cancelWorkflow(
    @Param("workflowId") workflowId: string,
  ): Promise<WorkflowResponse> {
    try {
      await this.temporalService.cancelWorkflow(workflowId);

      return {
        success: true,
        message: "Workflow cancellation requested successfully",
        data: {
          workflowId,
          cancelledAt: new Date().toISOString(),
        },
      };
    } catch (error) {
      this.logger.error(`Error cancelling workflow ${workflowId}:`, error);

      throw new HttpException(
        {
          success: false,
          error: `Failed to cancel workflow: ${error.message}`,
          code: "WORKFLOW_CANCEL_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post("terminate/:workflowId")
  @ApiOperation({ summary: "Terminate a workflow immediately" })
  @ApiParam({ name: "workflowId", description: "Workflow ID to terminate" })
  async terminateWorkflow(
    @Param("workflowId") workflowId: string,
    @Body() body: { reason?: string },
  ): Promise<WorkflowResponse> {
    try {
      await this.temporalService.terminateWorkflow(
        workflowId,
        body.reason || "Terminated by user request",
      );

      return {
        success: true,
        message: "Workflow terminated successfully",
        data: {
          workflowId,
          terminatedAt: new Date().toISOString(),
          reason: body.reason,
        },
      };
    } catch (error) {
      this.logger.error(`Error terminating workflow ${workflowId}:`, error);

      throw new HttpException(
        {
          success: false,
          error: `Failed to terminate workflow: ${error.message}`,
          code: "WORKFLOW_TERMINATE_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post("signal/:workflowId/:signalName")
  @ApiOperation({ summary: "Send a signal to a workflow" })
  @ApiParam({ name: "workflowId", description: "Workflow ID" })
  @ApiParam({ name: "signalName", description: "Signal name to send" })
  async signalWorkflow(
    @Param("workflowId") workflowId: string,
    @Param("signalName") signalName: string,
    @Body() signalData: any,
  ): Promise<WorkflowResponse> {
    try {
      await this.temporalService.signalWorkflow(
        workflowId,
        signalName,
        signalData,
      );

      return {
        success: true,
        message: `Signal '${signalName}' sent to workflow successfully`,
        data: {
          workflowId,
          signalName,
          signalData,
          sentAt: new Date().toISOString(),
        },
      };
    } catch (error) {
      this.logger.error(
        `Error sending signal to workflow ${workflowId}:`,
        error,
      );

      throw new HttpException(
        {
          success: false,
          error: `Failed to send signal: ${error.message}`,
          code: "SIGNAL_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get("list")
  @ApiOperation({ summary: "List workflows with optional filtering" })
  @ApiQuery({
    name: "query",
    required: false,
    description: "Temporal query string",
  })
  @ApiQuery({
    name: "status",
    required: false,
    description: "Filter by status",
  })
  @ApiQuery({
    name: "limit",
    required: false,
    description: "Max results",
    type: Number,
  })
  async listWorkflows(
    @Query("query") query?: string,
    @Query("status") status?: string,
    @Query("limit") limit?: number,
  ): Promise<WorkflowResponse> {
    try {
      let temporalQuery = query || "";

      if (status) {
        temporalQuery = temporalQuery
          ? `${temporalQuery} AND ExecutionStatus="${status}"`
          : `ExecutionStatus="${status}"`;
      }

      const workflows = await this.temporalService.listWorkflows(temporalQuery);
      const limitedWorkflows = limit ? workflows.slice(0, limit) : workflows;

      return {
        success: true,
        message: "Workflows retrieved successfully",
        data: {
          total: limitedWorkflows.length,
          workflows: limitedWorkflows,
          query: temporalQuery,
        },
      };
    } catch (error) {
      this.logger.error("Error listing workflows:", error);

      throw new HttpException(
        {
          success: false,
          error: `Failed to list workflows: ${error.message}`,
          code: "LIST_WORKFLOWS_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post("batch/start")
  @ApiOperation({ summary: "Start multiple workflows in batch" })
  async startBatchWorkflows(
    @Body()
    config: {
      count: number;
      baseData?: Partial<OrderWorkflowInput>;
      staggerDelay?: number;
      namePrefix?: string;
    },
  ): Promise<WorkflowResponse> {
    try {
      const count = Math.min(Math.max(1, config.count), 100);
      const staggerDelay = config.staggerDelay || 0;
      const namePrefix = config.namePrefix || "batch";
      const results = [];

      for (let i = 0; i < count; i++) {
        const orderId = uuidv4();
        const workflowId = `${namePrefix}-order-${i}-${orderId}`;

        const input: OrderWorkflowInput = {
          orderId,
          customerId:
            config.baseData?.customerId || `customer-${i}-${uuidv4()}`,
          amount:
            config.baseData?.amount || Math.floor(Math.random() * 500) + 50,
          items: config.baseData?.items || [
            { id: `item-${i}`, quantity: Math.floor(Math.random() * 3) + 1 },
          ],
          address: config.baseData?.address || `${i} Batch St, Test City`,
          failureProbability: config.baseData?.failureProbability || 15,
        };

        try {
          const handle = await this.temporalService.startOrderWorkflow(
            workflowId,
            input,
          );

          results.push({
            workflowId: handle.workflowId,
            runId: handle.runId,
            orderId,
            status: "started",
          });

          if (staggerDelay > 0 && i < count - 1) {
            await new Promise((resolve) => setTimeout(resolve, staggerDelay));
          }
        } catch (error) {
          results.push({
            workflowId,
            orderId,
            status: "failed",
            error: error.message,
          });
        }
      }

      const successful = results.filter((r) => r.status === "started").length;
      const failed = results.filter((r) => r.status === "failed").length;

      this.logger.log(
        `Started batch workflows: ${successful}/${count} successful`,
      );

      return {
        success: true,
        message: `Batch workflow execution completed`,
        data: {
          total: count,
          successful,
          failed,
          results,
        },
      };
    } catch (error) {
      this.logger.error("Error starting batch workflows:", error);

      throw new HttpException(
        {
          success: false,
          error: `Failed to start batch workflows: ${error.message}`,
          code: "BATCH_START_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post("chaos/test")
  @ApiOperation({ summary: "Run chaos testing scenarios" })
  async runChaosTest(
    @Body()
    config: {
      scenario:
        | "payment-failures"
        | "inventory-shortages"
        | "shipping-delays"
        | "mixed";
      count: number;
      failureProbability?: number;
      concurrent?: boolean;
    },
  ): Promise<WorkflowResponse> {
    try {
      const count = Math.min(Math.max(1, config.count), 50);
      const concurrent = config.concurrent ?? true;
      const workflows: Promise<any>[] = [];

      for (let i = 0; i < count; i++) {
        let input: OrderWorkflowInput;
        let workflowId: string;

        switch (config.scenario) {
          case "payment-failures":
            workflowId = `chaos-payment-${i}-${Date.now()}`;
            input = this.createPaymentFailureScenario(
              i,
              config.failureProbability || 70,
            );
            break;

          case "inventory-shortages":
            workflowId = `chaos-inventory-${i}-${Date.now()}`;
            input = this.createInventoryShortageScenario(
              i,
              config.failureProbability || 60,
            );
            break;

          case "shipping-delays":
            workflowId = `chaos-shipping-${i}-${Date.now()}`;
            input = this.createShippingDelayScenario(
              i,
              config.failureProbability || 50,
            );
            break;

          case "mixed":
            const scenarios = ["payment", "inventory", "shipping"];
            const selectedScenario = scenarios[i % 3];
            workflowId = `chaos-mixed-${selectedScenario}-${i}-${Date.now()}`;

            if (selectedScenario === "payment") {
              input = this.createPaymentFailureScenario(
                i,
                config.failureProbability || 50,
              );
            } else if (selectedScenario === "inventory") {
              input = this.createInventoryShortageScenario(
                i,
                config.failureProbability || 50,
              );
            } else {
              input = this.createShippingDelayScenario(
                i,
                config.failureProbability || 50,
              );
            }
            break;

          default:
            throw new Error(`Invalid scenario: ${config.scenario}`);
        }

        const workflowPromise = this.temporalService
          .startOrderWorkflow(workflowId, input)
          .then((handle) => ({
            workflowId: handle.workflowId,
            runId: handle.runId,
            scenario: config.scenario,
            status: "started",
          }))
          .catch((error) => ({
            workflowId,
            scenario: config.scenario,
            status: "failed",
            error: error.message,
          }));

        if (concurrent) {
          workflows.push(workflowPromise);
        } else {
          const result = await workflowPromise;
          workflows.push(Promise.resolve(result));

          if (i < count - 1) {
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
        }
      }

      const results = await Promise.all(workflows);
      const successful = results.filter((r) => r.status === "started").length;
      const failed = results.filter((r) => r.status === "failed").length;

      this.logger.log(
        `Chaos test completed: ${config.scenario}, ${successful}/${count} workflows started`,
      );

      return {
        success: true,
        message: `Chaos test '${config.scenario}' completed`,
        data: {
          scenario: config.scenario,
          total: count,
          successful,
          failed,
          concurrent,
          failureProbability: config.failureProbability,
          results,
        },
      };
    } catch (error) {
      this.logger.error("Error running chaos test:", error);

      throw new HttpException(
        {
          success: false,
          error: `Failed to run chaos test: ${error.message}`,
          code: "CHAOS_TEST_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get("metrics")
  @ApiOperation({ summary: "Get workflow execution metrics" })
  async getWorkflowMetrics(): Promise<WorkflowResponse> {
    try {
      const workflows = await this.temporalService.listWorkflows("");

      const metrics = {
        total: workflows.length,
        byStatus: workflows.reduce(
          (acc, w) => {
            acc[w.status || "unknown"] = (acc[w.status || "unknown"] || 0) + 1;
            return acc;
          },
          {} as Record<string, number>,
        ),
        byType: workflows.reduce(
          (acc, w) => {
            acc[w.type || "unknown"] = (acc[w.type || "unknown"] || 0) + 1;
            return acc;
          },
          {} as Record<string, number>,
        ),
        avgExecutionTime: this.calculateAvgExecutionTime(workflows),
      };

      return {
        success: true,
        message: "Workflow metrics retrieved successfully",
        data: metrics,
      };
    } catch (error) {
      this.logger.error("Error getting workflow metrics:", error);

      throw new HttpException(
        {
          success: false,
          error: `Failed to get workflow metrics: ${error.message}`,
          code: "METRICS_ERROR",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  // Helper methods for chaos scenarios
  private createPaymentFailureScenario(
    index: number,
    failureProbability: number,
  ): OrderWorkflowInput {
    return {
      orderId: uuidv4(),
      customerId: `chaos-payment-customer-${index}`,
      amount: 10000 + index * 100, // High amounts to trigger payment failures
      items: [{ id: "expensive-item", quantity: 1 }],
      address: `${index} Payment Failure Lane`,
      failureProbability,
    };
  }

  private createInventoryShortageScenario(
    index: number,
    failureProbability: number,
  ): OrderWorkflowInput {
    return {
      orderId: uuidv4(),
      customerId: `chaos-inventory-customer-${index}`,
      amount: 500,
      items: [
        { id: "item5", quantity: 10 }, // Out of stock item
        { id: "item4", quantity: 20 }, // Limited stock item
      ],
      address: `${index} Inventory Shortage Ave`,
      failureProbability,
    };
  }

  private createShippingDelayScenario(
    index: number,
    failureProbability: number,
  ): OrderWorkflowInput {
    return {
      orderId: uuidv4(),
      customerId: `chaos-shipping-customer-${index}`,
      amount: 750,
      items: [{ id: "fragile-item", quantity: 2 }],
      address: `${index} Remote Island, Very Far Country, 99999`,
      failureProbability,
    };
  }

  private calculateAvgExecutionTime(workflows: any[]): number {
    const completedWorkflows = workflows.filter(
      (w) => w.closeTime && w.startTime && w.status === "COMPLETED",
    );

    if (completedWorkflows.length === 0) return 0;

    const totalTime = completedWorkflows.reduce((sum, w) => {
      const duration =
        new Date(w.closeTime).getTime() - new Date(w.startTime).getTime();
      return sum + duration;
    }, 0);

    return Math.round(totalTime / completedWorkflows.length);
  }
}
