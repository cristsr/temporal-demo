import {
  Controller,
  Post,
  Body,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";

@ApiTags("activities")
@Controller("activities")
export class ActivityController {
  private readonly logger = new Logger(ActivityController.name);

  @Post("payment")
  @ApiOperation({ summary: "Process payment activity" })
  async processPayment(@Body() body: { orderId: string; amount: number }) {
    try {
      // Simular procesamiento de pago con probabilidad de fallo para chaos testing
      const failureProbability = 0.15; // 15% de probabilidad de fallo
      const success = Math.random() > failureProbability;

      // Simular latencia de procesamiento
      const processingTime = Math.random() * 3000 + 500; // 500ms - 3.5s
      await new Promise((resolve) => setTimeout(resolve, processingTime));

      if (!success) {
        throw new HttpException(
          {
            status: HttpStatus.BAD_REQUEST,
            error: "Payment processing failed",
            code: "PAYMENT_FAILED",
            details: "Simulated payment gateway error for chaos testing",
          },
          HttpStatus.BAD_REQUEST,
        );
      }

      return {
        success: true,
        message: "Payment processed successfully",
        transactionId: `pay-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        orderId: body.orderId,
        amount: body.amount,
        processedAt: new Date().toISOString(),
        processingTime: Math.round(processingTime),
      };
    } catch (error) {
      this.logger.error("Payment processing error:", error);

      if (error instanceof HttpException) {
        throw error;
      }

      throw new HttpException(
        {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          error: `Payment processing failed: ${error.message}`,
          code: "PAYMENT_PROCESSING_ERROR",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post("inventory")
  @ApiOperation({ summary: "Reserve inventory activity" })
  async reserveInventory(@Body() body: { orderId: string; items: any[] }) {
    try {
      // Simular reserva de inventario con probabilidad de fallo
      const failureProbability = 0.1; // 10% de probabilidad de fallo
      const processingTime = Math.random() * 2000 + 300; // 300ms - 2.3s

      await new Promise((resolve) => setTimeout(resolve, processingTime));

      // Simular falta de stock para algunos items
      const unavailableItems = body.items.filter(() => Math.random() < 0.05); // 5% chance per item

      if (unavailableItems.length > 0) {
        throw new HttpException(
          {
            status: HttpStatus.CONFLICT,
            error: "Insufficient inventory",
            code: "INSUFFICIENT_STOCK",
            unavailableItems: unavailableItems.map(
              (item) => item.productId || "unknown",
            ),
          },
          HttpStatus.CONFLICT,
        );
      }

      const success = Math.random() > failureProbability;
      if (!success) {
        throw new HttpException(
          {
            status: HttpStatus.SERVICE_UNAVAILABLE,
            error: "Inventory service temporarily unavailable",
            code: "INVENTORY_SERVICE_ERROR",
          },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }

      return {
        success: true,
        message: "Inventory reserved successfully",
        reservationId: `inv-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        orderId: body.orderId,
        items: body.items || [],
        reservedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(), // 30 minutes
        processingTime: Math.round(processingTime),
      };
    } catch (error) {
      this.logger.error("Inventory reservation error:", error);

      if (error instanceof HttpException) {
        throw error;
      }

      throw new HttpException(
        {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          error: `Inventory reservation failed: ${error.message}`,
          code: "INVENTORY_RESERVATION_ERROR",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
  @Post("shipping")
  @ApiOperation({ summary: "Process shipping activity" })
  async processShipping(
    @Body() body: { orderId: string; address: any; method?: string },
  ) {
    try {
      const failureProbability = 0.08; // 8% de probabilidad de fallo
      const processingTime = Math.random() * 4000 + 1000; // 1s - 5s

      await new Promise((resolve) => setTimeout(resolve, processingTime));

      const success = Math.random() > failureProbability;
      if (!success) {
        throw new HttpException(
          {
            status: HttpStatus.BAD_GATEWAY,
            error: "Shipping carrier service unavailable",
            code: "SHIPPING_SERVICE_ERROR",
          },
          HttpStatus.BAD_GATEWAY,
        );
      }

      const carriers = ["FedEx", "UPS", "DHL", "USPS"];
      const selectedCarrier =
        carriers[Math.floor(Math.random() * carriers.length)];
      const estimatedDays = Math.floor(Math.random() * 5) + 1; // 1-5 days

      return {
        success: true,
        message: "Shipping arranged successfully",
        trackingNumber: `${selectedCarrier.toUpperCase()}-${Date.now()}-${Math.random().toString(36).substr(2, 6).toUpperCase()}`,
        orderId: body.orderId,
        carrier: selectedCarrier,
        shippingMethod: body.method || "standard",
        estimatedDelivery: new Date(
          Date.now() + estimatedDays * 24 * 60 * 60 * 1000,
        ).toISOString(),
        shippedAt: new Date().toISOString(),
        processingTime: Math.round(processingTime),
      };
    } catch (error) {
      this.logger.error("Shipping processing error:", error);

      if (error instanceof HttpException) {
        throw error;
      }

      throw new HttpException(
        {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          error: `Shipping processing failed: ${error.message}`,
          code: "SHIPPING_PROCESSING_ERROR",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post("confirmation")
  @ApiOperation({ summary: "Confirm order activity" })
  async confirmOrder(
    @Body() body: { orderId: string; paymentResult: any; inventoryResult: any },
  ) {
    try {
      const failureProbability = 0.05; // 5% de probabilidad de fallo
      const processingTime = Math.random() * 1500 + 500; // 500ms - 2s

      await new Promise((resolve) => setTimeout(resolve, processingTime));

      const success = Math.random() > failureProbability;
      if (!success) {
        throw new HttpException(
          {
            status: HttpStatus.INTERNAL_SERVER_ERROR,
            error: "Order confirmation service error",
            code: "CONFIRMATION_SERVICE_ERROR",
          },
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }

      return {
        success: true,
        message: "Order confirmed successfully",
        confirmationId: `conf-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        orderId: body.orderId,
        paymentConfirmed: !!body.paymentResult,
        inventoryConfirmed: !!body.inventoryResult,
        confirmedAt: new Date().toISOString(),
        processingTime: Math.round(processingTime),
      };
    } catch (error) {
      this.logger.error("Order confirmation error:", error);

      if (error instanceof HttpException) {
        throw error;
      }

      throw new HttpException(
        {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          error: `Order confirmation failed: ${error.message}`,
          code: "CONFIRMATION_PROCESSING_ERROR",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post("refund")
  @ApiOperation({ summary: "Process refund activity" })
  async processRefund(
    @Body() body: { orderId: string; amount: number; reason?: string },
  ) {
    try {
      const failureProbability = 0.03; // 3% de probabilidad de fallo
      const processingTime = Math.random() * 2500 + 1000; // 1s - 3.5s

      await new Promise((resolve) => setTimeout(resolve, processingTime));

      const success = Math.random() > failureProbability;
      if (!success) {
        throw new HttpException(
          {
            status: HttpStatus.BAD_GATEWAY,
            error: "Refund processing service unavailable",
            code: "REFUND_SERVICE_ERROR",
          },
          HttpStatus.BAD_GATEWAY,
        );
      }

      return {
        success: true,
        message: "Refund processed successfully",
        refundId: `ref-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        orderId: body.orderId,
        amount: body.amount,
        reason: body.reason || "Order cancellation",
        processedAt: new Date().toISOString(),
        processingTime: Math.round(processingTime),
        estimatedCreditDays: Math.floor(Math.random() * 5) + 3, // 3-7 business days
      };
    } catch (error) {
      this.logger.error("Refund processing error:", error);

      if (error instanceof HttpException) {
        throw error;
      }

      throw new HttpException(
        {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          error: `Refund processing failed: ${error.message}`,
          code: "REFUND_PROCESSING_ERROR",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post("notification")
  @ApiOperation({ summary: "Send notification activity" })
  async sendNotification(
    @Body()
    body: {
      orderId: string;
      type: string;
      recipient: string;
      data?: any;
    },
  ) {
    try {
      const failureProbability = 0.02; // 2% de probabilidad de fallo
      const processingTime = Math.random() * 1000 + 200; // 200ms - 1.2s

      await new Promise((resolve) => setTimeout(resolve, processingTime));

      const success = Math.random() > failureProbability;
      if (!success) {
        throw new HttpException(
          {
            status: HttpStatus.SERVICE_UNAVAILABLE,
            error: "Notification service temporarily unavailable",
            code: "NOTIFICATION_SERVICE_ERROR",
          },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }

      const notificationChannels = ["email", "sms", "push"];
      const selectedChannel =
        notificationChannels[
          Math.floor(Math.random() * notificationChannels.length)
        ];

      return {
        success: true,
        message: "Notification sent successfully",
        notificationId: `notif-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
        orderId: body.orderId,
        type: body.type,
        recipient: body.recipient,
        channel: selectedChannel,
        sentAt: new Date().toISOString(),
        processingTime: Math.round(processingTime),
        deliveryStatus: "sent",
      };
    } catch (error) {
      this.logger.error("Notification sending error:", error);

      if (error instanceof HttpException) {
        throw error;
      }

      throw new HttpException(
        {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          error: `Notification sending failed: ${error.message}`,
          code: "NOTIFICATION_SENDING_ERROR",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post("chaos/failure")
  @ApiOperation({ summary: "Simulate activity failure for chaos testing" })
  async simulateFailure(
    @Body()
    body: {
      activityType: string;
      failureType?: string;
      delay?: number;
    },
  ) {
    try {
      const delay = body.delay || Math.random() * 2000 + 500;
      await new Promise((resolve) => setTimeout(resolve, delay));

      const failureTypes = [
        "timeout",
        "service_unavailable",
        "network_error",
        "rate_limit",
        "internal_error",
      ];

      const failureType =
        body.failureType ||
        failureTypes[Math.floor(Math.random() * failureTypes.length)];

      // Simular diferentes tipos de fallos
      switch (failureType) {
        case "timeout":
          throw new HttpException(
            {
              status: HttpStatus.REQUEST_TIMEOUT,
              error: "Activity operation timed out",
              code: "ACTIVITY_TIMEOUT",
            },
            HttpStatus.REQUEST_TIMEOUT,
          );

        case "service_unavailable":
          throw new HttpException(
            {
              status: HttpStatus.SERVICE_UNAVAILABLE,
              error: `${body.activityType} service is temporarily unavailable`,
              code: "SERVICE_UNAVAILABLE",
            },
            HttpStatus.SERVICE_UNAVAILABLE,
          );

        case "rate_limit":
          throw new HttpException(
            {
              status: HttpStatus.TOO_MANY_REQUESTS,
              error: "Rate limit exceeded for activity service",
              code: "RATE_LIMIT_EXCEEDED",
            },
            HttpStatus.TOO_MANY_REQUESTS,
          );

        case "network_error":
          throw new HttpException(
            {
              status: HttpStatus.BAD_GATEWAY,
              error: "Network error connecting to activity service",
              code: "NETWORK_ERROR",
            },
            HttpStatus.BAD_GATEWAY,
          );

        default:
          throw new HttpException(
            {
              status: HttpStatus.INTERNAL_SERVER_ERROR,
              error: "Internal activity service error",
              code: "INTERNAL_ERROR",
            },
            HttpStatus.INTERNAL_SERVER_ERROR,
          );
      }
    } catch (error) {
      this.logger.error(
        `Chaos failure simulation for ${body.activityType}:`,
        error,
      );
      throw error;
    }
  }
}
