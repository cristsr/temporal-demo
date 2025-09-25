import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client, Connection } from '@temporalio/client';
// Duration utilities for Temporal
import { Worker, NativeConnection } from '@temporalio/worker';
import * as activities from '../../activities';

@Injectable()
export class TemporalService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TemporalService.name);
  private client: Client;
  private worker: Worker;
  private connection: Connection;

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    try {
      await this.initializeConnection();
      await this.initializeClient();
      await this.initializeWorker();
    } catch (error) {
      this.logger.warn('Temporal initialization failed - running without Temporal support:', error.message);
    }
  }

  async onModuleDestroy() {
    if (this.worker) {
      await this.worker.shutdown();
      this.logger.log('Temporal worker shut down');
    }
    if (this.connection) {
      await this.connection.close();
      this.logger.log('Temporal connection closed');
    }
  }

  private async initializeConnection() {
    try {
      const host = this.configService.get<string>('TEMPORAL_HOST', 'localhost');
      const port = this.configService.get<number>('TEMPORAL_PORT', 7233);

      // Add retry logic for connection
      let retries = 3;
      let lastError: Error;

      while (retries > 0) {
        try {
          this.connection = await Connection.connect({
            address: `${host}:${port}`,
            connectTimeout: 10000, // 10 seconds timeout
          });

          this.logger.log(`Connected to Temporal server at ${host}:${port}`);
          return;
        } catch (error) {
          lastError = error;
          retries--;
          this.logger.warn(`Failed to connect to Temporal server (${3 - retries}/3):`, error.message);
          if (retries > 0) {
            await new Promise(resolve => setTimeout(resolve, 2000)); // Wait 2 seconds before retry
          }
        }
      }

      throw lastError;
    } catch (error) {
      this.logger.error('Failed to connect to Temporal server after retries:', error);
      throw error;
    }
  }

  private async initializeClient() {
    try {
      this.client = new Client({
        connection: this.connection,
        namespace: 'default',
      });

      this.logger.log('Temporal client initialized');
    } catch (error) {
      this.logger.error('Failed to initialize Temporal client:', error);
      throw error;
    }
  }

  private async initializeWorker() {
    try {
      // Create native connection for worker
      const nativeConnection = await NativeConnection.connect({
        address: `${this.configService.get<string>('TEMPORAL_HOST', 'localhost')}:${this.configService.get<number>('TEMPORAL_PORT', 7233)}`,
      });

      this.worker = await Worker.create({
        connection: nativeConnection,
        namespace: 'default',
        taskQueue: 'ecommerce-task-queue',
        workflowsPath: require.resolve('../../workflows'),
        activities,
        maxConcurrentActivityTaskExecutions: 10,
        maxConcurrentWorkflowTaskExecutions: 10,
      });

      // Start the worker asynchronously
      this.worker.run().catch((error) => {
        this.logger.error('Temporal worker runtime error:', error);
      });
      this.logger.log('Temporal worker started and running');
    } catch (error) {
      this.logger.error('Failed to initialize/start Temporal worker:', error);
      throw error;
    }
  }

  getClient(): Client | null {
    if (!this.client) {
      this.logger.warn('Temporal client not available');
      return null;
    }
    return this.client;
  }

  getWorker(): Worker | null {
    if (!this.worker) {
      this.logger.warn('Temporal worker not available');
      return null;
    }
    return this.worker;
  }

  async startWorkflow<T>(
    workflowType: string,
    workflowId: string,
    args: any[],
    options?: {
      taskQueue?: string;
      workflowIdReusePolicy?: any;
      workflowExecutionTimeout?: string;
      workflowRunTimeout?: string;
      workflowTaskTimeout?: string;
    },
  ): Promise<string | null> {
    if (!this.client) {
      this.logger.warn('Cannot start workflow: Temporal client not available');
      return null;
    }

    try {
      const handle = await this.client.workflow.start(workflowType, {
        args,
        taskQueue: options?.taskQueue || 'ecommerce-task-queue',
        workflowId,
        workflowIdReusePolicy: options?.workflowIdReusePolicy,
        // Timeout configurations can be set here if needed
        // workflowExecutionTimeout: '1d',
        // workflowRunTimeout: '30m',
        // workflowTaskTimeout: '30s',
      });

      this.logger.log(`Started workflow ${workflowType} with ID: ${workflowId}`);
      return handle.workflowId;
    } catch (error) {
      this.logger.error(`Failed to start workflow ${workflowType}:`, error);
      throw error;
    }
  }

  async getWorkflowHandle(workflowId: string) {
    if (!this.client) {
      this.logger.warn('Cannot get workflow handle: Temporal client not available');
      return null;
    }

    try {
      return this.client.workflow.getHandle(workflowId);
    } catch (error) {
      this.logger.error(`Failed to get workflow handle for ${workflowId}:`, error);
      throw error;
    }
  }

  async signalWorkflow(workflowId: string, signalName: string, args?: any[]) {
    try {
      const handle = await this.getWorkflowHandle(workflowId);
      await handle.signal(signalName, ...(args || []));
      this.logger.log(`Sent signal ${signalName} to workflow ${workflowId}`);
    } catch (error) {
      this.logger.error(`Failed to signal workflow ${workflowId}:`, error);
      throw error;
    }
  }

  async queryWorkflow(workflowId: string, queryName: string, args?: any[]) {
    try {
      const handle = await this.getWorkflowHandle(workflowId);
      const result = await handle.query(queryName, ...(args || []));
      this.logger.debug(`Queried workflow ${workflowId} with ${queryName}`);
      return result;
    } catch (error) {
      this.logger.error(`Failed to query workflow ${workflowId}:`, error);
      throw error;
    }
  }

  async terminateWorkflow(workflowId: string, reason?: string) {
    try {
      const handle = await this.getWorkflowHandle(workflowId);
      await handle.terminate(reason);
      this.logger.log(`Terminated workflow ${workflowId}: ${reason || 'No reason provided'}`);
    } catch (error) {
      this.logger.error(`Failed to terminate workflow ${workflowId}:`, error);
      throw error;
    }
  }

  async cancelWorkflow(workflowId: string) {
    try {
      const handle = await this.getWorkflowHandle(workflowId);
      await handle.cancel();
      this.logger.log(`Cancelled workflow ${workflowId}`);
    } catch (error) {
      this.logger.error(`Failed to cancel workflow ${workflowId}:`, error);
      throw error;
    }
  }

  async getWorkflowResult<T>(workflowId: string): Promise<T> {
    try {
      const handle = await this.getWorkflowHandle(workflowId);
      const result = await handle.result();
      this.logger.debug(`Got result for workflow ${workflowId}`);
      return result;
    } catch (error) {
      this.logger.error(`Failed to get result for workflow ${workflowId}:`, error);
      throw error;
    }
  }

  async getWorkflowStatus(workflowId: string) {
    try {
      const handle = await this.getWorkflowHandle(workflowId);
      if (!handle) {
        this.logger.warn(`Cannot get status for workflow ${workflowId}: Temporal client not available`);
        return null;
      }
      const description = await handle.describe();

      return {
        workflowId: description.workflowId,
        runId: description.runId,
        type: description.type,
        status: description.status,
        startTime: description.startTime,
        closeTime: description.closeTime,
        executionTime: description.executionTime,
        historyLength: description.historyLength,
      };
    } catch (error) {
      this.logger.error(`Failed to get status for workflow ${workflowId}:`, error);
      throw error;
    }
  }

  async listWorkflows(options?: {
    query?: string;
    pageSize?: number;
  }) {
    if (!this.client) {
      this.logger.warn('Cannot list workflows: Temporal client not available');
      return [];
    }

    try {
      const workflows = [];
      for await (const workflow of this.client.workflow.list({
        query: options?.query,
        pageSize: options?.pageSize || 100,
      })) {
        workflows.push({
          workflowId: workflow.workflowId,
          runId: workflow.runId,
          type: workflow.type,
          status: workflow.status,
          startTime: workflow.startTime,
          closeTime: workflow.closeTime,
        });
      }
      return workflows;
    } catch (error) {
      this.logger.error('Failed to list workflows:', error);
      throw error;
    }
  }

  async getWorkflowHistory(workflowId: string, runId?: string) {
    try {
      const handle = await this.getWorkflowHandle(workflowId);
      const historyResponse = await handle.fetchHistory();
      const history = [];

      if (historyResponse && historyResponse.events) {
        for (const event of historyResponse.events) {
          history.push({
            eventId: event.eventId,
            eventTime: event.eventTime,
            eventType: event.eventType,
          });
        }
      }

      return history;
    } catch (error) {
      this.logger.error(`Failed to get history for workflow ${workflowId}:`, error);
      throw error;
    }
  }
}