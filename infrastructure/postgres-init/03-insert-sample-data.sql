-- Script de datos de prueba para Resilience Lab
-- Conectar a la base de datos
\c resilience_lab;

-- Verificar qué tipos enum existen en la base de datos
DO $$
BEGIN
    RAISE NOTICE 'Checking existing ENUM types...';

    PERFORM
n.nspname as enum_schema,
        t.typname as enum_name,
        string_agg(e.enumlabel, ', ' order by e.enumsortorder) as enum_values
    FROM pg_type t
    JOIN pg_enum e on t.oid = e.enumtypid
    JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
    GROUP BY n.nspname, t.typname, t.oid
    ORDER BY n.nspname, t.typname;

    RAISE NOTICE 'ENUM verification complete. If you see errors about missing ENUMs, you may need to create them first.';
END $$;

-- Limpiar datos existentes de prueba (opcional)
-- DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE metadata->>'test_data' = 'true');
-- DELETE FROM orders WHERE metadata->>'test_data' = 'true';
-- DELETE FROM customers WHERE metadata->>'test_data' = 'true';
-- DELETE FROM inventory_reservations WHERE metadata->>'test_data' = 'true';

-- =============================================
-- DATOS BÁSICOS DE CLIENTES
-- =============================================

-- Insertar clientes principales
INSERT INTO customers (name, email, phone, address, preferences, status, metadata) VALUES
-- Clientes VIP
('John Doe', 'john.doe@example.com', '+1-555-0101',
 '{"street": "123 Main St", "city": "New York", "state": "NY", "zipCode": "10001", "country": "US"}',
 '{"notifications": true, "marketing": false, "language": "en", "currency": "USD", "vip": true}',
 'active'::customers_status_enum, '{"test_data": true, "category": "vip"}'),

('Jane Smith', 'jane.smith@example.com', '+1-555-0102',
 '{"street": "456 Oak Ave", "city": "Los Angeles", "state": "CA", "zipCode": "90210", "country": "US"}',
 '{"notifications": true, "marketing": true, "language": "en", "currency": "USD", "vip": true}',
 'active'::customers_status_enum, '{"test_data": true, "category": "vip"}'),

-- Clientes regulares
('Bob Johnson', 'bob.johnson@example.com', '+1-555-0103',
 '{"street": "789 Pine St", "city": "Chicago", "state": "IL", "zipCode": "60601", "country": "US"}',
 '{"notifications": false, "marketing": false, "language": "en", "currency": "USD"}',
 'active'::customers_status_enum, '{"test_data": true, "category": "regular"}'),

('Alice Brown', 'alice.brown@example.com', '+1-555-0104',
 '{"street": "321 Elm Dr", "city": "Houston", "state": "TX", "zipCode": "77001", "country": "US"}',
 '{"notifications": true, "marketing": true, "language": "en", "currency": "USD"}',
 'active'::customers_status_enum, '{"test_data": true, "category": "regular"}'),

('Charlie Wilson', 'charlie.wilson@example.com', '+1-555-0105',
 '{"street": "654 Maple Ln", "city": "Phoenix", "state": "AZ", "zipCode": "85001", "country": "US"}',
 '{"notifications": true, "marketing": false, "language": "en", "currency": "USD"}',
 'active'::customers_status_enum, '{"test_data": true, "category": "regular"}'),

-- Clientes para chaos testing
('Chaos Customer 1', 'chaos1@chaostest.com', '+1-555-9001',
 '{"street": "999 Chaos Blvd", "city": "Test City", "state": "TS", "zipCode": "99999", "country": "US"}',
 '{"notifications": false, "marketing": false, "language": "en", "currency": "USD"}',
 'active'::customers_status_enum, '{"test_data": true, "category": "chaos"}'),

('Chaos Customer 2', 'chaos2@chaostest.com', '+1-555-9002',
 '{"street": "888 Load St", "city": "Test City", "state": "TS", "zipCode": "99999", "country": "US"}',
 '{"notifications": false, "marketing": false, "language": "en", "currency": "USD"}',
 'active'::customers_status_enum, '{"test_data": true, "category": "chaos"}'),

-- Clientes inactivos para testing
('Inactive User 1', 'inactive1@example.com', '+1-555-8001',
 '{"street": "111 Inactive St", "city": "Dormant", "state": "CA", "zipCode": "90000", "country": "US"}',
 '{"notifications": false, "marketing": false, "language": "en", "currency": "USD"}',
 'inactive'::customers_status_enum, '{"test_data": true, "category": "inactive"}'),

('Suspended User', 'suspended@example.com', '+1-555-8002',
 '{"street": "222 Suspended Ave", "city": "Blocked", "state": "NY", "zipCode": "10000", "country": "US"}',
 '{"notifications": false, "marketing": false, "language": "en", "currency": "USD"}',
 'suspended'::customers_status_enum, '{"test_data": true, "category": "suspended"}');

-- =============================================
-- FUNCIÓN PARA GENERAR DATOS MASIVOS
-- =============================================

CREATE OR REPLACE FUNCTION generate_test_data(
    customer_count INTEGER DEFAULT 100,
    orders_per_customer INTEGER DEFAULT 8,
    items_per_order INTEGER DEFAULT 3
)
RETURNS TEXT AS $$
DECLARE
customer_rec RECORD;
    i INTEGER;
    j INTEGER;
    k INTEGER;
    order_number TEXT;
    order_id UUID;
    customer_id UUID;
    total_amount DECIMAL(12,2);
    subtotal_amount DECIMAL(12,2);
    tax_amount DECIMAL(12,2);
    shipping_amount DECIMAL(12,2);
    discount_amount DECIMAL(12,2);
    item_count INTEGER;
    unit_price DECIMAL(12,2);
    item_total DECIMAL(12,2);
    cities TEXT[] := ARRAY['New York', 'Los Angeles', 'Chicago', 'Houston', 'Phoenix', 'Philadelphia', 'San Antonio', 'San Diego', 'Dallas', 'San Jose'];
    states TEXT[] := ARRAY['NY', 'CA', 'IL', 'TX', 'AZ', 'PA', 'TX', 'CA', 'TX', 'CA'];
    first_names TEXT[] := ARRAY['James', 'Mary', 'John', 'Patricia', 'Robert', 'Jennifer', 'Michael', 'Linda', 'William', 'Elizabeth', 'David', 'Barbara', 'Richard', 'Susan', 'Joseph', 'Jessica', 'Thomas', 'Sarah', 'Christopher', 'Karen'];
    last_names TEXT[] := ARRAY['Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis', 'Rodriguez', 'Martinez', 'Hernandez', 'Lopez', 'Gonzalez', 'Wilson', 'Anderson', 'Thomas', 'Taylor', 'Moore', 'Jackson', 'Martin'];
    products TEXT[] := ARRAY['Laptop Pro 15"', 'Wireless Mouse', 'Mechanical Keyboard', 'USB-C Hub', 'External Monitor', 'Webcam HD', 'Headphones', 'Smartphone Case', 'Power Bank', 'Tablet Stand', 'Bluetooth Speaker', 'Smart Watch', 'Fitness Tracker', 'Wireless Charger', 'Gaming Controller'];
    order_statuses TEXT[] := ARRAY['pending', 'processing', 'confirmed', 'shipped', 'delivered', 'cancelled', 'failed'];
    payment_methods TEXT[] := ARRAY['credit_card', 'debit_card', 'paypal', 'bank_transfer'];
    payment_statuses TEXT[] := ARRAY['pending', 'processing', 'completed', 'failed', 'refunded'];
    generated_customers INTEGER := 0;
    generated_orders INTEGER := 0;
    generated_items INTEGER := 0;
    generated_reservations INTEGER := 0;
BEGIN
    RAISE NOTICE 'Starting test data generation...';

    -- Generar clientes adicionales
FOR i IN 1..customer_count LOOP
        INSERT INTO customers (
            name,
            email,
            phone,
            address,
            preferences,
            status,
            metadata
        ) VALUES (
            first_names[1 + (random() * (array_length(first_names, 1) - 1))::int] || ' ' ||
            last_names[1 + (random() * (array_length(last_names, 1) - 1))::int],
            'testcustomer' || i || '@example.com',
            '+1-555-' || LPAD(i::TEXT, 4, '0'),
            jsonb_build_object(
                'street', (100 + i) || ' Test St',
                'city', cities[1 + (random() * (array_length(cities, 1) - 1))::int],
                'state', states[1 + (random() * (array_length(states, 1) - 1))::int],
                'zipCode', LPAD((10000 + (random() * 89999)::int)::TEXT, 5, '0'),
                'country', 'US'
            ),
            jsonb_build_object(
                'notifications', random() > 0.3,
                'marketing', random() > 0.5,
                'language', 'en',
                'currency', 'USD',
                'loyalty_points', (random() * 1000)::int
            ),
            CASE
                WHEN random() < 0.05 THEN 'inactive'::customers_status_enum
                WHEN random() < 0.02 THEN 'suspended'::customers_status_enum
                ELSE 'active'::customers_status_enum
            END,
            jsonb_build_object(
                'test_data', true,
                'batch', 'generated',
                'generation_date', CURRENT_TIMESTAMP
            )
        ) RETURNING id INTO customer_id;

        generated_customers := generated_customers + 1;

        -- Generar órdenes para cada cliente
FOR j IN 1..orders_per_customer LOOP
            -- Generar número de orden único
            order_number := 'ORD-' || TO_CHAR(NOW() - INTERVAL '1 day' * (random() * 365), 'YYYYMMDD') || '-' ||
                           LPAD((random() * 99999)::INTEGER::TEXT, 5, '0');

            -- Calcular montos base
            subtotal_amount := (random() * 800 + 50)::DECIMAL(12,2);
            tax_amount := (subtotal_amount * 0.08)::DECIMAL(12,2);
            shipping_amount := CASE
                WHEN subtotal_amount > 100 THEN 0
                ELSE (random() * 20 + 5)::DECIMAL(12,2)
END;
            discount_amount := CASE
                WHEN random() < 0.3 THEN (subtotal_amount * random() * 0.15)::DECIMAL(12,2)
                ELSE 0
END;
            total_amount := subtotal_amount + tax_amount + shipping_amount - discount_amount;

INSERT INTO orders (
    "orderNumber",
    "customerId",
    "subtotalAmount",
    "totalAmount",
    "taxAmount",
    "shippingAmount",
    "discountAmount",
    status,
    "paymentStatus",
    "paymentMethod",
    "transactionId",
    "shippingAddress",
    "trackingNumber",
    "estimatedDelivery",
    "actualDelivery",
    notes,
    metadata,
    "createdAt"
) VALUES (
             order_number,
             customer_id,
             subtotal_amount,
             total_amount,
             tax_amount,
             shipping_amount,
             discount_amount,
             CASE
                 WHEN RANDOM() < 0.05 THEN 'failed'::orders_status_enum
                 WHEN RANDOM() < 0.10 THEN 'cancelled'::orders_status_enum
                 WHEN RANDOM() < 0.20 THEN 'processing'::orders_status_enum
                 WHEN RANDOM() < 0.60 THEN 'delivered'::orders_status_enum
                 WHEN RANDOM() < 0.80 THEN 'shipped'::orders_status_enum
                 ELSE 'pending'::orders_status_enum
                 END,
             CASE
                 WHEN RANDOM() < 0.05 THEN 'failed'::orders_paymentstatus_enum
                 WHEN RANDOM() < 0.10 THEN 'refunded'::orders_paymentstatus_enum
                 WHEN RANDOM() < 0.85 THEN 'completed'::orders_paymentstatus_enum
                 ELSE 'processing'::orders_paymentstatus_enum
                 END,
             CASE
                 WHEN RANDOM() < 0.7 THEN 'credit_card'::orders_paymentmethod_enum
                 WHEN RANDOM() < 0.85 THEN 'debit_card'::orders_paymentmethod_enum
                 WHEN RANDOM() < 0.95 THEN 'paypal'::orders_paymentmethod_enum
                 ELSE 'bank_transfer'::orders_paymentmethod_enum
                 END,
             'txn_' || gen_random_uuid()::TEXT,
             jsonb_build_object(
                     'street', (200 + j) || ' Shipping St',
                     'city', cities[1 + (random() * (array_length(cities, 1) - 1))::int],
                     'state', states[1 + (random() * (array_length(states, 1) - 1))::int],
                     'zipCode', LPAD((10000 + (random() * 89999)::int)::TEXT, 5, '0'),
                     'country', 'US'
             ),
             CASE WHEN random() < 0.7 THEN 'TRK' || LPAD((random() * 999999999)::BIGINT::TEXT, 9, '0') ELSE NULL END,
             NOW() + INTERVAL '1 day' * (random() * 14 + 1),
             CASE WHEN random() < 0.6 THEN NOW() + INTERVAL '1 day' * (random() * 10) ELSE NULL END,
             jsonb_build_object(
                     'special_instructions', 'Leave at door',
                     'gift_message', CASE WHEN random() < 0.2 THEN 'Happy Birthday!' ELSE NULL END
             ),
             jsonb_build_object(
                     'test_data', true,
                     'generated', true,
                     'promotion_code', CASE WHEN random() < 0.3 THEN 'SAVE10' ELSE NULL END
             ),
             NOW() - INTERVAL '1 day' * (random() * 365)
         ) RETURNING id INTO order_id;

generated_orders := generated_orders + 1;

            -- Agregar items a cada orden
            item_count := (random() * (items_per_order - 1) + 1)::INTEGER;
FOR k IN 1..item_count LOOP
                unit_price := (random() * 200 + 10)::DECIMAL(12,2);
                item_total := unit_price * (random() * 3 + 1)::INTEGER;

INSERT INTO order_items (
    "orderId",
    "productId",
    "productName",
    "productSku",
    quantity,
    "unitPrice",
    "totalPrice",
    "discountAmount",
    "taxAmount",
    "productSnapshot",
    customizations,
    metadata
) VALUES (
             order_id,
             'prod-' || (random() * 1000 + 1)::INTEGER,
             products[1 + (random() * (array_length(products, 1) - 1))::int],
             'SKU-' || LPAD((random() * 99999)::INTEGER::TEXT, 5, '0'),
             (random() * 3 + 1)::INTEGER,
             unit_price,
             item_total,
             CASE WHEN random() < 0.2 THEN (item_total * random() * 0.1)::DECIMAL(12,2) ELSE 0 END,
             (item_total * 0.08)::DECIMAL(12,2),
             jsonb_build_object(
                     'category', 'Electronics',
                     'brand', 'TechBrand',
                     'weight', (random() * 5 + 0.1)::DECIMAL(4,2),
                     'dimensions', jsonb_build_object(
                             'length', (random() * 20 + 5)::DECIMAL(4,1),
                             'width', (random() * 15 + 3)::DECIMAL(4,1),
                             'height', (random() * 10 + 1)::DECIMAL(4,1)
                                   )
             ),
             jsonb_build_object(
                     'color', CASE
                                  WHEN random() < 0.25 THEN 'Black'
                                  WHEN random() < 0.5 THEN 'White'
                                  WHEN random() < 0.75 THEN 'Silver'
                                  ELSE 'Blue'
                 END,
                     'warranty', '1 year'
             ),
             jsonb_build_object(
                     'test_data', true,
                     'supplier_id', 'SUP-' || (random() * 50 + 1)::INTEGER
             )
         );

generated_items := generated_items + 1;
END LOOP;

            -- Crear reservas de inventario para algunos items
            IF random() < 0.4 THEN
                INSERT INTO inventory_reservations (
                    "orderId",
                    "productId",
                    quantity,
                    status,
                    "expiresAt",
                    reason,
                    "reservedBy",
                    metadata
                ) VALUES (
                    order_number,
                    'prod-' || (random() * 1000 + 1)::INTEGER,
                    (random() * 5 + 1)::INTEGER,
                    CASE
                        WHEN random() < 0.7 THEN 'reserved'::inventory_reservations_status_enum
                        WHEN random() < 0.85 THEN 'confirmed'::inventory_reservations_status_enum
                        WHEN random() < 0.95 THEN 'released'::inventory_reservations_status_enum
                        ELSE 'expired'::inventory_reservations_status_enum
                    END,
                    NOW() + INTERVAL '1 hour' * (random() * 48 + 1),
                    'Order reservation',
                    'system_auto',
                    jsonb_build_object(
                        'test_data', true,
                        'auto_generated', true
                    )
                );

                generated_reservations := generated_reservations + 1;
END IF;
END LOOP;

        -- Mostrar progreso cada 50 clientes
        IF i % 50 = 0 THEN
            RAISE NOTICE 'Generated % customers...', i;
END IF;
END LOOP;

    RAISE NOTICE 'Test data generation completed successfully!';

RETURN format('✅ Generated:
    - %s customers
    - %s orders
    - %s order items
    - %s inventory reservations

    Total records created: %s',
              generated_customers,
              generated_orders,
              generated_items,
              generated_reservations,
              generated_customers + generated_orders + generated_items + generated_reservations
       );
END;
$$ LANGUAGE plpgsql;

-- =============================================
-- EJECUTAR GENERACIÓN DE DATOS
-- =============================================

-- Generar datos de prueba (ajusta los números según necesites)
SELECT generate_test_data(1000, 10, 4);  -- 200 clientes, 10 órdenes cada uno, 4 items por orden

-- =============================================
-- DATOS ESPECÍFICOS PARA TESTING
-- =============================================

-- Crear reservas de inventario adicionales para testing de expiración
INSERT INTO inventory_reservations ("orderId", "productId", quantity, status, "expiresAt", reason, metadata)
SELECT
    'test-order-' || generate_series,
    'prod-' || (generate_series % 50 + 1),
    (random() * 5 + 1)::INTEGER,
    CASE
        WHEN generate_series % 4 = 0 THEN 'expired'::inventory_reservations_status_enum
        WHEN generate_series % 4 = 1 THEN 'released'::inventory_reservations_status_enum
        ELSE 'reserved'::inventory_reservations_status_enum
        END,
    CASE
        WHEN generate_series % 4 = 0 THEN NOW() - INTERVAL '1 hour'  -- Expiradas
    ELSE NOW() + INTERVAL '30 minutes' * (random() * 2 + 1)      -- Futuras
END,
    'Batch test reservation',
    '{"test_data": true, "batch": "reservation_test"}'::JSONB
FROM generate_series(1, 50);

-- =============================================
-- ESTADÍSTICAS DE DATOS GENERADOS
-- =============================================

-- Mostrar resumen de datos creados
SELECT
    'SUMMARY' as category,
    'Total customers' as metric,
    COUNT(*)::TEXT as value
FROM customers
WHERE metadata->>'test_data' = 'true'

UNION ALL

SELECT
    'SUMMARY',
    'Total orders',
    COUNT(*)::TEXT
FROM orders
WHERE metadata->>'test_data' = 'true'

UNION ALL

SELECT
    'SUMMARY',
    'Total order items',
    COUNT(*)::TEXT
FROM order_items oi
         JOIN orders o ON oi."orderId" = o.id
WHERE o.metadata->>'test_data' = 'true'

UNION ALL

SELECT
    'SUMMARY',
    'Total reservations',
    COUNT(*)::TEXT
FROM inventory_reservations
WHERE metadata->>'test_data' = 'true'

UNION ALL

SELECT
    'CUSTOMERS',
    'Active customers',
    COUNT(*)::TEXT
FROM customers
WHERE metadata->>'test_data' = 'true' AND status = 'active'

UNION ALL

SELECT
    'ORDERS',
    'Completed orders',
    COUNT(*)::TEXT
FROM orders
WHERE metadata->>'test_data' = 'true' AND status = 'delivered'

UNION ALL

SELECT
    'ORDERS',
    'Total revenue',
    '$' || ROUND(SUM("totalAmount"), 2)::TEXT
FROM orders
WHERE metadata->>'test_data' = 'true' AND status != 'cancelled';

-- =============================================
-- CONFIGURACIÓN FINAL
-- =============================================

-- Actualizar estadísticas de la base de datos
ANALYZE customers;
ANALYZE orders;
ANALYZE order_items;
ANALYZE inventory_reservations;

-- Mostrar configuración final
SELECT 'Test data generation completed!' as status;