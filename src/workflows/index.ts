import {proxyActivities, defineSignal, setHandler, sleep} from '@temporalio/workflow';
import type * as activities from '../activities';

// Definir actividades que serán utilizadas en el workflow
const {
  processPayment,
  reserveInventory,
  confirmOrder,
  processShipping,
  refundPayment,
  releaseInventory
} = proxyActivities<typeof activities>({
  startToCloseTimeout: '15 minutes',
  retry: {
    maximumAttempts: 5,
    initialInterval: '2 seconds',
    maximumInterval: '1 minute',
    backoffCoefficient: 2.0, // Incrementa exponencialmente el tiempo entre reintentos
    nonRetryableErrorTypes: ['CriticalError'], // Solo errores críticos no se reintentarán
  },
});

export const cancelOrder = defineSignal('cancelOrder');

export async function orderWorkflow(input: {
  orderId: string,
  amount?: number,
  items?: any[],
  address: string,
  failureProbability?: number // Probabilidad de fallo (0-100)
}): Promise<any> {
  const {orderId} = input;
  const amount = input.amount || 100;
  const items = input.items || [{id: 'item1', quantity: 1}];
  const failureProbability = input.failureProbability ||  90; // 30% por defecto

  let isCancelled = false;
  let retries = {
    payment: 0,
    inventory: 0,
    confirmation: 0,
    shipping: 0
  };

  // Manejar señal de cancelación
  setHandler(cancelOrder, () => {
    console.log(`Order ${orderId} has been cancelled`);
    isCancelled = true;
  });

  // Verificar si el workflow fue cancelado
  function checkCancellation() {
    if (isCancelled) {
      throw new Error('Workflow cancelled by user');
    }
  }

  try {
    // Paso 1: Procesar pago
    let paymentResult;
    try {
      checkCancellation();
      console.log(`Starting payment processing for order ${orderId}`);
      paymentResult = await processPayment(orderId, amount, failureProbability);
      console.log(`Payment processed successfully for order ${orderId}`);
    } catch (error) {
      retries.payment++;
      console.log(`Payment attempt ${retries.payment} failed for order ${orderId}: ${error}`);
      throw error;
    }

    // Paso 2: Reservar inventario
    let inventoryResult;
    try {
      checkCancellation();
      console.log(`Starting inventory reservation for order ${orderId}`);
      inventoryResult = await reserveInventory(orderId, items, failureProbability);
      console.log(`Inventory reserved successfully for order ${orderId}`);
    } catch (error) {
      retries.inventory++;
      console.log(`Inventory reservation attempt ${retries.inventory} failed for order ${orderId}: ${error}`);

      // Si falló la reserva de inventario, revertir el pago
      if (paymentResult) {
        try {
          await refundPayment(orderId, amount);
          console.log(`Payment refunded for failed order ${orderId}`);
        } catch (refundError) {
          console.error(`Failed to refund payment for order ${orderId}: ${refundError}`);
        }
      }

      throw error;
    }

    // Paso 3: Confirmar orden
    let confirmationResult;
    try {
      checkCancellation();
      console.log(`Confirming order ${orderId}`);
      confirmationResult = await confirmOrder(orderId, paymentResult, inventoryResult, failureProbability);
      console.log(`Order confirmed successfully for order ${orderId}`);
    } catch (error) {
      retries.confirmation++;
      console.log(`Order confirmation attempt ${retries.confirmation} failed for order ${orderId}: ${error}`);

      // Si falló la confirmación, revertir inventario y pago
      try {
        if (inventoryResult) {
          await releaseInventory(orderId, items);
          console.log(`Inventory released for failed order ${orderId}`);
        }

        if (paymentResult) {
          await refundPayment(orderId, amount);
          console.log(`Payment refunded for failed order ${orderId}`);
        }
      } catch (compensationError) {
        console.error(`Failed to compensate for order ${orderId}: ${compensationError}`);
      }

      throw error;
    }

    // Paso 4: Iniciar proceso de envío (usando actividad en lugar de child workflow)
    let shippingResult;
    try {
      checkCancellation();
      console.log(`Starting shipping process for order ${orderId}`);
      const address = input.address || '123 Main St, Anytown, USA';
      shippingResult = await processShipping(orderId, address, failureProbability);
      console.log(`Shipping completed for order ${orderId}`);
    } catch (error) {
      retries.shipping++;
      console.log(`Shipping attempt ${retries.shipping} failed for order ${orderId}: ${error}`);
      throw error;
    }

    return {
      orderId,
      status: 'COMPLETED',
      payment: paymentResult,
      inventory: inventoryResult,
      confirmation: confirmationResult,
      shipping: shippingResult,
      retriesUsed: retries
    };
  } catch (error) {
    if (isCancelled) {
      return {
        orderId,
        status: 'CANCELLED',
        reason: 'User requested cancellation',
        retriesUsed: retries
      };
    }

    console.error(`Error processing order ${orderId}:`, error);
    return {
      orderId,
      status: 'FAILED',
      error: (error as any).message,
      retriesUsed: retries
    };
  }
}

// Workflow secundario para proceso de envío (mantenido como alternativa)
export async function shippingWorkflow(input: {
  orderId: string,
  address: string,
  failureProbability?: number
}): Promise<any> {
  const {orderId, address} = input;
  const failureProbability = input.failureProbability || 30; // 30% por defecto

  let isCancelled = false;
  let retryCount = 0;

  // Manejar señal de cancelación
  setHandler(cancelOrder, () => {
    console.log(`Order ${orderId} has been cancelled`);
    isCancelled = true;
  });

  function checkCancellation() {
    if (isCancelled) {
      throw new Error('Workflow cancelled by user');
    }
  }

  function simulateRandomFailure(stage: string): void {
    const shouldFail = Math.random() * 100 < failureProbability;
    if (shouldFail) {
      retryCount++;
      console.log(`Random failure in shipping stage (${stage}) for order ${orderId}. Retry #${retryCount}`);
      throw new Error(`Random shipping failure: ${stage}`);
    }
  }

  try {
    console.log(`Processing shipping for order ${orderId} to address: ${address}`);

    // Simular diferentes etapas del proceso de envío con posibilidad de fallos
    // Etapa 1: Preparación del envío
    checkCancellation();
    console.log(`Preparing shipping package for order ${orderId}`);
    simulateRandomFailure('preparation');
    await sleep('30 seconds');

    // Etapa 2: Asignación de transportista
    checkCancellation();
    console.log(`Assigning carrier for order ${orderId}`);
    simulateRandomFailure('carrier_assignment');
    await sleep('1 minute');

    // Etapa 3: Envío en tránsito
    checkCancellation();
    console.log(`Shipping in transit for order ${orderId}`);
    simulateRandomFailure('in_transit');

    // Verificar cancelación periódicamente durante el sleep principal
    for (let i = 0; i < 3; i++) {
      checkCancellation();
      await sleep('1 minute');
      simulateRandomFailure('delivery_progress');
      checkCancellation();
    }

    // Etapa 4: Entrega final
    checkCancellation();
    console.log(`Finalizing delivery for order ${orderId}`);
    simulateRandomFailure('final_delivery');
    await sleep('30 seconds');

    console.log(`Shipping process completed for order ${orderId}`);

    return {
      orderId,
      status: 'SHIPPED',
      trackingNumber: `TRACK-${Date.now()}`,
      estimatedDelivery: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
      address,
      retryCount
    };
  } catch (error) {
    if (isCancelled) {
      return {
        orderId,
        status: 'SHIPPING_CANCELLED',
        reason: 'User requested cancellation',
        retryCount
      };
    }

    console.error(`Error in shipping workflow for order ${orderId}:`, error);
    throw error;
  }
}
