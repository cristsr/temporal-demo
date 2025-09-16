import { log } from "@temporalio/activity";

// Función para generar retraso aleatorio realista
function getRandomDelay(): number {
  return Math.floor(Math.random() * 5000) + 1000; // 1-6 segundos
}

// Simular error aleatorio basado en probabilidad
function simulateRandomFailure(stage: string, probability: number = 30): void {
  const shouldFail = Math.random() * 100 < probability;
  if (shouldFail) {
    log.info(`[Payment Activity] Random failure in ${stage}`);
    throw new Error(`Random ${stage} failure - payment gateway unavailable`);
  }
}

// Procesar pago
export async function processPayment(
  orderId: string,
  amount: number,
  failureProbability: number = 30,
): Promise<any> {
  log.info(
    `[Payment Activity] Processing payment for order ${orderId}, amount: $${amount}`,
  );

  // Validación básica
  if (amount <= 0) {
    throw new Error("Invalid payment amount");
  }

  if (amount > 10000) {
    throw new Error("Payment amount exceeds limit - requires manual approval");
  }

  // Simular tiempo de procesamiento con retraso aleatorio
  const delay = getRandomDelay();
  log.info(`[Payment Activity] Payment processing delay: ${delay}ms`);
  await new Promise((resolve) => setTimeout(resolve, delay));

  // Simular diferentes tipos de fallos
  const failureType = Math.random();

  if (failureType < 0.3) {
    simulateRandomFailure("payment_gateway", failureProbability);
  } else if (failureType < 0.6) {
    simulateRandomFailure("card_validation", failureProbability);
  } else {
    simulateRandomFailure("bank_communication", failureProbability);
  }

  // Simular procesamiento de diferentes métodos de pago
  const paymentMethods = [
    "credit_card",
    "debit_card",
    "paypal",
    "bank_transfer",
  ];
  const selectedMethod =
    paymentMethods[Math.floor(Math.random() * paymentMethods.length)];

  // Simular respuesta del gateway
  const transactionId = `txn-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  const processingFee = Math.round(amount * 0.029 * 100) / 100; // 2.9% fee

  log.info(
    `[Payment Activity] Payment processed successfully for order ${orderId}`,
    {
      transactionId,
      method: selectedMethod,
      processingFee,
    },
  );

  return {
    transactionId,
    orderId,
    amount,
    processingFee,
    netAmount: amount - processingFee,
    method: selectedMethod,
    status: "COMPLETED",
    gateway: "MockPaymentGateway",
    authCode: `AUTH-${Math.random().toString(36).substr(2, 6).toUpperCase()}`,
    timestamp: new Date().toISOString(),
    processingTime: delay,
  };
}

// Reembolsar pago (actividad de compensación)
export async function refundPayment(
  orderId: string,
  amount: number,
  reason: string = "Order cancellation",
): Promise<any> {
  log.info(
    `[Payment Activity] Refunding payment for order ${orderId}, amount: $${amount}, reason: ${reason}`,
  );

  // Validación
  if (amount <= 0) {
    throw new Error("Invalid refund amount");
  }

  // Simular tiempo de procesamiento de reembolso (generalmente más rápido)
  const delay = Math.floor(Math.random() * 3000) + 500; // 0.5-3.5 segundos
  log.info(`[Payment Activity] Refund processing delay: ${delay}ms`);
  await new Promise((resolve) => setTimeout(resolve, delay));

  // Los reembolsos rara vez fallan, pero puede pasar
  const failureProbability = 5; // 5% de probabilidad de fallo
  if (Math.random() * 100 < failureProbability) {
    throw new Error(
      "Refund processing failed - please retry or process manually",
    );
  }

  const refundId = `refund-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  const refundFee = Math.round(amount * 0.01 * 100) / 100; // 1% refund fee
  const netRefund = amount - refundFee;

  log.info(
    `[Payment Activity] Refund processed successfully for order ${orderId}`,
    {
      refundId,
      refundFee,
      netRefund,
    },
  );

  return {
    refundId,
    orderId,
    originalAmount: amount,
    refundFee,
    netRefund,
    reason,
    status: "REFUNDED",
    gateway: "MockPaymentGateway",
    estimatedSettlement: new Date(
      Date.now() + 3 * 24 * 60 * 60 * 1000,
    ).toISOString(), // 3 días
    timestamp: new Date().toISOString(),
    processingTime: delay,
  };
}

// Verificar estado de pago
export async function verifyPayment(transactionId: string): Promise<any> {
  log.info(
    `[Payment Activity] Verifying payment status for transaction ${transactionId}`,
  );

  // Simular consulta al gateway
  const delay = Math.floor(Math.random() * 2000) + 200; // 0.2-2.2 segundos
  await new Promise((resolve) => setTimeout(resolve, delay));

  // Simular diferentes estados de transacción
  const statuses = ["completed", "pending", "failed", "cancelled"];
  const weights = [0.8, 0.1, 0.05, 0.05]; // 80% completed, 10% pending, etc.

  let randomValue = Math.random();
  let selectedStatus = "completed";

  for (let i = 0; i < statuses.length; i++) {
    randomValue -= weights[i];
    if (randomValue <= 0) {
      selectedStatus = statuses[i];
      break;
    }
  }

  log.info(
    `[Payment Activity] Payment verification completed for transaction ${transactionId}`,
    {
      status: selectedStatus,
    },
  );

  return {
    transactionId,
    status: selectedStatus,
    verifiedAt: new Date().toISOString(),
    gateway: "MockPaymentGateway",
  };
}

// Capturar pago autorizado (para pagos de dos pasos)
export async function capturePayment(
  authorizationId: string,
  amount: number,
): Promise<any> {
  log.info(
    `[Payment Activity] Capturing authorized payment ${authorizationId}, amount: $${amount}`,
  );

  // Simular tiempo de captura
  const delay = Math.floor(Math.random() * 2000) + 300; // 0.3-2.3 segundos
  await new Promise((resolve) => setTimeout(resolve, delay));

  // Simular fallos ocasionales de captura
  const failureProbability = 8; // 8% de probabilidad
  if (Math.random() * 100 < failureProbability) {
    throw new Error("Payment capture failed - authorization may have expired");
  }

  const captureId = `cap-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  log.info(`[Payment Activity] Payment captured successfully`, {
    authorizationId,
    captureId,
    amount,
  });

  return {
    captureId,
    authorizationId,
    amount,
    status: "CAPTURED",
    gateway: "MockPaymentGateway",
    timestamp: new Date().toISOString(),
    processingTime: delay,
  };
}
