function getRandomDelay(): number {
  return Math.floor(Math.random() * 20001) + 10000;
}

// Simular error aleatorio basado en probabilidad
function simulateRandomFailure(stage: string, probability: number = 30): void {
  const shouldFail = Math.random() * 100 < probability;
  if (shouldFail) {
    console.log(`[Activity] Random failure in ${stage}`);
    throw new Error(`Random ${stage} failure`);
  }
}

// Procesar pago
export async function processPayment(orderId: string, amount: number, failureProbability: number = 30): Promise<any> {
  console.log(`[Activity] Processing payment for order ${orderId}, amount: ${amount}`);

  // Simular tiempo de procesamiento con retraso aleatorio
  const delay = getRandomDelay();
  console.log(`[Activity] Payment processing delay: ${delay}ms`);
  await new Promise(resolve => setTimeout(resolve, delay));

  simulateRandomFailure('payment', failureProbability);

  return {
    transactionId: `txn-${Date.now()}`,
    amount,
    status: 'COMPLETED',
    timestamp: new Date().toISOString()
  };
}

// Reembolsar pago (compensación)
export async function refundPayment(orderId: string, amount: number): Promise<any> {
  console.log(`[Activity] Refunding payment for order ${orderId}, amount: ${amount}`);

  const delay = getRandomDelay();
  console.log(`[Activity] Refund processing delay: ${delay}ms`);
  await new Promise(resolve => setTimeout(resolve, delay));

  return {
    refundId: `refund-${Date.now()}`,
    amount,
    status: 'REFUNDED',
    timestamp: new Date().toISOString()
  };
}

// Reservar inventario
export async function reserveInventory(orderId: string, items: any[], failureProbability: number = 30): Promise<any> {
  console.log(`[Activity] Reserving inventory for order ${orderId}, items:`, items);

  // Simular tiempo de procesamiento con retraso aleatorio
  const delay = getRandomDelay();
  console.log(`[Activity] Inventory reservation delay: ${delay}ms`);
  await new Promise(resolve => setTimeout(resolve, delay));

  // Posible fallo aleatorio
  simulateRandomFailure('inventory', failureProbability);

  return {
    reservationId: `rsv-${Date.now()}`,
    items,
    status: 'RESERVED',
    timestamp: new Date().toISOString()
  };
}

// Liberar inventario (compensación)
export async function releaseInventory(orderId: string, items: any[]): Promise<any> {
  console.log(`[Activity] Releasing inventory for order ${orderId}, items:`, items);

  // Simular tiempo de procesamiento con retraso aleatorio
  const delay = getRandomDelay();
  console.log(`[Activity] Inventory release delay: ${delay}ms`);
  await new Promise(resolve => setTimeout(resolve, delay));

  return {
    releaseId: `rel-${Date.now()}`,
    items,
    status: 'RELEASED',
    timestamp: new Date().toISOString()
  };
}

// Confirmar orden
export async function confirmOrder(
  orderId: string,
  paymentResult: any,
  inventoryResult: any,
  failureProbability: number = 30
): Promise<any> {
  console.log(`[Activity] Confirming order ${orderId}`);

  // Simular tiempo de procesamiento con retraso aleatorio
  const delay = getRandomDelay();
  console.log(`[Activity] Order confirmation delay: ${delay}ms`);
  await new Promise(resolve => setTimeout(resolve, delay));

  // Posible fallo aleatorio
  simulateRandomFailure('confirmation', failureProbability);

  return {
    confirmationId: `cnf-${Date.now()}`,
    orderId,
    status: 'CONFIRMED',
    timestamp: new Date().toISOString()
  };
}

// Procesar envío
export async function processShipping(
  orderId: string,
  address: string,
  failureProbability: number = 30
): Promise<any> {
  console.log(`[Activity] Processing shipping for order ${orderId} to address: ${address}`);

  // Simular tiempo de procesamiento con retraso aleatorio
  const delay = getRandomDelay();
  console.log(`[Activity] Shipping processing delay: ${delay}ms`);
  await new Promise(resolve => setTimeout(resolve, delay));

  // Posible fallo aleatorio
  simulateRandomFailure('shipping', failureProbability);

  return {
    trackingId: `track-${Date.now()}`,
    carrier: 'FedEx',
    estimatedDelivery: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
    status: 'SHIPPED',
    timestamp: new Date().toISOString()
  };
}
