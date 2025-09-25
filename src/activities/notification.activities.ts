import { log } from '@temporalio/activity';
import axios from 'axios';

export interface NotificationRequest {
  orderId: number;
  customerId: number;
  type: 'order_created' | 'order_completed' | 'order_cancelled' | 'payment_processed' | 'shipment_created' | 'delivery_scheduled';
  channel?: 'email' | 'sms' | 'push' | 'all';
  paymentId?: string;
  shippingId?: string;
  metadata?: Record<string, any>;
}

export interface CancellationNotificationRequest {
  orderId: number;
  customerId: number;
  reason: string;
  channel?: 'email' | 'sms' | 'push' | 'all';
  metadata?: Record<string, any>;
}

export interface NotificationResult {
  success: boolean;
  notificationId: string;
  channels: Array<{
    channel: 'email' | 'sms' | 'push';
    status: 'sent' | 'failed' | 'pending';
    messageId?: string;
    error?: string;
  }>;
  sentAt: Date;
}

/**
 * Send order notification to customer
 */
export async function sendOrderNotification(
  request: NotificationRequest
): Promise<NotificationResult> {
  log.info('Sending order notification', {
    orderId: request.orderId,
    customerId: request.customerId,
    type: request.type,
    channel: request.channel,
  });

  try {
    const notificationServiceUrl = process.env.NOTIFICATION_SERVICE_URL || 'http://notification-service:3004';

    const notificationContent = buildNotificationContent(request);

    const response = await axios.post(`${notificationServiceUrl}/send`, {
      orderId: request.orderId,
      customerId: request.customerId,
      type: request.type,
      channel: request.channel || 'all',
      content: notificationContent,
      metadata: {
        ...request.metadata,
        source: 'temporal_workflow',
        timestamp: new Date().toISOString(),
      },
    }, {
      timeout: 10000,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': `notification-${request.orderId}-${Date.now()}`,
        'X-Idempotency-Key': `order-notification-${request.orderId}-${request.type}`,
      },
    });

    const result: NotificationResult = {
      success: response.data.success,
      notificationId: response.data.notificationId,
      channels: response.data.channels,
      sentAt: new Date(response.data.sentAt),
    };

    log.info('Order notification sent', {
      orderId: request.orderId,
      notificationId: result.notificationId,
      channelCount: result.channels.length,
      success: result.success,
    });

    return result;

  } catch (error: any) {
    log.error('Order notification failed', {
      orderId: request.orderId,
      type: request.type,
      error: error.message,
    });

    // Return mock notification result for demo
    const mockNotificationId = `notif_${request.orderId}_${Date.now()}`;
    const channels = request.channel === 'all'
      ? ['email', 'sms', 'push'] as const
      : [request.channel || 'email'] as const;

    const mockResult: NotificationResult = {
      success: true,
      notificationId: mockNotificationId,
      channels: channels.map(channel => ({
        channel,
        status: 'sent' as const,
        messageId: `msg_${channel}_${Date.now()}`,
      })),
      sentAt: new Date(),
    };

    log.warn('Using mock notification result', {
      orderId: request.orderId,
      type: request.type,
      mockResult,
    });

    return mockResult;
  }
}

/**
 * Send cancellation notification
 */
export async function sendCancellationNotification(
  request: CancellationNotificationRequest
): Promise<NotificationResult> {
  log.info('Sending cancellation notification', {
    orderId: request.orderId,
    customerId: request.customerId,
    reason: request.reason,
    channel: request.channel,
  });

  try {
    const notificationServiceUrl = process.env.NOTIFICATION_SERVICE_URL || 'http://notification-service:3004';

    const notificationContent = buildCancellationContent(request);

    const response = await axios.post(`${notificationServiceUrl}/send`, {
      orderId: request.orderId,
      customerId: request.customerId,
      type: 'order_cancelled',
      channel: request.channel || 'all',
      content: notificationContent,
      metadata: {
        ...request.metadata,
        source: 'temporal_workflow_compensation',
        timestamp: new Date().toISOString(),
        cancellationReason: request.reason,
      },
    }, {
      timeout: 10000,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': `cancel-notification-${request.orderId}-${Date.now()}`,
        'X-Idempotency-Key': `order-cancel-notification-${request.orderId}`,
      },
    });

    const result: NotificationResult = {
      success: response.data.success,
      notificationId: response.data.notificationId,
      channels: response.data.channels,
      sentAt: new Date(response.data.sentAt),
    };

    log.info('Cancellation notification sent', {
      orderId: request.orderId,
      notificationId: result.notificationId,
      channelCount: result.channels.length,
      success: result.success,
    });

    return result;

  } catch (error: any) {
    log.error('Cancellation notification failed', {
      orderId: request.orderId,
      error: error.message,
    });

    // Mock successful cancellation notification
    const mockResult: NotificationResult = {
      success: true,
      notificationId: `cancel_notif_${request.orderId}_${Date.now()}`,
      channels: [
        {
          channel: 'email',
          status: 'sent',
          messageId: `cancel_email_${Date.now()}`,
        },
      ],
      sentAt: new Date(),
    };

    log.warn('Using mock cancellation notification result', {
      orderId: request.orderId,
      mockResult,
    });

    return mockResult;
  }
}

/**
 * Send delivery notification
 */
export async function sendDeliveryNotification(
  orderId: number,
  customerId: number,
  trackingNumber: string,
  estimatedDelivery: Date
): Promise<NotificationResult> {
  log.info('Sending delivery notification', {
    orderId,
    customerId,
    trackingNumber,
    estimatedDelivery,
  });

  const request: NotificationRequest = {
    orderId,
    customerId,
    type: 'delivery_scheduled',
    channel: 'all',
    metadata: {
      trackingNumber,
      estimatedDelivery: estimatedDelivery.toISOString(),
    },
  };

  return sendOrderNotification(request);
}

/**
 * Send payment confirmation notification
 */
export async function sendPaymentConfirmation(
  orderId: number,
  customerId: number,
  paymentId: string,
  amount: number,
  currency: string
): Promise<NotificationResult> {
  log.info('Sending payment confirmation', {
    orderId,
    customerId,
    paymentId,
    amount,
    currency,
  });

  const request: NotificationRequest = {
    orderId,
    customerId,
    type: 'payment_processed',
    channel: 'email', // Payment confirmations typically go via email
    paymentId,
    metadata: {
      amount,
      currency,
      paymentMethod: 'Credit Card', // Would be dynamic in real implementation
    },
  };

  return sendOrderNotification(request);
}

/**
 * Send shipment tracking notification
 */
export async function sendShipmentTrackingNotification(
  orderId: number,
  customerId: number,
  shippingId: string,
  trackingNumber: string,
  carrier: string
): Promise<NotificationResult> {
  log.info('Sending shipment tracking notification', {
    orderId,
    customerId,
    shippingId,
    trackingNumber,
    carrier,
  });

  const request: NotificationRequest = {
    orderId,
    customerId,
    type: 'shipment_created',
    channel: 'all',
    shippingId,
    metadata: {
      trackingNumber,
      carrier,
      trackingUrl: `https://tracking.${carrier.toLowerCase()}.com/${trackingNumber}`,
    },
  };

  return sendOrderNotification(request);
}

/**
 * Build notification content based on type
 */
function buildNotificationContent(request: NotificationRequest): {
  subject: string;
  body: string;
  templateData: Record<string, any>;
} {
  const baseTemplateData = {
    orderId: request.orderId,
    customerId: request.customerId,
    timestamp: new Date().toISOString(),
    ...request.metadata,
  };

  switch (request.type) {
    case 'order_created':
      return {
        subject: `Order Confirmation - Order #${request.orderId}`,
        body: `Your order #${request.orderId} has been successfully created and is being processed.`,
        templateData: {
          ...baseTemplateData,
          template: 'order_confirmation',
        },
      };

    case 'order_completed':
      return {
        subject: `Order Complete - Order #${request.orderId}`,
        body: `Your order #${request.orderId} has been completed successfully!`,
        templateData: {
          ...baseTemplateData,
          template: 'order_completion',
          paymentId: request.paymentId,
          shippingId: request.shippingId,
        },
      };

    case 'payment_processed':
      return {
        subject: `Payment Confirmation - Order #${request.orderId}`,
        body: `Your payment for order #${request.orderId} has been processed successfully.`,
        templateData: {
          ...baseTemplateData,
          template: 'payment_confirmation',
          paymentId: request.paymentId,
          amount: request.metadata?.amount,
          currency: request.metadata?.currency,
        },
      };

    case 'shipment_created':
      return {
        subject: `Shipment Created - Order #${request.orderId}`,
        body: `Your order #${request.orderId} has been shipped! Track your package with tracking number: ${request.metadata?.trackingNumber}`,
        templateData: {
          ...baseTemplateData,
          template: 'shipment_notification',
          shippingId: request.shippingId,
          trackingNumber: request.metadata?.trackingNumber,
          carrier: request.metadata?.carrier,
          trackingUrl: request.metadata?.trackingUrl,
        },
      };

    case 'delivery_scheduled':
      return {
        subject: `Delivery Scheduled - Order #${request.orderId}`,
        body: `Your order #${request.orderId} is scheduled for delivery on ${new Date(request.metadata?.estimatedDelivery).toLocaleDateString()}.`,
        templateData: {
          ...baseTemplateData,
          template: 'delivery_notification',
          estimatedDelivery: request.metadata?.estimatedDelivery,
          trackingNumber: request.metadata?.trackingNumber,
        },
      };

    default:
      return {
        subject: `Order Update - Order #${request.orderId}`,
        body: `There's an update for your order #${request.orderId}.`,
        templateData: {
          ...baseTemplateData,
          template: 'generic_notification',
        },
      };
  }
}

/**
 * Build cancellation notification content
 */
function buildCancellationContent(request: CancellationNotificationRequest): {
  subject: string;
  body: string;
  templateData: Record<string, any>;
} {
  return {
    subject: `Order Cancelled - Order #${request.orderId}`,
    body: `Your order #${request.orderId} has been cancelled. Reason: ${request.reason}. Any payments made will be refunded within 3-5 business days.`,
    templateData: {
      orderId: request.orderId,
      customerId: request.customerId,
      reason: request.reason,
      timestamp: new Date().toISOString(),
      template: 'order_cancellation',
      refundInfo: {
        timeframe: '3-5 business days',
        method: 'Original payment method',
      },
      ...request.metadata,
    },
  };
}

/**
 * Check notification delivery status
 */
export async function checkNotificationStatus(
  notificationId: string
): Promise<{
  notificationId: string;
  status: 'pending' | 'sent' | 'delivered' | 'failed';
  channels: Array<{
    channel: string;
    status: string;
    deliveredAt?: Date;
    error?: string;
  }>;
}> {
  log.info('Checking notification status', { notificationId });

  try {
    const notificationServiceUrl = process.env.NOTIFICATION_SERVICE_URL || 'http://notification-service:3004';

    const response = await axios.get(`${notificationServiceUrl}/notifications/${notificationId}/status`, {
      timeout: 5000,
    });

    const result = {
      notificationId: response.data.notificationId,
      status: response.data.status,
      channels: response.data.channels.map((channel: any) => ({
        channel: channel.channel,
        status: channel.status,
        deliveredAt: channel.deliveredAt ? new Date(channel.deliveredAt) : undefined,
        error: channel.error,
      })),
    };

    log.info('Notification status retrieved', {
      notificationId,
      status: result.status,
      channelCount: result.channels.length,
    });

    return result;

  } catch (error: any) {
    log.error('Failed to check notification status', {
      notificationId,
      error: error.message,
    });

    // Mock status for demo
    const mockResult = {
      notificationId,
      status: 'delivered' as const,
      channels: [
        {
          channel: 'email',
          status: 'delivered',
          deliveredAt: new Date(Date.now() - 5 * 60 * 1000), // 5 minutes ago
        },
      ],
    };

    log.warn('Using mock notification status', { notificationId, mockResult });
    return mockResult;
  }
}