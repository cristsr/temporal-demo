import {Controller, Get} from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';

@Controller()
export class PaymentController {
  private payments = new Map();
  private inventory = new Map();

  @Get('/test/')
  processPayment(orderId: string, amount: number) {
    console.log(`[PAYMENT SERVICE] Processing payment for order ${orderId} with amount $${amount}`);

    // Simulate occasional payment failures (10% chance)
    if (Math.random() < 0.1) {
      throw new Error('Payment gateway error');
    }

    // Create payment record
    const paymentRecord = {
      orderId,
      amount,
      transactionId: `txn-${uuidv4()}`,
      status: 'COMPLETED',
      processedAt: new Date().toISOString()
    };

    // Store in mock database
    this.payments.set(orderId, paymentRecord);

    return paymentRecord;
  }

  reserveInventory(orderId: string, items: any[]) {
    console.log(`[INVENTORY SERVICE] Reserving inventory for order ${orderId} with ${items.length} items`);

    // Simulate occasional inventory issues (5% chance)
    if (Math.random() < 0.05) {
      throw new Error('Inventory service temporarily unavailable');
    }

    // Check if any items are out of stock (20% chance for each item)
    const outOfStockItems = items.filter(() => Math.random() < 0.2);

    if (outOfStockItems.length > 0) {
      throw new Error(`Some items are out of stock: ${JSON.stringify(outOfStockItems)}`);
    }

    // Create inventory reservation record
    const reservationRecord = {
      orderId,
      items,
      reservationId: `rsv-${uuidv4()}`,
      status: 'RESERVED',
      reservedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString() // 30 minutes from now
    };

    // Store in mock database
    this.inventory.set(orderId, reservationRecord);

    return reservationRecord;
  }

  getPaymentStatus(orderId: string) {
    return this.payments.get(orderId) || { status: 'NOT_FOUND' };
  }

  getInventoryStatus(orderId: string) {
    return this.inventory.get(orderId) || { status: 'NOT_FOUND' };
  }

  getServiceStatus() {
    return {
      service: 'Mock Order Processing API',
      status: 'running',
      payments: this.payments.size,
      inventoryReservations: this.inventory.size
    };
  }
}
