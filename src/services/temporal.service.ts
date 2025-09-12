import { Injectable, OnModuleInit } from '@nestjs/common';
import { Client } from '@temporalio/client';
import {NativeConnection, Worker} from '@temporalio/worker';
import * as path from 'path';

@Injectable()
export class TemporalService implements OnModuleInit {
  private client: Client;
  private connection: NativeConnection;
  private worker: Worker;

  async onModuleInit() {
    await this.connectTemporal();
    this.startWorker();
    console.log('Temporal service initialized');
  }

  private async connectTemporal() {
    this.connection = await NativeConnection.connect({
      address: 'localhost:7233',
    });

    this.client = new Client({
      connection: this.connection,
      namespace: 'default',
    });
    console.log('Connected to Temporal server');
  }

  private async startWorker() {
    try {
      this.worker = await Worker.create({
        workflowsPath: path.join(__dirname, '../workflows'),
        activities: require('../activities'),
        taskQueue: 'order-queue',
        connection: this.connection,
      });

      // Iniciar el worker
      await this.worker.run();
      console.log('Worker started and listening on queue: order-queue');
    } catch (error) {
      console.error('Error starting worker:', error);
      throw error;
    }
  }

  async startOrderWorkflow(workflowId: string, input: any) {
    const handle = await this.client.workflow.start('orderWorkflow', {
      taskQueue: 'order-queue',
      workflowId,
      args: [input],
    });

    console.log(`Workflow started with ID: ${workflowId}`);
    return handle;
  }

  async getWorkflowStatus(workflowId: string) {
    try {
      const handle = this.client.workflow.getHandle(workflowId);
      const description = await handle.describe();

      if (description.status.name === 'COMPLETED') {
        const result = await handle.result();
        return { status: description.status.name, result };
      }

      return {
        status: description.status.name,
        runId: description.runId,
        startTime: description.startTime,
        executionTime: description.executionTime
      };
    } catch (error) {
      console.error(`Error getting workflow status for ${workflowId}:`, error);
      throw error;
    }
  }

  async cancelWorkflow(workflowId: string) {
    try {
      const handle = this.client.workflow.getHandle(workflowId);

      const { cancelOrder } = require('../workflows');

      // Enviar la señal utilizando la referencia, no el string
      await handle.signal(cancelOrder);


      // await handle.signal('cancelOrder');
      console.log(`Cancellation signal sent to workflow: ${workflowId}`);
      return true;
    } catch (error) {
      console.error(`Error cancelling workflow ${workflowId}:`, error);
      throw error;
    }
  }
}
