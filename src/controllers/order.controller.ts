import { Controller, Post, Get, Param, HttpException, HttpStatus } from '@nestjs/common';
import { TemporalService } from '../services/temporal.service';
import { v4 as uuidv4 } from 'uuid';

@Controller('orders')
export class OrderController {
  constructor(private readonly temporalService: TemporalService) {}

  @Post('/start')
  async startWorkflow() {
    try {
      const orderId = uuidv4();
      const workflowId = `order-${orderId}`;

      await this.temporalService.startOrderWorkflow(workflowId, { orderId });

      return {
        success: true,
        message: 'Workflow started successfully',
        workflowId,
        orderId
      };
    } catch (error) {
      throw new HttpException(
        {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          error: `Failed to start workflow: ${error.message}`,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('/status/:workflowId')
  async getWorkflowStatus(@Param('workflowId') workflowId: string) {
    try {
      const status = await this.temporalService.getWorkflowStatus(workflowId);
      return {
        workflowId,
        status
      };
    } catch (error) {
      throw new HttpException(
        {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          error: `Failed to get workflow status: ${error.message}`,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('/cancel/:workflowId')
  async cancelWorkflow(@Param('workflowId') workflowId: string) {
    try {
      await this.temporalService.cancelWorkflow(workflowId);
      return {
        success: true,
        message: 'Workflow cancellation signal sent',
        workflowId
      };
    } catch (error) {
      throw new HttpException(
        {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          error: `Failed to cancel workflow: ${error.message}`,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
