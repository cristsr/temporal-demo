import {
  proxyActivities,
  defineSignal,
  setHandler,
  sleep,
  log,
} from "@temporalio/workflow";
import type * as activities from "../activities";

// Definir actividades que serán utilizadas en el workflow
const {
  processPayment,
  reserveInventory,
  confirmOrder,
  processShipping,
  refundPayment,
  releaseInventory,
  sendNotification,
} = proxyActivities<typeof activities>({
  startToCloseTimeout: "15 minutes",
  retry: {
    maximumAttempts: 5,
    initialInterval: "2 seconds",
    maximumInterval: "2 minutes",
    backoffCoefficient: 2.0,
    nonRetryableErrorTypes: ["CriticalError", "ValidationError"],
  },
});

export const cancelOrder = defineSignal("cancelOrder");

export async function orderWorkflow(input: {
  orderId: string;
  customerId?: string;
  amount?: number;
  items?: any[];
  address: string;
  failureProbability?: number;
}): Promise<any> {
  const { orderId, customerId = "default-customer" } = input;
  const amount = input.amount || 100;
  const items = input.items || [{ id: "item1", quantity: 1 }];
  const failureProbability = input.failureProbability || 15;

  let isCancelled = false;
  let compensationActions: string[] = [];
  let retries = {
    payment: 0,
    inventory: 0,
    confirmation: 0,
    shipping: 0,
  };

  // Manejar señal de cancelación
  setHandler(cancelOrder, () => {
    log.info(`Order ${orderId} cancellation requested`);
    isCancelled = true;
  });

  // Función para verificar cancelación
  function checkCancellation() {
    if (isCancelled) {
      throw new Error("Workflow cancelled by user");
    }
  }

  try {
    log.info(`Starting order workflow for order ${orderId}`, {
      customerId,
      amount,
      itemCount: items.length,
      failureProbability,
    });

    // Paso 1: Procesar pago
    let paymentResult;
    try {
      checkCancellation();
      log.info(`Step 1: Processing payment for order ${orderId}`);

      paymentResult = await processPayment(orderId, amount, failureProbability);
      compensationActions.push("refund_payment");

      log.info(`Payment processed successfully for order ${orderId}`, {
        transactionId: paymentResult.transactionId,
      });
    } catch (error) {
      retries.payment++;
      log.error(`Payment failed for order ${orderId}:`, {
        error: error.message,
        attempt: retries.payment,
      });
      throw error;
    }

    // Paso 2: Reservar inventario
    let inventoryResult;
    try {
      checkCancellation();
      log.info(`Step 2: Reserving inventory for order ${orderId}`);

      inventoryResult = await reserveInventory(
        orderId,
        items,
        failureProbability,
      );
      compensationActions.push("release_inventory");

      log.info(`Inventory reserved successfully for order ${orderId}`, {
        reservationId: inventoryResult.reservationId,
      });
    } catch (error) {
      retries.inventory++;
      log.error(`Inventory reservation failed for order ${orderId}:`, {
        error: error.message,
        attempt: retries.inventory,
      });

      // Compensar: reembolsar pago
      if (paymentResult) {
        try {
          await refundPayment(orderId, amount);
          log.info(
            `Payment refunded due to inventory failure for order ${orderId}`,
          );
        } catch (refundError) {
          log.error(`Failed to refund payment for order ${orderId}:`, {
            error: refundError.message,
          });
        }
      }
      throw error;
    }

    // Paso 3: Confirmar orden
    let confirmationResult;
    try {
      checkCancellation();
      log.info(`Step 3: Confirming order ${orderId}`);

      confirmationResult = await confirmOrder(
        orderId,
        paymentResult,
        inventoryResult,
        failureProbability,
      );

      log.info(`Order confirmed successfully for order ${orderId}`, {
        confirmationId: confirmationResult.confirmationId,
      });
    } catch (error) {
      retries.confirmation++;
      log.error(`Order confirmation failed for order ${orderId}:`, {
        error: error.message,
        attempt: retries.confirmation,
      });

      // Compensar: liberar inventario y reembolsar pago
      try {
        if (inventoryResult) {
          await releaseInventory(orderId, items);
          log.info(
            `Inventory released due to confirmation failure for order ${orderId}`,
          );
        }

        if (paymentResult) {
          await refundPayment(orderId, amount);
          log.info(
            `Payment refunded due to confirmation failure for order ${orderId}`,
          );
        }
      } catch (compensationError) {
        log.error(`Compensation failed for order ${orderId}:`, {
          error: compensationError.message,
        });
      }
      throw error;
    }

    // Paso 4: Procesar envío
    let shippingResult;
    try {
      checkCancellation();
      log.info(`Step 4: Processing shipping for order ${orderId}`);

      const address = input.address || "123 Main St, Anytown, USA";
      shippingResult = await processShipping(
        orderId,
        address,
        failureProbability,
      );

      log.info(`Shipping processed successfully for order ${orderId}`, {
        trackingId: shippingResult.trackingId,
        carrier: shippingResult.carrier,
      });
    } catch (error) {
      retries.shipping++;
      log.error(`Shipping failed for order ${orderId}:`, {
        error: error.message,
        attempt: retries.shipping,
      });

      // Para errores de envío, no compensamos automáticamente
      // El orden se mantiene válido pero con estado de envío fallido
      log.warn(
        `Order ${orderId} completed but shipping failed. Manual intervention required.`,
      );

      // Notificar fallo de envío
      try {
        await sendNotification(orderId, "shipping_failed", {
          error: error.message,
          orderId,
          customerId,
        });
      } catch (notificationError) {
        log.error(
          `Failed to send shipping failure notification for order ${orderId}:`,
          {
            error: notificationError.message,
          },
        );
      }
    }

    // Enviar notificación de éxito
    try {
      await sendNotification(orderId, "order_completed", {
        orderId,
        customerId,
        amount,
        shippingTrackingId: shippingResult?.trackingId,
      });
    } catch (notificationError) {
      log.error(
        `Failed to send completion notification for order ${orderId}:`,
        {
          error: notificationError.message,
        },
      );
    }

    const result = {
      orderId,
      status: "COMPLETED",
      payment: paymentResult,
      inventory: inventoryResult,
      confirmation: confirmationResult,
      shipping: shippingResult,
      retriesUsed: retries,
      compensationActions: [],
      completedAt: new Date().toISOString(),
    };

    log.info(
      `Order workflow completed successfully for order ${orderId}`,
      result,
    );
    return result;
  } catch (error) {
    if (isCancelled) {
      log.info(`Order workflow cancelled for order ${orderId}`);

      // Ejecutar compensaciones para cancelación
      await executeCompensations(orderId, compensationActions, {
        amount,
        items,
      });

      return {
        orderId,
        status: "CANCELLED",
        reason: "User requested cancellation",
        retriesUsed: retries,
        compensationActions,
      };
    }

    log.error(`Order workflow failed for order ${orderId}:`, {
      error: error.message,
      retriesUsed: retries,
      compensationActions,
    });

    // Notificar fallo
    try {
      await sendNotification(orderId, "order_failed", {
        orderId,
        customerId,
        error: error.message,
      });
    } catch (notificationError) {
      log.error(`Failed to send failure notification for order ${orderId}:`, {
        error: notificationError.message,
      });
    }

    return {
      orderId,
      status: "FAILED",
      error: error.message,
      retriesUsed: retries,
      compensationActions,
      failedAt: new Date().toISOString(),
    };
  }
}

async function executeCompensations(
  orderId: string,
  actions: string[],
  context: { amount: number; items: any[] },
): Promise<void> {
  log.info(`Executing compensations for order ${orderId}`, { actions });

  for (const action of actions.reverse()) {
    // Ejecutar en orden inverso
    try {
      switch (action) {
        case "refund_payment":
          await refundPayment(orderId, context.amount);
          log.info(`Compensation: Payment refunded for order ${orderId}`);
          break;

        case "release_inventory":
          await releaseInventory(orderId, context.items);
          log.info(`Compensation: Inventory released for order ${orderId}`);
          break;

        default:
          log.warn(
            `Unknown compensation action: ${action} for order ${orderId}`,
          );
      }
    } catch (error) {
      log.error(`Compensation action ${action} failed for order ${orderId}:`, {
        error: error.message,
      });
    }
  }
}
