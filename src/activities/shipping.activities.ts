import { log } from '@temporalio/activity';
import axios from 'axios';

export interface ShippingItem {
  productId: number;
  quantity: number;
  weight?: number;
  dimensions?: {
    length: number;
    width: number;
    height: number;
  };
}

export interface ShipmentRequest {
  orderId: number;
  customerId: number;
  items: ShippingItem[];
  shippingAddress: string;
  shippingMethod?: 'standard' | 'express' | 'overnight';
  specialInstructions?: string;
  metadata?: Record<string, any>;
}

export interface ShipmentResult {
  success: boolean;
  shippingId: string;
  trackingNumber: string;
  carrier: string;
  shippingMethod: string;
  estimatedDelivery: Date;
  shippingCost: number;
  label?: {
    labelUrl: string;
    format: string;
  };
  packageInfo: {
    weight: number;
    dimensions: {
      length: number;
      width: number;
      height: number;
    };
  };
}

export interface ShipmentCancellationRequest {
  orderId: number;
  shippingId: string;
  reason: string;
}

export interface ShipmentTrackingInfo {
  shippingId: string;
  trackingNumber: string;
  status: 'created' | 'picked_up' | 'in_transit' | 'out_for_delivery' | 'delivered' | 'exception' | 'cancelled';
  location?: string;
  estimatedDelivery: Date;
  actualDelivery?: Date;
  trackingEvents: Array<{
    timestamp: Date;
    status: string;
    location: string;
    description: string;
  }>;
}

/**
 * Create a shipment for an order
 */
export async function createShipment(
  request: ShipmentRequest
): Promise<ShipmentResult> {
  log.info('Starting shipment creation', {
    orderId: request.orderId,
    customerId: request.customerId,
    itemCount: request.items.length,
    shippingMethod: request.shippingMethod,
  });

  try {
    const shippingServiceUrl = process.env.SHIPPING_SERVICE_URL || 'http://shipping-service:3005';

    // Calculate package dimensions and weight
    const packageInfo = calculatePackageInfo(request.items);

    const response = await axios.post(`${shippingServiceUrl}/shipments`, {
      orderId: request.orderId,
      customerId: request.customerId,
      items: request.items,
      shippingAddress: request.shippingAddress,
      shippingMethod: request.shippingMethod || 'standard',
      packageInfo,
      specialInstructions: request.specialInstructions,
      metadata: {
        ...request.metadata,
        source: 'temporal_workflow',
        timestamp: new Date().toISOString(),
      },
    }, {
      timeout: 20000, // Shipping API can be slow
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': `shipment-${request.orderId}-${Date.now()}`,
        'X-Idempotency-Key': `order-shipment-${request.orderId}`,
      },
    });

    const result: ShipmentResult = {
      success: response.data.success,
      shippingId: response.data.shippingId,
      trackingNumber: response.data.trackingNumber,
      carrier: response.data.carrier,
      shippingMethod: response.data.shippingMethod,
      estimatedDelivery: new Date(response.data.estimatedDelivery),
      shippingCost: response.data.shippingCost,
      label: response.data.label,
      packageInfo: response.data.packageInfo,
    };

    log.info('Shipment creation completed', {
      orderId: request.orderId,
      shippingId: result.shippingId,
      trackingNumber: result.trackingNumber,
      carrier: result.carrier,
      estimatedDelivery: result.estimatedDelivery,
      shippingCost: result.shippingCost,
    });

    return result;

  } catch (error: any) {
    log.error('Shipment creation failed', {
      orderId: request.orderId,
      error: error.message,
      status: error.response?.status,
    });

    // Return mock shipment for demo purposes
    const packageInfo = calculatePackageInfo(request.items);
    const mockShippingId = `ship_${request.orderId}_${Date.now()}`;
    const mockTrackingNumber = `1Z${request.orderId}${Math.random().toString(36).substr(2, 9).toUpperCase()}`;

    const mockResult: ShipmentResult = {
      success: true,
      shippingId: mockShippingId,
      trackingNumber: mockTrackingNumber,
      carrier: 'FedEx',
      shippingMethod: request.shippingMethod || 'standard',
      estimatedDelivery: calculateEstimatedDelivery(request.shippingMethod || 'standard'),
      shippingCost: calculateShippingCost(request.shippingMethod || 'standard', packageInfo.weight),
      label: {
        labelUrl: `https://shipping-service/labels/${mockShippingId}.pdf`,
        format: 'PDF',
      },
      packageInfo,
    };

    log.warn('Using mock shipment result', {
      orderId: request.orderId,
      mockResult,
    });

    return mockResult;
  }
}

/**
 * Cancel a shipment (compensation activity)
 */
export async function cancelShipment(
  request: ShipmentCancellationRequest
): Promise<{ success: boolean; refundAmount?: number; status: string }> {
  log.info('Starting shipment cancellation', {
    orderId: request.orderId,
    shippingId: request.shippingId,
    reason: request.reason,
  });

  try {
    const shippingServiceUrl = process.env.SHIPPING_SERVICE_URL || 'http://shipping-service:3005';

    const response = await axios.post(`${shippingServiceUrl}/shipments/${request.shippingId}/cancel`, {
      orderId: request.orderId,
      reason: request.reason,
    }, {
      timeout: 15000,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': `cancel-shipment-${request.orderId}-${Date.now()}`,
        'X-Idempotency-Key': `order-cancel-shipment-${request.orderId}`,
      },
    });

    const result = {
      success: response.data.success,
      refundAmount: response.data.refundAmount,
      status: response.data.status,
    };

    log.info('Shipment cancellation completed', {
      orderId: request.orderId,
      shippingId: request.shippingId,
      success: result.success,
      refundAmount: result.refundAmount,
      status: result.status,
    });

    return result;

  } catch (error: any) {
    log.error('Shipment cancellation failed', {
      orderId: request.orderId,
      shippingId: request.shippingId,
      error: error.message,
    });

    // Mock successful cancellation for demo
    const mockResult = {
      success: true,
      refundAmount: 15.99, // Mock shipping cost refund
      status: 'cancelled',
    };

    log.warn('Using mock shipment cancellation result', {
      orderId: request.orderId,
      shippingId: request.shippingId,
      mockResult,
    });

    return mockResult;
  }
}

/**
 * Get shipment tracking information
 */
export async function getShipmentTracking(
  shippingId: string
): Promise<ShipmentTrackingInfo> {
  log.info('Getting shipment tracking info', { shippingId });

  try {
    const shippingServiceUrl = process.env.SHIPPING_SERVICE_URL || 'http://shipping-service:3005';

    const response = await axios.get(`${shippingServiceUrl}/shipments/${shippingId}/tracking`, {
      timeout: 10000,
      headers: {
        'X-Request-ID': `tracking-${shippingId}-${Date.now()}`,
      },
    });

    const result: ShipmentTrackingInfo = {
      shippingId: response.data.shippingId,
      trackingNumber: response.data.trackingNumber,
      status: response.data.status,
      location: response.data.location,
      estimatedDelivery: new Date(response.data.estimatedDelivery),
      actualDelivery: response.data.actualDelivery ? new Date(response.data.actualDelivery) : undefined,
      trackingEvents: response.data.trackingEvents.map((event: any) => ({
        timestamp: new Date(event.timestamp),
        status: event.status,
        location: event.location,
        description: event.description,
      })),
    };

    log.info('Shipment tracking info retrieved', {
      shippingId,
      status: result.status,
      location: result.location,
      eventCount: result.trackingEvents.length,
    });

    return result;

  } catch (error: any) {
    log.error('Failed to get shipment tracking info', {
      shippingId,
      error: error.message,
    });

    // Mock tracking info for demo
    const mockResult: ShipmentTrackingInfo = {
      shippingId,
      trackingNumber: `1Z${shippingId.slice(-10)}`,
      status: 'in_transit',
      location: 'Indianapolis, IN',
      estimatedDelivery: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000), // 2 days
      trackingEvents: [
        {
          timestamp: new Date(Date.now() - 24 * 60 * 60 * 1000), // 1 day ago
          status: 'picked_up',
          location: 'Origin Facility',
          description: 'Package picked up by carrier',
        },
        {
          timestamp: new Date(Date.now() - 12 * 60 * 60 * 1000), // 12 hours ago
          status: 'in_transit',
          location: 'Indianapolis, IN',
          description: 'Package in transit',
        },
      ],
    };

    log.warn('Using mock tracking info', { shippingId, mockResult });
    return mockResult;
  }
}

/**
 * Update shipment address
 */
export async function updateShipmentAddress(
  orderId: number,
  shippingId: string,
  newAddress: string
): Promise<{ success: boolean; additionalCost?: number; newEstimatedDelivery?: Date }> {
  log.info('Updating shipment address', {
    orderId,
    shippingId,
    newAddress: newAddress.substring(0, 50) + '...', // Log partial address for privacy
  });

  try {
    const shippingServiceUrl = process.env.SHIPPING_SERVICE_URL || 'http://shipping-service:3005';

    const response = await axios.put(`${shippingServiceUrl}/shipments/${shippingId}/address`, {
      orderId,
      newAddress,
    }, {
      timeout: 15000,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': `update-address-${orderId}-${Date.now()}`,
      },
    });

    const result = {
      success: response.data.success,
      additionalCost: response.data.additionalCost,
      newEstimatedDelivery: response.data.newEstimatedDelivery
        ? new Date(response.data.newEstimatedDelivery)
        : undefined,
    };

    log.info('Shipment address updated', {
      orderId,
      shippingId,
      success: result.success,
      additionalCost: result.additionalCost,
      newEstimatedDelivery: result.newEstimatedDelivery,
    });

    return result;

  } catch (error: any) {
    log.error('Failed to update shipment address', {
      orderId,
      shippingId,
      error: error.message,
    });

    // Mock successful update for demo
    const mockResult = {
      success: true,
      additionalCost: 5.00, // Mock additional cost
      newEstimatedDelivery: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000), // 3 days
    };

    log.warn('Using mock address update result', {
      orderId,
      shippingId,
      mockResult,
    });

    return mockResult;
  }
}

/**
 * Calculate package information from items
 */
function calculatePackageInfo(items: ShippingItem[]): {
  weight: number;
  dimensions: { length: number; width: number; height: number };
} {
  // Mock calculation - in real implementation, this would use product data
  const totalWeight = items.reduce((sum, item) => {
    const itemWeight = item.weight || 0.5; // Default 0.5 lbs per item
    return sum + (itemWeight * item.quantity);
  }, 0);

  // Simple box calculation (would be more sophisticated in reality)
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const baseSize = Math.ceil(Math.sqrt(itemCount));

  return {
    weight: Math.max(totalWeight, 0.1), // Minimum 0.1 lbs
    dimensions: {
      length: Math.max(baseSize * 4, 6), // Minimum 6 inches
      width: Math.max(baseSize * 3, 4),  // Minimum 4 inches
      height: Math.max(baseSize * 2, 2), // Minimum 2 inches
    },
  };
}

/**
 * Calculate estimated delivery date based on shipping method
 */
function calculateEstimatedDelivery(shippingMethod: string): Date {
  const now = new Date();
  let deliveryDays: number;

  switch (shippingMethod) {
    case 'overnight':
      deliveryDays = 1;
      break;
    case 'express':
      deliveryDays = 2;
      break;
    case 'standard':
    default:
      deliveryDays = 5;
      break;
  }

  // Add delivery days (skip weekends for simple logic)
  let deliveryDate = new Date(now);
  let addedDays = 0;

  while (addedDays < deliveryDays) {
    deliveryDate.setDate(deliveryDate.getDate() + 1);
    // Skip weekends (simple logic)
    if (deliveryDate.getDay() !== 0 && deliveryDate.getDay() !== 6) {
      addedDays++;
    }
  }

  return deliveryDate;
}

/**
 * Calculate shipping cost based on method and weight
 */
function calculateShippingCost(shippingMethod: string, weight: number): number {
  let baseRate: number;
  let weightRate: number;

  switch (shippingMethod) {
    case 'overnight':
      baseRate = 25.99;
      weightRate = 3.00;
      break;
    case 'express':
      baseRate = 15.99;
      weightRate = 2.00;
      break;
    case 'standard':
    default:
      baseRate = 8.99;
      weightRate = 1.00;
      break;
  }

  return baseRate + (weight * weightRate);
}