import { Controller, Post, Body, HttpException, HttpStatus } from '@nestjs/common';

@Controller()
export class ActivityController {
  @Post('/payment')
  async processPayment(@Body() body: { orderId: string, amount: number }) {
    try {
      // Simular procesamiento de pago
      // En un caso real, esto conectaría con un servicio de pagos
      const success = Math.random() > 0.3; // 30% de probabilidad de fallo para pruebas

      if (!success) {
        throw new HttpException(
          {
            status: HttpStatus.BAD_REQUEST,
            error: 'Payment processing failed',
          },
          HttpStatus.BAD_REQUEST,
        );
      }

      return {
        success: true,
        message: 'Payment processed successfully',
        transactionId: `pay-${Date.now()}`,
        orderId: body.orderId,
        amount: body.amount
      };
    } catch (error) {
      throw new HttpException(
        {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          error: `Payment processing failed: ${error.message}`,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('/inventory')
  async reserveInventory(@Body() body: { orderId: string, items: any[] }) {
    try {
      // Simular reserva de inventario
      // En un caso real, esto conectaría con un servicio de inventario
      return {
        success: true,
        message: 'Inventory reserved successfully',
        reservationId: `inv-${Date.now()}`,
        orderId: body.orderId,
        items: body.items || []
      };
    } catch (error) {
      throw new HttpException(
        {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          error: `Inventory reservation failed: ${error.message}`,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
