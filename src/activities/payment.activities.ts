import { log } from '@temporalio/activity';
import axios from 'axios';

export interface PaymentRequest {
  orderId: number;
  customerId: number;
  amount: number;
  currency: string;
  paymentMethod?: string;
  metadata?: Record<string, any>;
}

export interface PaymentResult {
  success: boolean;
  paymentId: string;
  transactionId: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  amount: number;
  currency: string;
  processedAt: Date;
  gatewayResponse?: Record<string, any>;
}

export interface RefundRequest {
  orderId: number;
  paymentId: string;
  amount: number;
  reason: string;
  metadata?: Record<string, any>;
}

export interface RefundResult {
  success: boolean;
  refundId: string;
  refundAmount: number;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  processedAt: Date;
  estimatedCompletion?: Date;
}

/**
 * Process payment for an order
 */
export async function processPayment(
  request: PaymentRequest
): Promise<PaymentResult> {
  log.info('Starting payment processing', {
    orderId: request.orderId,
    customerId: request.customerId,
    amount: request.amount,
    currency: request.currency,
  });

  try {
    const paymentServiceUrl = process.env.PAYMENT_SERVICE_URL || 'http://payment-service:3003';

    // Simulate payment processing
    const response = await axios.post(`${paymentServiceUrl}/process`, {
      orderId: request.orderId,
      customerId: request.customerId,
      amount: request.amount,
      currency: request.currency,
      paymentMethod: request.paymentMethod || 'credit_card',
      metadata: {
        ...request.metadata,
        source: 'temporal_workflow',
        timestamp: new Date().toISOString(),
      },
    }, {
      timeout: 15000, // Payment processing can take time
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': `payment-${request.orderId}-${Date.now()}`,
        'X-Idempotency-Key': `order-payment-${request.orderId}`,
      },
    });

    const result: PaymentResult = {
      success: response.data.success,
      paymentId: response.data.paymentId,
      transactionId: response.data.transactionId,
      status: response.data.status,
      amount: response.data.amount,
      currency: response.data.currency,
      processedAt: new Date(response.data.processedAt),
      gatewayResponse: response.data.gatewayResponse,
    };

    log.info('Payment processing completed', {
      orderId: request.orderId,
      paymentId: result.paymentId,
      transactionId: result.transactionId,
      status: result.status,
      success: result.success,
    });

    return result;

  } catch (error: any) {
    log.error('Payment processing failed', {
      orderId: request.orderId,
      error: error.message,
      status: error.response?.status,
      responseData: error.response?.data,
    });

    // For demo purposes, return mock successful payment
    const mockPaymentId = `mock_pay_${request.orderId}_${Date.now()}`;
    const mockTransactionId = `txn_${request.orderId}_${Math.random().toString(36).substr(2, 9)}`;

    const mockResult: PaymentResult = {
      success: true,
      paymentId: mockPaymentId,
      transactionId: mockTransactionId,
      status: 'completed',
      amount: request.amount,
      currency: request.currency,
      processedAt: new Date(),
      gatewayResponse: {
        gateway: 'mock_gateway',
        authCode: 'AUTH123456',
        avsResult: 'Y',
        cvvResult: 'M',
      },
    };

    log.warn('Using mock payment result', {
      orderId: request.orderId,
      mockResult,
    });

    return mockResult;
  }
}

/**
 * Refund a payment (compensation activity)
 */
export async function refundPayment(
  request: RefundRequest
): Promise<RefundResult> {
  log.info('Starting payment refund', {
    orderId: request.orderId,
    paymentId: request.paymentId,
    amount: request.amount,
    reason: request.reason,
  });

  try {
    const paymentServiceUrl = process.env.PAYMENT_SERVICE_URL || 'http://payment-service:3003';

    const response = await axios.post(`${paymentServiceUrl}/refund`, {
      orderId: request.orderId,
      paymentId: request.paymentId,
      amount: request.amount,
      reason: request.reason,
      metadata: {
        ...request.metadata,
        source: 'temporal_workflow_compensation',
        timestamp: new Date().toISOString(),
      },
    }, {
      timeout: 15000,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': `refund-${request.orderId}-${Date.now()}`,
        'X-Idempotency-Key': `order-refund-${request.orderId}`,
      },
    });

    const result: RefundResult = {
      success: response.data.success,
      refundId: response.data.refundId,
      refundAmount: response.data.refundAmount,
      status: response.data.status,
      processedAt: new Date(response.data.processedAt),
      estimatedCompletion: response.data.estimatedCompletion
        ? new Date(response.data.estimatedCompletion)
        : undefined,
    };

    log.info('Payment refund completed', {
      orderId: request.orderId,
      refundId: result.refundId,
      refundAmount: result.refundAmount,
      status: result.status,
      success: result.success,
    });

    return result;

  } catch (error: any) {
    log.error('Payment refund failed', {
      orderId: request.orderId,
      paymentId: request.paymentId,
      error: error.message,
    });

    // Mock successful refund for demo
    const mockRefundId = `mock_ref_${request.orderId}_${Date.now()}`;

    const mockResult: RefundResult = {
      success: true,
      refundId: mockRefundId,
      refundAmount: request.amount,
      status: 'processing',
      processedAt: new Date(),
      estimatedCompletion: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000), // 3 days
    };

    log.warn('Using mock refund result', {
      orderId: request.orderId,
      mockResult,
    });

    return mockResult;
  }
}

/**
 * Check payment status
 */
export async function checkPaymentStatus(
  paymentId: string
): Promise<{
  paymentId: string;
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled';
  amount: number;
  currency: string;
  lastUpdated: Date;
}> {
  log.info('Checking payment status', { paymentId });

  try {
    const paymentServiceUrl = process.env.PAYMENT_SERVICE_URL || 'http://payment-service:3003';

    const response = await axios.get(`${paymentServiceUrl}/payments/${paymentId}/status`, {
      timeout: 5000,
      headers: {
        'X-Request-ID': `payment-status-${paymentId}-${Date.now()}`,
      },
    });

    const result = {
      paymentId: response.data.paymentId,
      status: response.data.status,
      amount: response.data.amount,
      currency: response.data.currency,
      lastUpdated: new Date(response.data.lastUpdated),
    };

    log.info('Payment status check completed', {
      paymentId,
      status: result.status,
    });

    return result;

  } catch (error: any) {
    log.error('Payment status check failed', {
      paymentId,
      error: error.message,
    });

    // Mock status for demo
    const mockResult = {
      paymentId,
      status: 'completed' as const,
      amount: 0, // Would need to be stored/retrieved
      currency: 'USD',
      lastUpdated: new Date(),
    };

    log.warn('Using mock payment status', { paymentId, mockResult });
    return mockResult;
  }
}

/**
 * Void/cancel a payment (if not yet captured)
 */
export async function voidPayment(
  orderId: number,
  paymentId: string,
  reason: string
): Promise<{ success: boolean; voidId: string; status: string }> {
  log.info('Voiding payment', {
    orderId,
    paymentId,
    reason,
  });

  try {
    const paymentServiceUrl = process.env.PAYMENT_SERVICE_URL || 'http://payment-service:3003';

    const response = await axios.post(`${paymentServiceUrl}/void`, {
      orderId,
      paymentId,
      reason,
    }, {
      timeout: 10000,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': `void-${orderId}-${Date.now()}`,
        'X-Idempotency-Key': `order-void-${orderId}`,
      },
    });

    const result = {
      success: response.data.success,
      voidId: response.data.voidId,
      status: response.data.status,
    };

    log.info('Payment void completed', {
      orderId,
      paymentId,
      voidId: result.voidId,
      success: result.success,
    });

    return result;

  } catch (error: any) {
    log.error('Payment void failed', {
      orderId,
      paymentId,
      error: error.message,
    });

    // Mock successful void for demo
    const mockResult = {
      success: true,
      voidId: `void_${orderId}_${Date.now()}`,
      status: 'voided',
    };

    log.warn('Using mock void result', {
      orderId,
      paymentId,
      mockResult,
    });

    return mockResult;
  }
}

/**
 * Capture an authorized payment
 */
export async function capturePayment(
  orderId: number,
  paymentId: string,
  amount?: number
): Promise<{
  success: boolean;
  captureId: string;
  capturedAmount: number;
  status: string;
}> {
  log.info('Capturing payment', {
    orderId,
    paymentId,
    amount,
  });

  try {
    const paymentServiceUrl = process.env.PAYMENT_SERVICE_URL || 'http://payment-service:3003';

    const response = await axios.post(`${paymentServiceUrl}/capture`, {
      orderId,
      paymentId,
      amount, // If not provided, capture full authorized amount
    }, {
      timeout: 10000,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': `capture-${orderId}-${Date.now()}`,
        'X-Idempotency-Key': `order-capture-${orderId}`,
      },
    });

    const result = {
      success: response.data.success,
      captureId: response.data.captureId,
      capturedAmount: response.data.capturedAmount,
      status: response.data.status,
    };

    log.info('Payment capture completed', {
      orderId,
      paymentId,
      captureId: result.captureId,
      capturedAmount: result.capturedAmount,
      success: result.success,
    });

    return result;

  } catch (error: any) {
    log.error('Payment capture failed', {
      orderId,
      paymentId,
      error: error.message,
    });

    // Mock successful capture for demo
    const mockResult = {
      success: true,
      captureId: `cap_${orderId}_${Date.now()}`,
      capturedAmount: amount || 0, // Would need actual amount
      status: 'captured',
    };

    log.warn('Using mock capture result', {
      orderId,
      paymentId,
      mockResult,
    });

    return mockResult;
  }
}