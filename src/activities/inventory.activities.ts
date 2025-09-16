import { log } from "@temporalio/activity";

// Mock inventory database
const mockInventory = new Map([
  ["item1", { stock: 100, reserved: 0, name: "Premium Headphones" }],
  ["item2", { stock: 50, reserved: 0, name: "Wireless Mouse" }],
  ["item3", { stock: 25, reserved: 0, name: "USB-C Cable" }],
  ["item4", { stock: 5, reserved: 0, name: "Limited Edition Keyboard" }],
  ["item5", { stock: 0, reserved: 0, name: "Out of Stock Item" }],
]);

function getRandomDelay(): number {
  return Math.floor(Math.random() * 3000) + 500; // 0.5-3.5 segundos
}

function simulateRandomFailure(stage: string, probability: number = 30): void {
  const shouldFail = Math.random() * 100 < probability;
  if (shouldFail) {
    log.info(`[Inventory Activity] Random failure in ${stage}`);
    throw new Error(`Random ${stage} failure - inventory service unavailable`);
  }
}

// Reservar inventario
export async function reserveInventory(
  orderId: string,
  items: any[],
  failureProbability: number = 30,
): Promise<any> {
  log.info(`[Inventory Activity] Reserving inventory for order ${orderId}`, {
    itemCount: items.length,
    items: items.map((i) => ({ id: i.id, quantity: i.quantity })),
  });

  // Simular tiempo de procesamiento
  const delay = getRandomDelay();
  log.info(`[Inventory Activity] Inventory reservation delay: ${delay}ms`);
  await new Promise((resolve) => setTimeout(resolve, delay));

  // Simular fallos de servicio
  simulateRandomFailure("inventory_service", failureProbability);

  const reservationDetails = [];
  const unavailableItems = [];

  // Verificar disponibilidad de cada item
  for (const item of items) {
    const itemId = item.id || `item${Math.floor(Math.random() * 5) + 1}`;
    const quantity = item.quantity || 1;

    // Obtener info del inventario (mock)
    const inventoryInfo = mockInventory.get(itemId) || {
      stock: Math.floor(Math.random() * 20),
      reserved: 0,
      name: `Product ${itemId}`,
    };

    const availableStock = inventoryInfo.stock - inventoryInfo.reserved;

    if (availableStock < quantity) {
      unavailableItems.push({
        itemId,
        requested: quantity,
        available: availableStock,
        name: inventoryInfo.name,
      });
    } else {
      // Reservar el stock
      inventoryInfo.reserved += quantity;
      mockInventory.set(itemId, inventoryInfo);

      reservationDetails.push({
        itemId,
        name: inventoryInfo.name,
        quantity,
        reservedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(), // 30 minutos
      });
    }
  }

  // Si hay items no disponibles, fallar la reserva completa
  if (unavailableItems.length > 0) {
    // Revertir reservas hechas
    for (const detail of reservationDetails) {
      const inventoryInfo = mockInventory.get(detail.itemId);
      if (inventoryInfo) {
        inventoryInfo.reserved -= detail.quantity;
        mockInventory.set(detail.itemId, inventoryInfo);
      }
    }

    const errorMessage = `Insufficient inventory for ${unavailableItems.length} items`;
    log.warn(`[Inventory Activity] ${errorMessage}`, { unavailableItems });
    throw new Error(
      `${errorMessage}: ${unavailableItems.map((i) => i.itemId).join(", ")}`,
    );
  }

  const reservationId = `rsv-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  log.info(
    `[Inventory Activity] Inventory reserved successfully for order ${orderId}`,
    {
      reservationId,
      itemsReserved: reservationDetails.length,
    },
  );

  return {
    reservationId,
    orderId,
    items: reservationDetails,
    status: "RESERVED",
    timestamp: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    processingTime: delay,
  };
}

// Liberar inventario reservado (compensación)
export async function releaseInventory(
  orderId: string,
  items: any[],
  reason: string = "Order cancelled",
): Promise<any> {
  log.info(`[Inventory Activity] Releasing inventory for order ${orderId}`, {
    itemCount: items.length,
    reason,
  });

  // Simular tiempo de procesamiento (más rápido que reserva)
  const delay = Math.floor(Math.random() * 2000) + 200; // 0.2-2.2 segundos
  log.info(`[Inventory Activity] Inventory release delay: ${delay}ms`);
  await new Promise((resolve) => setTimeout(resolve, delay));

  const releaseDetails = [];

  // Liberar cada item
  for (const item of items) {
    const itemId = item.id || `item${Math.floor(Math.random() * 5) + 1}`;
    const quantity = item.quantity || 1;

    const inventoryInfo = mockInventory.get(itemId);
    if (inventoryInfo) {
      // Liberar la reserva
      const releaseQuantity = Math.min(quantity, inventoryInfo.reserved);
      inventoryInfo.reserved -= releaseQuantity;
      mockInventory.set(itemId, inventoryInfo);

      releaseDetails.push({
        itemId,
        name: inventoryInfo.name,
        quantityReleased: releaseQuantity,
        releasedAt: new Date().toISOString(),
      });

      log.info(
        `[Inventory Activity] Released ${releaseQuantity} units of ${itemId}`,
      );
    }
  }

  const releaseId = `rel-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  log.info(
    `[Inventory Activity] Inventory released successfully for order ${orderId}`,
    {
      releaseId,
      itemsReleased: releaseDetails.length,
    },
  );

  return {
    releaseId,
    orderId,
    items: releaseDetails,
    reason,
    status: "RELEASED",
    timestamp: new Date().toISOString(),
    processingTime: delay,
  };
}

// Confirmar inventario (commit de la reserva)
export async function confirmInventory(
  reservationId: string,
  orderId: string,
): Promise<any> {
  log.info(
    `[Inventory Activity] Confirming inventory reservation ${reservationId} for order ${orderId}`,
  );

  // Simular tiempo de procesamiento
  const delay = Math.floor(Math.random() * 2000) + 300;
  await new Promise((resolve) => setTimeout(resolve, delay));

  // Simular fallo ocasional
  const failureProbability = 5; // 5% chance
  if (Math.random() * 100 < failureProbability) {
    throw new Error(
      "Inventory confirmation failed - system temporarily unavailable",
    );
  }

  const confirmationId = `conf-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  log.info(`[Inventory Activity] Inventory confirmed successfully`, {
    reservationId,
    confirmationId,
    orderId,
  });

  return {
    confirmationId,
    reservationId,
    orderId,
    status: "CONFIRMED",
    timestamp: new Date().toISOString(),
    processingTime: delay,
  };
}

// Actualizar stock (para restock o ajustes)
export async function updateStock(
  itemId: string,
  quantityChange: number,
  reason: string = "Manual adjustment",
): Promise<any> {
  log.info(`[Inventory Activity] Updating stock for item ${itemId}`, {
    quantityChange,
    reason,
  });

  const delay = Math.floor(Math.random() * 1500) + 200;
  await new Promise((resolve) => setTimeout(resolve, delay));

  let inventoryInfo = mockInventory.get(itemId);
  if (!inventoryInfo) {
    inventoryInfo = {
      stock: 0,
      reserved: 0,
      name: `Product ${itemId}`,
    };
  }

  const previousStock = inventoryInfo.stock;
  inventoryInfo.stock = Math.max(0, inventoryInfo.stock + quantityChange);
  mockInventory.set(itemId, inventoryInfo);

  log.info(`[Inventory Activity] Stock updated for item ${itemId}`, {
    previousStock,
    newStock: inventoryInfo.stock,
    quantityChange,
  });

  return {
    itemId,
    previousStock,
    newStock: inventoryInfo.stock,
    quantityChange,
    reason,
    timestamp: new Date().toISOString(),
    processingTime: delay,
  };
}

// Verificar disponibilidad
export async function checkAvailability(itemIds: string[]): Promise<any> {
  log.info(
    `[Inventory Activity] Checking availability for ${itemIds.length} items`,
  );

  const delay = Math.floor(Math.random() * 1000) + 100;
  await new Promise((resolve) => setTimeout(resolve, delay));

  const availability = itemIds.map((itemId) => {
    const inventoryInfo = mockInventory.get(itemId) || {
      stock: 0,
      reserved: 0,
      name: `Product ${itemId}`,
    };

    const available = inventoryInfo.stock - inventoryInfo.reserved;

    return {
      itemId,
      name: inventoryInfo.name,
      totalStock: inventoryInfo.stock,
      reserved: inventoryInfo.reserved,
      available,
      inStock: available > 0,
    };
  });

  log.info(`[Inventory Activity] Availability check completed`, {
    totalItems: itemIds.length,
    inStock: availability.filter((a) => a.inStock).length,
    outOfStock: availability.filter((a) => !a.inStock).length,
  });

  return {
    availability,
    timestamp: new Date().toISOString(),
    processingTime: delay,
  };
}

// Obtener estado del inventario
export async function getInventoryStatus(): Promise<any> {
  log.info("[Inventory Activity] Getting inventory status");

  const delay = Math.floor(Math.random() * 500) + 100;
  await new Promise((resolve) => setTimeout(resolve, delay));

  const inventoryStatus = Array.from(mockInventory.entries()).map(
    ([itemId, info]) => ({
      itemId,
      name: info.name,
      totalStock: info.stock,
      reserved: info.reserved,
      available: info.stock - info.reserved,
    }),
  );

  const totalItems = inventoryStatus.length;
  const totalStock = inventoryStatus.reduce(
    (sum, item) => sum + item.totalStock,
    0,
  );
  const totalReserved = inventoryStatus.reduce(
    (sum, item) => sum + item.reserved,
    0,
  );
  const lowStockItems = inventoryStatus.filter(
    (item) => item.available < 10,
  ).length;

  log.info("[Inventory Activity] Inventory status retrieved", {
    totalItems,
    totalStock,
    totalReserved,
    lowStockItems,
  });

  return {
    summary: {
      totalItems,
      totalStock,
      totalReserved,
      availableStock: totalStock - totalReserved,
      lowStockItems,
    },
    items: inventoryStatus,
    timestamp: new Date().toISOString(),
    processingTime: delay,
  };
}
