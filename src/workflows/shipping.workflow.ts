import { defineSignal, setHandler, sleep, log } from "@temporalio/workflow";
import { proxyActivities } from "@temporalio/workflow";
import type * as activities from "../activities";

const { sendNotification } = proxyActivities<typeof activities>({
  startToCloseTimeout: "5 minutes",
  retry: {
    maximumAttempts: 3,
    initialInterval: "1 second",
    maximumInterval: "30 seconds",
    backoffCoefficient: 2.0,
  },
});

export const cancelShipping = defineSignal("cancelShipping");

export async function shippingWorkflow(input: {
  orderId: string;
  address: string;
  failureProbability?: number;
}): Promise<any> {
  const { orderId, address } = input;
  const failureProbability = input.failureProbability || 15;

  let isCancelled = false;
  let retryCount = 0;
  const shippingStages: string[] = [];

  setHandler(cancelShipping, () => {
    log.info(`Shipping workflow cancelled for order ${orderId}`);
    isCancelled = true;
  });

  function checkCancellation() {
    if (isCancelled) {
      throw new Error("Shipping workflow cancelled");
    }
  }

  function simulateRandomFailure(stage: string): void {
    const shouldFail = Math.random() * 100 < failureProbability;
    if (shouldFail) {
      retryCount++;
      log.warn(
        `Random failure in shipping stage (${stage}) for order ${orderId}. Retry #${retryCount}`,
      );
      throw new Error(`Random shipping failure: ${stage}`);
    }
  }

  try {
    log.info(`Starting shipping workflow for order ${orderId}`, {
      address,
      failureProbability,
    });

    // Etapa 1: Preparación del paquete
    checkCancellation();
    log.info(`Stage 1: Preparing package for order ${orderId}`);
    shippingStages.push("preparation_started");

    simulateRandomFailure("preparation");
    await sleep("30 seconds");

    shippingStages.push("preparation_completed");
    log.info(`Package preparation completed for order ${orderId}`);

    // Etapa 2: Asignación de transportista
    checkCancellation();
    log.info(`Stage 2: Assigning carrier for order ${orderId}`);
    shippingStages.push("carrier_assignment_started");

    simulateRandomFailure("carrier_assignment");
    await sleep("1 minute");

    const carriers = ["FedEx", "UPS", "DHL", "USPS"];
    const selectedCarrier =
      carriers[Math.floor(Math.random() * carriers.length)];

    shippingStages.push("carrier_assigned");
    log.info(`Carrier assigned for order ${orderId}: ${selectedCarrier}`);

    // Etapa 3: Procesamiento del envío
    checkCancellation();
    log.info(`Stage 3: Processing shipment for order ${orderId}`);
    shippingStages.push("shipment_processing_started");

    simulateRandomFailure("shipment_processing");

    // Simular tiempo de procesamiento variable
    const processingTime = Math.floor(Math.random() * 3) + 1; // 1-3 minutos
    await sleep(`${processingTime} minutes`);

    shippingStages.push("shipment_processed");

    // Etapa 4: Despacho y tracking
    checkCancellation();
    log.info(`Stage 4: Dispatching package for order ${orderId}`);
    shippingStages.push("dispatch_started");

    simulateRandomFailure("dispatch");
    await sleep("2 minutes");

    const trackingNumber = `${selectedCarrier.toUpperCase()}-${Date.now()}-${Math.random().toString(36).substr(2, 6).toUpperCase()}`;
    const estimatedDeliveryDays = Math.floor(Math.random() * 5) + 1; // 1-5 días

    shippingStages.push("dispatched");

    // Etapa 5: Simulación de transporte
    checkCancellation();
    log.info(`Stage 5: Package in transit for order ${orderId}`);
    shippingStages.push("in_transit");

    // Verificar cancelación periódicamente durante el transporte
    for (let day = 1; day <= Math.min(estimatedDeliveryDays, 3); day++) {
      checkCancellation();

      log.info(`Day ${day}: Package in transit for order ${orderId}`, {
        trackingNumber,
        location: `Transit Hub ${day}`,
      });

      simulateRandomFailure(`transit_day_${day}`);
      await sleep("30 seconds"); // Representar días como segundos para demo

      checkCancellation();
    }

    // Etapa 6: Entrega
    checkCancellation();
    log.info(`Stage 6: Delivering package for order ${orderId}`);
    shippingStages.push("out_for_delivery");

    simulateRandomFailure("delivery");
    await sleep("1 minute");

    shippingStages.push("delivered");

    const result = {
      orderId,
      status: "DELIVERED",
      trackingNumber,
      carrier: selectedCarrier,
      estimatedDelivery: new Date(
        Date.now() + estimatedDeliveryDays * 24 * 60 * 60 * 1000,
      ).toISOString(),
      actualDelivery: new Date().toISOString(),
      address,
      retryCount,
      stages: shippingStages,
      deliveryTime: `${processingTime + estimatedDeliveryDays} days equivalent`,
      shippedAt: new Date().toISOString(),
    };

    // Notificar entrega exitosa
    try {
      await sendNotification(orderId, "package_delivered", {
        orderId,
        trackingNumber,
        deliveredAt: result.actualDelivery,
      });
    } catch (notificationError) {
      log.error(`Failed to send delivery notification for order ${orderId}:`, {
        error: notificationError.message,
      });
    }

    log.info(
      `Shipping workflow completed successfully for order ${orderId}`,
      result,
    );
    return result;
  } catch (error) {
    if (isCancelled) {
      log.info(
        `Shipping workflow cancelled for order ${orderId} at stage: ${shippingStages[shippingStages.length - 1] || "unknown"}`,
      );

      // Notificar cancelación
      try {
        await sendNotification(orderId, "shipping_cancelled", {
          orderId,
          cancelledAt: new Date().toISOString(),
          lastStage: shippingStages[shippingStages.length - 1],
        });
      } catch (notificationError) {
        log.error(
          `Failed to send cancellation notification for order ${orderId}:`,
          {
            error: notificationError.message,
          },
        );
      }

      return {
        orderId,
        status: "SHIPPING_CANCELLED",
        reason: "User requested cancellation",
        stages: shippingStages,
        retryCount,
        cancelledAt: new Date().toISOString(),
      };
    }

    log.error(`Shipping workflow failed for order ${orderId}:`, {
      error: error.message,
      stages: shippingStages,
      retryCount,
    });

    // Notificar fallo
    try {
      await sendNotification(orderId, "shipping_failed", {
        orderId,
        error: error.message,
        failedAt: new Date().toISOString(),
        lastStage: shippingStages[shippingStages.length - 1],
      });
    } catch (notificationError) {
      log.error(`Failed to send failure notification for order ${orderId}:`, {
        error: notificationError.message,
      });
    }

    return {
      orderId,
      status: "SHIPPING_FAILED",
      error: error.message,
      stages: shippingStages,
      retryCount,
      failedAt: new Date().toISOString(),
    };
  }
}
