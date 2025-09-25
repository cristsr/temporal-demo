import { log } from '@temporalio/activity';
import axios from 'axios';

export interface InventoryItem {
  productId: number;
  quantity: number;
  unitPrice: number;
}

export interface InventoryValidationRequest {
  orderId: number;
  items: InventoryItem[];
}

export interface InventoryValidationResult {
  isValid: boolean;
  reason?: string;
  availableItems?: Array<{
    productId: number;
    availableQuantity: number;
    requestedQuantity: number;
  }>;
}

export interface InventoryReservationRequest {
  orderId: number;
  items: InventoryItem[];
}

export interface InventoryReservationResult {
  success: boolean;
  reservationIds: number[];
  expiresAt: Date;
}

export interface InventoryReleaseRequest {
  orderId: number;
  reservationIds: number[];
}

/**
 * Validate inventory availability for order items
 */
export async function validateInventory(
  request: InventoryValidationRequest
): Promise<InventoryValidationResult> {
  log.info('Starting inventory validation', {
    orderId: request.orderId,
    itemCount: request.items.length
  });

  try {
    // Simulate call to inventory service
    const inventoryServiceUrl = process.env.INVENTORY_SERVICE_URL || 'http://inventory-service:3002';

    const response = await axios.post(`${inventoryServiceUrl}/validate`, {
      orderId: request.orderId,
      items: request.items,
    }, {
      timeout: 5000,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': `inventory-validation-${request.orderId}-${Date.now()}`,
      },
    });

    const result: InventoryValidationResult = {
      isValid: response.data.isValid,
      reason: response.data.reason,
      availableItems: response.data.availableItems,
    };

    log.info('Inventory validation completed', {
      orderId: request.orderId,
      isValid: result.isValid,
      reason: result.reason,
    });

    return result;

  } catch (error: any) {
    log.error('Inventory validation failed', {
      orderId: request.orderId,
      error: error.message,
      stack: error.stack,
    });

    // Return mock validation for demo purposes
    const mockResult: InventoryValidationResult = {
      isValid: true, // Simulate successful validation
      availableItems: request.items.map(item => ({
        productId: item.productId,
        availableQuantity: item.quantity + 10, // Mock having enough stock
        requestedQuantity: item.quantity,
      })),
    };

    log.warn('Using mock inventory validation result', {
      orderId: request.orderId,
      mockResult,
    });

    return mockResult;
  }
}

/**
 * Reserve inventory for order items
 */
export async function reserveInventory(
  request: InventoryReservationRequest
): Promise<InventoryReservationResult> {
  log.info('Starting inventory reservation', {
    orderId: request.orderId,
    itemCount: request.items.length,
  });

  try {
    const inventoryServiceUrl = process.env.INVENTORY_SERVICE_URL || 'http://inventory-service:3002';

    const response = await axios.post(`${inventoryServiceUrl}/reserve`, {
      orderId: request.orderId,
      items: request.items,
      expirationMinutes: 30, // Reserve for 30 minutes
    }, {
      timeout: 10000,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': `inventory-reservation-${request.orderId}-${Date.now()}`,
      },
    });

    const result: InventoryReservationResult = {
      success: response.data.success,
      reservationIds: response.data.reservationIds,
      expiresAt: new Date(response.data.expiresAt),
    };

    log.info('Inventory reservation completed', {
      orderId: request.orderId,
      success: result.success,
      reservationCount: result.reservationIds.length,
      expiresAt: result.expiresAt,
    });

    return result;

  } catch (error: any) {
    log.error('Inventory reservation failed', {
      orderId: request.orderId,
      error: error.message,
    });

    // Return mock reservation for demo purposes
    const mockReservationIds = request.items.map((_, index) =>
      1000 + request.orderId * 100 + index
    );

    const mockResult: InventoryReservationResult = {
      success: true,
      reservationIds: mockReservationIds,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000), // 30 minutes from now
    };

    log.warn('Using mock inventory reservation result', {
      orderId: request.orderId,
      mockResult,
    });

    return mockResult;
  }
}

/**
 * Release inventory reservations (compensation activity)
 */
export async function releaseInventoryReservation(
  request: InventoryReleaseRequest
): Promise<{ success: boolean; releasedCount: number }> {
  log.info('Starting inventory reservation release', {
    orderId: request.orderId,
    reservationCount: request.reservationIds.length,
  });

  try {
    const inventoryServiceUrl = process.env.INVENTORY_SERVICE_URL || 'http://inventory-service:3002';

    const response = await axios.post(`${inventoryServiceUrl}/release`, {
      orderId: request.orderId,
      reservationIds: request.reservationIds,
    }, {
      timeout: 10000,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': `inventory-release-${request.orderId}-${Date.now()}`,
      },
    });

    const result = {
      success: response.data.success,
      releasedCount: response.data.releasedCount,
    };

    log.info('Inventory reservation release completed', {
      orderId: request.orderId,
      success: result.success,
      releasedCount: result.releasedCount,
    });

    return result;

  } catch (error: any) {
    log.error('Inventory reservation release failed', {
      orderId: request.orderId,
      error: error.message,
    });

    // Mock successful release for demo
    const mockResult = {
      success: true,
      releasedCount: request.reservationIds.length,
    };

    log.warn('Using mock inventory release result', {
      orderId: request.orderId,
      mockResult,
    });

    return mockResult;
  }
}

/**
 * Check inventory reservation status
 */
export async function checkReservationStatus(
  orderId: number,
  reservationIds: number[]
): Promise<{
  reservationId: number;
  status: 'active' | 'expired' | 'confirmed' | 'released';
  expiresAt?: Date;
}[]> {
  log.info('Checking reservation status', {
    orderId,
    reservationCount: reservationIds.length,
  });

  try {
    const inventoryServiceUrl = process.env.INVENTORY_SERVICE_URL || 'http://inventory-service:3002';

    const response = await axios.get(`${inventoryServiceUrl}/reservations/status`, {
      params: {
        orderId,
        reservationIds: reservationIds.join(','),
      },
      timeout: 5000,
    });

    log.info('Reservation status check completed', {
      orderId,
      statusData: response.data,
    });

    return response.data.reservations;

  } catch (error: any) {
    log.error('Reservation status check failed', {
      orderId,
      error: error.message,
    });

    // Return mock status for demo
    const mockStatus = reservationIds.map(id => ({
      reservationId: id,
      status: 'active' as const,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    }));

    log.warn('Using mock reservation status', { orderId, mockStatus });
    return mockStatus;
  }
}

/**
 * Confirm inventory reservations (convert to final allocation)
 */
export async function confirmInventoryReservation(
  orderId: number,
  reservationIds: number[]
): Promise<{ success: boolean; confirmedCount: number }> {
  log.info('Confirming inventory reservations', {
    orderId,
    reservationCount: reservationIds.length,
  });

  try {
    const inventoryServiceUrl = process.env.INVENTORY_SERVICE_URL || 'http://inventory-service:3002';

    const response = await axios.post(`${inventoryServiceUrl}/confirm`, {
      orderId,
      reservationIds,
    }, {
      timeout: 10000,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': `inventory-confirm-${orderId}-${Date.now()}`,
      },
    });

    const result = {
      success: response.data.success,
      confirmedCount: response.data.confirmedCount,
    };

    log.info('Inventory confirmation completed', {
      orderId,
      success: result.success,
      confirmedCount: result.confirmedCount,
    });

    return result;

  } catch (error: any) {
    log.error('Inventory confirmation failed', {
      orderId,
      error: error.message,
    });

    // Mock successful confirmation for demo
    const mockResult = {
      success: true,
      confirmedCount: reservationIds.length,
    };

    log.warn('Using mock inventory confirmation result', {
      orderId,
      mockResult,
    });

    return mockResult;
  }
}