import { log } from "@temporalio/activity";

function getRandomDelay(): number {
  return Math.floor(Math.random() * 4000) + 1000; // 1-5 segundos
}

function simulateRandomFailure(stage: string, probability: number = 30): void {
  const shouldFail = Math.random() * 100 < probability;
  if (shouldFail) {
    log.info(`[Shipping Activity] Random failure in ${stage}`);
    throw new Error(`Random ${stage} failure - shipping service unavailable`);
  }
}

// Procesar envío
export async function processShipping(
  orderId: string,
  address: string,
  failureProbability: number = 30,
): Promise<any> {
  log.info(`[Shipping Activity] Processing shipping for order ${orderId}`, {
    address: address.substring(0, 50) + "...",
  });

  // Validar dirección
  if (!address || address.trim().length < 10) {
    throw new Error("Invalid shipping address provided");
  }

  // Simular tiempo de procesamiento
  const delay = getRandomDelay();
  log.info(`[Shipping Activity] Shipping processing delay: ${delay}ms`);
  await new Promise((resolve) => setTimeout(resolve, delay));

  // Simular diferentes tipos de fallos
  const failureType = Math.random();

  if (failureType < 0.4) {
    simulateRandomFailure("carrier_assignment", failureProbability);
  } else if (failureType < 0.7) {
    simulateRandomFailure("address_validation", failureProbability);
  } else {
    simulateRandomFailure("label_generation", failureProbability);
  }

  // Seleccionar transportista basado en dirección y peso simulado
  const carriers = [
    { name: "FedEx", cost: 15.99, estimatedDays: 2 },
    { name: "UPS", cost: 14.99, estimatedDays: 3 },
    { name: "DHL", cost: 18.99, estimatedDays: 1 },
    { name: "USPS", cost: 9.99, estimatedDays: 5 },
  ];

  const selectedCarrier = carriers[Math.floor(Math.random() * carriers.length)];
  const trackingId = `${selectedCarrier.name.toUpperCase()}-${Date.now()}-${Math.random().toString(36).substr(2, 8).toUpperCase()}`;

  // Calcular fecha de entrega estimada
  const estimatedDelivery = new Date(
    Date.now() + selectedCarrier.estimatedDays * 24 * 60 * 60 * 1000,
  );

  // Simular generación de etiqueta
  const labelUrl = `https://labels.example.com/${trackingId}.pdf`;

  log.info(
    `[Shipping Activity] Shipping processed successfully for order ${orderId}`,
    {
      carrier: selectedCarrier.name,
      trackingId,
      estimatedDays: selectedCarrier.estimatedDays,
    },
  );

  return {
    trackingId,
    orderId,
    carrier: selectedCarrier.name,
    shippingCost: selectedCarrier.cost,
    estimatedDelivery: estimatedDelivery.toISOString(),
    shippingAddress: address,
    labelUrl,
    status: "SHIPPED",
    shippedAt: new Date().toISOString(),
    processingTime: delay,
  };
}

// Cancelar envío
export async function cancelShipping(
  trackingId: string,
  orderId: string,
  reason: string = "Order cancelled",
): Promise<any> {
  log.info(`[Shipping Activity] Cancelling shipping for order ${orderId}`, {
    trackingId,
    reason,
  });

  // Simular tiempo de procesamiento de cancelación
  const delay = Math.floor(Math.random() * 2000) + 500; // 0.5-2.5 segundos
  await new Promise((resolve) => setTimeout(resolve, delay));

  // Simular fallo ocasional de cancelación
  const failureProbability = 10; // 10% chance
  if (Math.random() * 100 < failureProbability) {
    throw new Error(
      "Shipping cancellation failed - package may have already been dispatched",
    );
  }

  const cancellationId = `cancel-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  // Simular reembolso de costo de envío (80% del costo original)
  const refundAmount = Math.round(Math.random() * 20 * 0.8 * 100) / 100;

  log.info(`[Shipping Activity] Shipping cancelled successfully`, {
    trackingId,
    cancellationId,
    refundAmount,
  });

  return {
    cancellationId,
    trackingId,
    orderId,
    reason,
    refundAmount,
    status: "CANCELLED",
    cancelledAt: new Date().toISOString(),
    processingTime: delay,
  };
}

export async function confirmOrder(
  orderId: string,
  paymentResult: any,
  inventoryResult: any,
  failureProbability: number = 30,
): Promise<{
  confirmationId: string;
  orderId: string;
  status: "CONFIRMED" | "FAILED";
  confirmedAt: string;
  estimatedFulfillment?: string;
}> {
  log.info(`[Activity] Confirming order ${orderId}`);

  // Simular tiempo de confirmación
  const delay = Math.floor(Math.random() * 10001) + 5000; // 5-15 segundos
  this.logger.log(`[Activity] Order confirmation delay: ${delay}ms`);
  await new Promise((resolve) => setTimeout(resolve, delay));

  // Simular posible fallo en confirmación
  simulateRandomFailure("confirmation", failureProbability);

  // Validar que tenemos resultados válidos de pago e inventario
  if (!paymentResult || paymentResult.status !== "COMPLETED") {
    throw new Error("Cannot confirm order - payment not completed");
  }

  if (!inventoryResult || inventoryResult.status === "FAILED") {
    throw new Error("Cannot confirm order - inventory not available");
  }

  // Calcular tiempo estimado de cumplimiento
  const fulfillmentDays = Math.floor(Math.random() * 3) + 1; // 1-3 días
  const estimatedFulfillment = new Date(
    Date.now() + fulfillmentDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  const result = {
    confirmationId: `cnf-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    orderId,
    status: "CONFIRMED" as const,
    confirmedAt: new Date().toISOString(),
    estimatedFulfillment,
  };

  this.logger.log(
    `[Activity] Order confirmed successfully: ${result.confirmationId}`,
  );
  return result;
}

// Rastrear envío
export async function trackShipment(trackingId: string): Promise<any> {
  log.info(`[Shipping Activity] Tracking shipment ${trackingId}`);

  // Simular tiempo de consulta
  const delay = Math.floor(Math.random() * 2000) + 300; // 0.3-2.3 segundos
  await new Promise((resolve) => setTimeout(resolve, delay));

  // Simular diferentes estados de envío
  const statuses = [
    {
      status: "SHIPPED",
      description: "Package shipped from origin",
      probability: 0.2,
    },
    {
      status: "IN_TRANSIT",
      description: "Package in transit",
      probability: 0.4,
    },
    {
      status: "OUT_FOR_DELIVERY",
      description: "Out for delivery",
      probability: 0.2,
    },
    {
      status: "DELIVERED",
      description: "Package delivered",
      probability: 0.15,
    },
    {
      status: "EXCEPTION",
      description: "Delivery exception - address issue",
      probability: 0.05,
    },
  ];

  let randomValue = Math.random();
  let selectedStatus = statuses[0];

  for (const status of statuses) {
    randomValue -= status.probability;
    if (randomValue <= 0) {
      selectedStatus = status;
      break;
    }
  }

  // Simular historial de tracking
  const trackingHistory = [
    {
      timestamp: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      status: "SHIPPED",
      location: "Origin Facility",
      description: "Package picked up and shipped",
    },
    {
      timestamp: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString(),
      status: "IN_TRANSIT",
      location: "Distribution Center",
      description: "Package arrived at distribution center",
    },
  ];

  // Agregar estado actual si es diferente
  if (selectedStatus.status !== "SHIPPED") {
    trackingHistory.push({
      timestamp: new Date().toISOString(),
      status: selectedStatus.status,
      location:
        selectedStatus.status === "DELIVERED"
          ? "Delivery Address"
          : "Local Facility",
      description: selectedStatus.description,
    });
  }

  log.info(
    `[Shipping Activity] Tracking information retrieved for ${trackingId}`,
    {
      currentStatus: selectedStatus.status,
    },
  );

  return {
    trackingId,
    currentStatus: selectedStatus.status,
    description: selectedStatus.description,
    trackingHistory,
    estimatedDelivery: new Date(
      Date.now() + 1 * 24 * 60 * 60 * 1000,
    ).toISOString(),
    lastUpdated: new Date().toISOString(),
    processingTime: delay,
  };
}

// Actualizar dirección de envío
export async function updateShippingAddress(
  trackingId: string,
  newAddress: string,
  orderId: string,
): Promise<any> {
  log.info(`[Shipping Activity] Updating shipping address for ${trackingId}`, {
    orderId,
    newAddress: newAddress.substring(0, 50) + "...",
  });

  // Validar nueva dirección
  if (!newAddress || newAddress.trim().length < 10) {
    throw new Error("Invalid new shipping address provided");
  }

  const delay = Math.floor(Math.random() * 3000) + 1000;
  await new Promise((resolve) => setTimeout(resolve, delay));

  // Simular restricciones de cambio de dirección
  const cannotChange = Math.random() < 0.2; // 20% chance
  if (cannotChange) {
    throw new Error("Cannot change address - package already out for delivery");
  }

  // Simular costo adicional por cambio
  const additionalCost = Math.round(Math.random() * 10 * 100) / 100; // $0-10

  log.info(`[Shipping Activity] Shipping address updated successfully`, {
    trackingId,
    additionalCost,
  });

  return {
    trackingId,
    orderId,
    oldAddress: "Previous address (hidden for privacy)",
    newAddress,
    additionalCost,
    updatedAt: new Date().toISOString(),
    processingTime: delay,
  };
}

// Calcular costo de envío
export async function calculateShippingCost(
  address: string,
  weight: number,
  dimensions?: { length: number; width: number; height: number },
): Promise<any> {
  log.info(`[Shipping Activity] Calculating shipping cost`, {
    weight,
    dimensions,
    addressLength: address.length,
  });

  const delay = Math.floor(Math.random() * 1500) + 200;
  await new Promise((resolve) => setTimeout(resolve, delay));

  // Simular cálculo basado en peso y dimensiones
  const baseRates = {
    standard: 8.99,
    expedited: 15.99,
    overnight: 29.99,
  };

  // Factores de ajuste
  const weightMultiplier = Math.max(1, Math.floor(weight / 5)); // Cada 5 lbs
  const sizeMultiplier = dimensions
    ? Math.max(
        1,
        (dimensions.length * dimensions.width * dimensions.height) / 1000,
      )
    : 1;

  const options = Object.entries(baseRates).map(([service, baseRate]) => {
    const adjustedRate =
      Math.round(baseRate * weightMultiplier * sizeMultiplier * 100) / 100;
    const estimatedDays =
      service === "standard" ? 5 : service === "expedited" ? 2 : 1;

    return {
      service,
      cost: adjustedRate,
      estimatedDays,
      description: `${service.charAt(0).toUpperCase() + service.slice(1)} shipping`,
    };
  });

  log.info(`[Shipping Activity] Shipping cost calculated`, {
    optionsCount: options.length,
    cheapest: Math.min(...options.map((o) => o.cost)),
    fastest: Math.min(...options.map((o) => o.estimatedDays)),
  });

  return {
    shippingOptions: options,
    weight,
    dimensions,
    calculatedAt: new Date().toISOString(),
    processingTime: delay,
  };
}

// Enviar notificación de envío (se usa en workflows)
export async function sendNotification(
  orderId: string,
  type: string,
  data: any,
): Promise<any> {
  log.info(`[Shipping Activity] Sending notification for order ${orderId}`, {
    type,
    dataKeys: Object.keys(data),
  });

  // Simular tiempo de envío de notificación
  const delay = Math.floor(Math.random() * 1000) + 100; // 0.1-1.1 segundos
  await new Promise((resolve) => setTimeout(resolve, delay));

  // Simular fallo ocasional de notificación
  const failureProbability = 3; // 3% chance
  if (Math.random() * 100 < failureProbability) {
    throw new Error("Notification service temporarily unavailable");
  }

  const notificationId = `notif-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  // Simular diferentes canales de notificación
  const channels = ["email", "sms", "push"];
  const selectedChannels = channels.filter(() => Math.random() > 0.3); // Random selection

  log.info(`[Shipping Activity] Notification sent successfully`, {
    notificationId,
    type,
    channels: selectedChannels,
  });

  return {
    notificationId,
    orderId,
    type,
    channels: selectedChannels,
    data,
    status: "SENT",
    sentAt: new Date().toISOString(),
    processingTime: delay,
  };
}
