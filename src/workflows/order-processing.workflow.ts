import {
  defineSignal,
  defineQuery,
  setHandler,
  condition,
  sleep,
  proxyActivities,
  ApplicationFailure,
  workflowInfo,
  log,
} from '@temporalio/workflow';

import type * as activities from '../activities';

// Signal definitions
export const cancelOrderSignal = defineSignal<[string]>('cancelOrder');
export const updateShippingAddressSignal = defineSignal<[string]>('updateShippingAddress');

// Query definitions
export const getOrderStateQuery = defineQuery<OrderState>('getOrderState');

// Workflow input/output types
export interface OrderWorkflowInput {
  orderId: number;
  customerId: number;
  items: Array<{
    productId: number;
    quantity: number;
    unitPrice: number;
  }>;
  totalAmount: number;
  shippingAddress?: string;
  metadata?: Record<string, any>;
}

export interface OrderState {
  orderId: number;
  status: OrderStatus;
  currentStep: string;
  paymentId?: string;
  shippingId?: string;
  inventoryReservations: number[];
  compensationSteps: string[];
  cancelRequested: boolean;
  cancelReason?: string;
  error?: string;
  startTime: Date;
  completedAt?: Date;
  steps: {
    inventoryValidation: { status: StepStatus; timestamp?: Date; error?: string };
    inventoryReservation: { status: StepStatus; timestamp?: Date; error?: string };
    paymentProcessing: { status: StepStatus; timestamp?: Date; error?: string };
    shipmentCreation: { status: StepStatus; timestamp?: Date; error?: string };
    notificationSent: { status: StepStatus; timestamp?: Date; error?: string };
  };
}

export enum OrderStatus {
  PENDING = 'pending',
  INVENTORY_VALIDATING = 'inventory_validating',
  INVENTORY_RESERVED = 'inventory_reserved',
  PAYMENT_PROCESSING = 'payment_processing',
  PAYMENT_COMPLETED = 'payment_completed',
  CREATING_SHIPMENT = 'creating_shipment',
  READY_TO_SHIP = 'ready_to_ship',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
  COMPENSATING = 'compensating',
}

export enum StepStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  COMPLETED = 'completed',
  FAILED = 'failed',
  COMPENSATED = 'compensated',
  SKIPPED = 'skipped',
}

// Configure activity options with retry and timeout policies
const {
  validateInventory,
  reserveInventory,
  processPayment,
  createShipment,
  sendOrderNotification,
  // Compensation activities
  releaseInventoryReservation,
  refundPayment,
  cancelShipment,
  sendCancellationNotification,
} = proxyActivities<typeof activities>({
  startToCloseTimeout: '30s',
  retry: {
    initialInterval: '1s',
    backoffCoefficient: 2,
    maximumInterval: '30s',
    maximumAttempts: 3,
  },
});

/**
 * Order Processing Workflow with Saga Pattern
 *
 * This workflow implements a saga orchestration pattern for e-commerce order processing.
 * It handles the complete order lifecycle with compensation logic for failure scenarios.
 */
export async function orderProcessingWorkflow(
  input: OrderWorkflowInput
): Promise<OrderState> {
  const { workflowId } = workflowInfo();

  // Initialize order state
  const orderState: OrderState = {
    orderId: input.orderId,
    status: OrderStatus.PENDING,
    currentStep: 'initializing',
    inventoryReservations: [],
    compensationSteps: [],
    cancelRequested: false,
    startTime: new Date(),
    steps: {
      inventoryValidation: { status: StepStatus.PENDING },
      inventoryReservation: { status: StepStatus.PENDING },
      paymentProcessing: { status: StepStatus.PENDING },
      shipmentCreation: { status: StepStatus.PENDING },
      notificationSent: { status: StepStatus.PENDING },
    },
  };

  log.info('Order processing workflow started', { orderId: input.orderId, workflowId });

  // Set up signal handlers
  setHandler(cancelOrderSignal, (reason: string) => {
    log.info('Cancellation requested', { orderId: input.orderId, reason });
    orderState.cancelRequested = true;
    orderState.cancelReason = reason;
  });

  setHandler(updateShippingAddressSignal, (newAddress: string) => {
    log.info('Shipping address update requested', { orderId: input.orderId, newAddress });
    input.shippingAddress = newAddress;
  });

  // Set up query handler
  setHandler(getOrderStateQuery, () => orderState);

  try {
    // Step 1: Validate Inventory
    if (!orderState.cancelRequested) {
      await executeStep(
        'Inventory Validation',
        orderState,
        'inventoryValidation',
        OrderStatus.INVENTORY_VALIDATING,
        async () => {
          const validation = await validateInventory({
            orderId: input.orderId,
            items: input.items,
          });

          if (!validation.isValid) {
            throw ApplicationFailure.create({
              message: `Inventory validation failed: ${validation.reason}`,
              type: 'InventoryValidationError',
              nonRetryable: true,
            });
          }

          log.info('Inventory validation successful', { orderId: input.orderId });
          return validation;
        }
      );
    }

    // Step 2: Reserve Inventory
    if (!orderState.cancelRequested) {
      await executeStep(
        'Inventory Reservation',
        orderState,
        'inventoryReservation',
        OrderStatus.INVENTORY_RESERVED,
        async () => {
          const reservation = await reserveInventory({
            orderId: input.orderId,
            items: input.items,
          });

          // Store reservation IDs for potential compensation
          orderState.inventoryReservations = reservation.reservationIds;
          log.info('Inventory reserved successfully', {
            orderId: input.orderId,
            reservationIds: reservation.reservationIds
          });

          return reservation;
        }
      );
    }

    // Step 3: Process Payment
    if (!orderState.cancelRequested) {
      await executeStep(
        'Payment Processing',
        orderState,
        'paymentProcessing',
        OrderStatus.PAYMENT_PROCESSING,
        async () => {
          const payment = await processPayment({
            orderId: input.orderId,
            customerId: input.customerId,
            amount: input.totalAmount,
            currency: 'USD',
          });

          orderState.paymentId = payment.paymentId;
          orderState.status = OrderStatus.PAYMENT_COMPLETED;

          log.info('Payment processed successfully', {
            orderId: input.orderId,
            paymentId: payment.paymentId
          });

          return payment;
        }
      );
    }

    // Step 4: Create Shipment
    if (!orderState.cancelRequested) {
      await executeStep(
        'Shipment Creation',
        orderState,
        'shipmentCreation',
        OrderStatus.CREATING_SHIPMENT,
        async () => {
          const shipment = await createShipment({
            orderId: input.orderId,
            customerId: input.customerId,
            items: input.items,
            shippingAddress: input.shippingAddress || '',
          });

          orderState.shippingId = shipment.shippingId;
          orderState.status = OrderStatus.READY_TO_SHIP;

          log.info('Shipment created successfully', {
            orderId: input.orderId,
            shippingId: shipment.shippingId
          });

          return shipment;
        }
      );
    }

    // Step 5: Send Notification
    if (!orderState.cancelRequested) {
      await executeStep(
        'Notification Sending',
        orderState,
        'notificationSent',
        OrderStatus.COMPLETED,
        async () => {
          const notification = await sendOrderNotification({
            orderId: input.orderId,
            customerId: input.customerId,
            type: 'order_completed',
            paymentId: orderState.paymentId,
            shippingId: orderState.shippingId,
          });

          orderState.completedAt = new Date();
          log.info('Order completed successfully', { orderId: input.orderId });

          return notification;
        }
      );
    }

    // Handle cancellation if requested during processing
    if (orderState.cancelRequested) {
      await handleCancellation(orderState, input);
    }

  } catch (error) {
    log.error('Order processing failed', {
      orderId: input.orderId,
      error: error.message,
      step: orderState.currentStep
    });

    orderState.status = OrderStatus.FAILED;
    orderState.error = error.message;

    // Execute compensation (saga rollback)
    await executeCompensation(orderState, input);

    throw error;
  }

  log.info('Order processing workflow completed', {
    orderId: input.orderId,
    finalStatus: orderState.status
  });

  return orderState;
}

/**
 * Execute a workflow step with error handling and state management
 */
async function executeStep<T>(
  stepName: string,
  orderState: OrderState,
  stepKey: keyof OrderState['steps'],
  newStatus: OrderStatus,
  stepFunction: () => Promise<T>
): Promise<T> {
  // Check for cancellation before each step
  if (orderState.cancelRequested) {
    log.info(`Skipping step ${stepName} due to cancellation request`);
    orderState.steps[stepKey].status = StepStatus.SKIPPED;
    return null as any;
  }

  orderState.currentStep = stepName;
  orderState.status = newStatus;
  orderState.steps[stepKey].status = StepStatus.RUNNING;
  orderState.steps[stepKey].timestamp = new Date();

  log.info(`Starting step: ${stepName}`, { orderId: orderState.orderId });

  try {
    const result = await stepFunction();

    orderState.steps[stepKey].status = StepStatus.COMPLETED;
    log.info(`Completed step: ${stepName}`, { orderId: orderState.orderId });

    return result;
  } catch (error) {
    orderState.steps[stepKey].status = StepStatus.FAILED;
    orderState.steps[stepKey].error = error.message;

    log.error(`Failed step: ${stepName}`, {
      orderId: orderState.orderId,
      error: error.message
    });

    throw error;
  }
}

/**
 * Handle order cancellation with appropriate compensation
 */
async function handleCancellation(orderState: OrderState, input: OrderWorkflowInput): Promise<void> {
  log.info('Handling order cancellation', {
    orderId: input.orderId,
    reason: orderState.cancelReason
  });

  orderState.status = OrderStatus.CANCELLED;
  orderState.currentStep = 'cancelling';

  // Execute compensation based on completed steps
  await executeCompensation(orderState, input);

  // Send cancellation notification
  try {
    await sendCancellationNotification({
      orderId: input.orderId,
      customerId: input.customerId,
      reason: orderState.cancelReason || 'Order cancelled',
    });
    log.info('Cancellation notification sent', { orderId: input.orderId });
  } catch (error) {
    log.warn('Failed to send cancellation notification', {
      orderId: input.orderId,
      error: error.message
    });
  }
}

/**
 * Execute compensation logic (saga rollback)
 */
async function executeCompensation(orderState: OrderState, input: OrderWorkflowInput): Promise<void> {
  log.info('Starting compensation (saga rollback)', { orderId: input.orderId });

  orderState.status = OrderStatus.COMPENSATING;
  const compensationSteps: string[] = [];

  // Compensate in reverse order of execution

  // 4. Cancel shipment if created
  if (orderState.shippingId && orderState.steps.shipmentCreation.status === StepStatus.COMPLETED) {
    try {
      await cancelShipment({
        orderId: input.orderId,
        shippingId: orderState.shippingId,
        reason: 'Order processing failed - compensation',
      });
      compensationSteps.push('Shipment cancelled');
      orderState.steps.shipmentCreation.status = StepStatus.COMPENSATED;
      log.info('Shipment compensation completed', { orderId: input.orderId });
    } catch (error) {
      log.error('Shipment compensation failed', {
        orderId: input.orderId,
        error: error.message
      });
    }
  }

  // 3. Refund payment if processed
  if (orderState.paymentId && orderState.steps.paymentProcessing.status === StepStatus.COMPLETED) {
    try {
      await refundPayment({
        orderId: input.orderId,
        paymentId: orderState.paymentId,
        amount: input.totalAmount,
        reason: 'Order cancellation',
      });
      compensationSteps.push('Payment refunded');
      orderState.steps.paymentProcessing.status = StepStatus.COMPENSATED;
      log.info('Payment compensation completed', { orderId: input.orderId });
    } catch (error) {
      log.error('Payment compensation failed', {
        orderId: input.orderId,
        error: error.message
      });
    }
  }

  // 2. Release inventory reservations
  if (orderState.inventoryReservations.length > 0 &&
      orderState.steps.inventoryReservation.status === StepStatus.COMPLETED) {
    try {
      await releaseInventoryReservation({
        orderId: input.orderId,
        reservationIds: orderState.inventoryReservations,
      });
      compensationSteps.push('Inventory reservations released');
      orderState.steps.inventoryReservation.status = StepStatus.COMPENSATED;
      log.info('Inventory compensation completed', { orderId: input.orderId });
    } catch (error) {
      log.error('Inventory compensation failed', {
        orderId: input.orderId,
        error: error.message
      });
    }
  }

  orderState.compensationSteps = compensationSteps;
  log.info('Compensation completed', {
    orderId: input.orderId,
    steps: compensationSteps
  });
}

/**
 * Wait for a condition with timeout and cancellation support
 */
async function waitForConditionWithCancellation<T>(
  conditionFn: () => boolean | T,
  timeoutMs: number,
  orderState: OrderState,
  checkIntervalMs: number = 1000
): Promise<T | null> {
  const timeoutTime = Date.now() + timeoutMs;

  while (Date.now() < timeoutTime && !orderState.cancelRequested) {
    const result = conditionFn();
    if (result) {
      return result as T;
    }
    await sleep(checkIntervalMs);
  }

  if (orderState.cancelRequested) {
    log.info('Condition wait cancelled by user request');
    return null;
  }

  throw ApplicationFailure.create({
    message: `Condition timeout after ${timeoutMs}ms`,
    type: 'TimeoutError',
    nonRetryable: false,
  });
}