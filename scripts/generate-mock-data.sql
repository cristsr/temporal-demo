-- ================================================
-- SCRIPT GENERADOR DE DATA MOCK PARA VANTI E-COMMERCE
-- ================================================
-- Configura la cantidad de registros que quieres generar
-- Modificar estas variables según tus necesidades

-- CONFIGURACIÓN DE CANTIDAD DE REGISTROS
-- Cambia estos valores para generar más o menos data
\set customers_count 1000
\set products_count 200
\set orders_count 2000
\set max_order_items 5  -- máximo items por orden

-- ================================================
-- LIMPIEZA INICIAL (OPCIONAL)
-- ================================================
-- Descomenta las siguientes líneas si quieres limpiar la base antes de insertar
-- TRUNCATE TABLE inventory_reservations CASCADE;
-- TRUNCATE TABLE order_items CASCADE;
-- TRUNCATE TABLE orders CASCADE;
-- TRUNCATE TABLE products CASCADE;
-- TRUNCATE TABLE customers CASCADE;

-- Reset de secuencias
-- ALTER SEQUENCE customers_id_seq RESTART WITH 1;
-- ALTER SEQUENCE products_id_seq RESTART WITH 1;
-- ALTER SEQUENCE orders_id_seq RESTART WITH 1;
-- ALTER SEQUENCE order_items_id_seq RESTART WITH 1;
-- ALTER SEQUENCE inventory_reservations_id_seq RESTART WITH 1;

-- ================================================
-- INSERCIÓN DE CUSTOMERS (CLIENTES)
-- ================================================
INSERT INTO customers (email, name, phone, created_at, updated_at)
SELECT
    'cliente' || generate_series || '@vanti.com.co' as email,
    CASE
        WHEN generate_series % 10 = 0 THEN 'María ' || CASE (generate_series % 5)
            WHEN 0 THEN 'García'
            WHEN 1 THEN 'Rodríguez'
            WHEN 2 THEN 'López'
            WHEN 3 THEN 'Martínez'
            ELSE 'González'
        END
        WHEN generate_series % 10 = 1 THEN 'Juan ' || CASE (generate_series % 5)
            WHEN 0 THEN 'Pérez'
            WHEN 1 THEN 'Sánchez'
            WHEN 2 THEN 'Ramírez'
            WHEN 3 THEN 'Torres'
            ELSE 'Flores'
        END
        WHEN generate_series % 10 = 2 THEN 'Ana ' || CASE (generate_series % 5)
            WHEN 0 THEN 'Morales'
            WHEN 1 THEN 'Jiménez'
            WHEN 2 THEN 'Ruiz'
            WHEN 3 THEN 'Hernández'
            ELSE 'Díaz'
        END
        WHEN generate_series % 10 = 3 THEN 'Carlos ' || CASE (generate_series % 5)
            WHEN 0 THEN 'Castro'
            WHEN 1 THEN 'Vargas'
            WHEN 2 THEN 'Herrera'
            WHEN 3 THEN 'Mendoza'
            ELSE 'Silva'
        END
        WHEN generate_series % 10 = 4 THEN 'Luisa ' || CASE (generate_series % 5)
            WHEN 0 THEN 'Rojas'
            WHEN 1 THEN 'Moreno'
            WHEN 2 THEN 'Álvarez'
            WHEN 3 THEN 'Gómez'
            ELSE 'Vásquez'
        END
        WHEN generate_series % 10 = 5 THEN 'Pedro ' || CASE (generate_series % 5)
            WHEN 0 THEN 'Cárdenas'
            WHEN 1 THEN 'Valencia'
            WHEN 2 THEN 'Montoya'
            WHEN 3 THEN 'Aguirre'
            ELSE 'Ríos'
        END
        WHEN generate_series % 10 = 6 THEN 'Carmen ' || CASE (generate_series % 5)
            WHEN 0 THEN 'Ospina'
            WHEN 1 THEN 'Mejía'
            WHEN 2 THEN 'Franco'
            WHEN 3 THEN 'Salazar'
            ELSE 'Restrepo'
        END
        WHEN generate_series % 10 = 7 THEN 'Miguel ' || CASE (generate_series % 5)
            WHEN 0 THEN 'Arango'
            WHEN 1 THEN 'Betancur'
            WHEN 2 THEN 'Castaño'
            WHEN 3 THEN 'Duque'
            ELSE 'Echeverri'
        END
        WHEN generate_series % 10 = 8 THEN 'Claudia ' || CASE (generate_series % 5)
            WHEN 0 THEN 'Gil'
            WHEN 1 THEN 'Henao'
            WHEN 2 THEN 'Londoño'
            WHEN 3 THEN 'Muñoz'
            ELSE 'Ochoa'
        END
        ELSE 'Andrés ' || CASE (generate_series % 5)
            WHEN 0 THEN 'Patiño'
            WHEN 1 THEN 'Quintero'
            WHEN 2 THEN 'Ramos'
            WHEN 3 THEN 'Suárez'
            ELSE 'Tabares'
        END
    END as name,
    CASE
        WHEN generate_series % 3 = 0 THEN '+57 300' || (1000000 + (generate_series % 9000000))::text
        WHEN generate_series % 3 = 1 THEN '+57 301' || (1000000 + (generate_series % 9000000))::text
        ELSE '+57 310' || (1000000 + (generate_series % 9000000))::text
    END as phone,
    NOW() - INTERVAL '1 day' * (generate_series % 365) as created_at,
    NOW() - INTERVAL '1 day' * (generate_series % 30) as updated_at
FROM generate_series(1, :customers_count);

-- ================================================
-- INSERCIÓN DE PRODUCTS (PRODUCTOS VANTI)
-- ================================================
INSERT INTO products (name, price, stock_quantity, description, created_at, updated_at)
SELECT
    CASE
        -- Servicios de gas natural
        WHEN generate_series % 20 = 0 THEN 'Conexión Gas Natural Residencial'
        WHEN generate_series % 20 = 1 THEN 'Conexión Gas Natural Comercial'
        WHEN generate_series % 20 = 2 THEN 'Conexión Gas Natural Industrial'
        WHEN generate_series % 20 = 3 THEN 'Reconexión Servicio Gas'
        WHEN generate_series % 20 = 4 THEN 'Instalación Medidor Gas'

        -- Servicios de energía
        WHEN generate_series % 20 = 5 THEN 'Conexión Energía Eléctrica Residencial'
        WHEN generate_series % 20 = 6 THEN 'Conexión Energía Eléctrica Comercial'
        WHEN generate_series % 20 = 7 THEN 'Aumento Carga Eléctrica'
        WHEN generate_series % 20 = 8 THEN 'Reconexión Servicio Eléctrico'
        WHEN generate_series % 20 = 9 THEN 'Instalación Medidor Inteligente'

        -- Mantenimiento y reparaciones
        WHEN generate_series % 20 = 10 THEN 'Mantenimiento Red Gas'
        WHEN generate_series % 20 = 11 THEN 'Reparación Acometida Eléctrica'
        WHEN generate_series % 20 = 12 THEN 'Revisión Técnica Instalaciones'
        WHEN generate_series % 20 = 13 THEN 'Certificación Instalaciones Gas'
        WHEN generate_series % 20 = 14 THEN 'Inspección Técnica Energía'

        -- Servicios adicionales
        WHEN generate_series % 20 = 15 THEN 'Servicio Técnico Emergencia'
        WHEN generate_series % 20 = 16 THEN 'Consultoría Eficiencia Energética'
        WHEN generate_series % 20 = 17 THEN 'Auditoría Consumo Energético'
        WHEN generate_series % 20 = 18 THEN 'Capacitación Uso Seguro Gas'
        ELSE 'Servicio Personalizado Vanti'
    END as name,

    CASE
        -- Precios basados en tipos de servicio
        WHEN generate_series % 20 IN (0,1,2,5,6) THEN (150000 + (generate_series % 500000))::decimal  -- Conexiones
        WHEN generate_series % 20 IN (3,4,8,9) THEN (80000 + (generate_series % 120000))::decimal      -- Reconexiones/Medidores
        WHEN generate_series % 20 IN (7,10,11,12) THEN (200000 + (generate_series % 800000))::decimal  -- Aumentos/Mantenimiento
        WHEN generate_series % 20 IN (13,14,17) THEN (120000 + (generate_series % 180000))::decimal     -- Inspecciones/Auditorías
        WHEN generate_series % 20 = 15 THEN (300000 + (generate_series % 700000))::decimal              -- Emergencias
        ELSE (100000 + (generate_series % 400000))::decimal                                             -- Otros
    END as price,

    CASE
        -- Stock infinito para servicios
        WHEN generate_series % 20 IN (0,1,2,3,4,5,6,7,8,9,15,16,17,18,19) THEN 999999
        -- Stock limitado para mantenimientos programados
        ELSE (50 + (generate_series % 950))
    END as stock_quantity,

    CASE
        WHEN generate_series % 20 = 0 THEN 'Servicio de conexión de gas natural para uso residencial. Incluye instalación completa y certificación.'
        WHEN generate_series % 20 = 1 THEN 'Conexión de gas natural para establecimientos comerciales. Certificación RETIE incluida.'
        WHEN generate_series % 20 = 2 THEN 'Servicio especializado de conexión de gas natural para uso industrial de gran escala.'
        WHEN generate_series % 20 = 3 THEN 'Reconexión rápida del servicio de gas natural tras suspensión por mora o mantenimiento.'
        WHEN generate_series % 20 = 4 THEN 'Instalación y configuración de medidor de gas natural con tecnología de última generación.'
        WHEN generate_series % 20 = 5 THEN 'Conexión eléctrica residencial con todas las certificaciones y garantías Vanti.'
        WHEN generate_series % 20 = 6 THEN 'Servicio de conexión eléctrica para locales comerciales y oficinas.'
        WHEN generate_series % 20 = 7 THEN 'Incremento de capacidad eléctrica para mayor demanda energética.'
        WHEN generate_series % 20 = 8 THEN 'Reconexión inmediata del servicio eléctrico tras suspensión temporal.'
        WHEN generate_series % 20 = 9 THEN 'Instalación de medidor inteligente con lectura remota y monitoreo en tiempo real.'
        WHEN generate_series % 20 = 10 THEN 'Mantenimiento preventivo y correctivo de redes de distribución de gas.'
        WHEN generate_series % 20 = 11 THEN 'Reparación especializada de acometidas eléctricas residenciales y comerciales.'
        WHEN generate_series % 20 = 12 THEN 'Revisión técnica completa de instalaciones internas de gas y electricidad.'
        WHEN generate_series % 20 = 13 THEN 'Certificación oficial de instalaciones de gas natural según normativa vigente.'
        WHEN generate_series % 20 = 14 THEN 'Inspección técnica especializada de sistemas eléctricos industriales.'
        WHEN generate_series % 20 = 15 THEN 'Servicio técnico de emergencia 24/7 para incidencias críticas.'
        WHEN generate_series % 20 = 16 THEN 'Consultoría especializada en eficiencia energética y optimización de consumos.'
        WHEN generate_series % 20 = 17 THEN 'Auditoría completa de consumo energético con plan de mejoras personalizado.'
        WHEN generate_series % 20 = 18 THEN 'Capacitación en uso seguro y eficiente de instalaciones de gas natural.'
        ELSE 'Servicio personalizado según necesidades específicas del cliente.'
    END as description,

    NOW() - INTERVAL '1 day' * (generate_series % 180) as created_at,
    NOW() - INTERVAL '1 day' * (generate_series % 30) as updated_at
FROM generate_series(1, :products_count);

-- ================================================
-- INSERCIÓN DE ORDERS (ÓRDENES)
-- ================================================
INSERT INTO orders (customer_id, status, total_amount, workflow_id, workflow_run_id, payment_id, shipping_address, metadata, created_at, updated_at)
SELECT
    -- Customer ID aleatorio válido
    (1 + (generate_series % :customers_count)) as customer_id,

    -- Estado distribuido realísticamente
    CASE
        WHEN generate_series % 100 < 15 THEN 'pending'
        WHEN generate_series % 100 < 25 THEN 'processing'
        WHEN generate_series % 100 < 35 THEN 'inventory_reserved'
        WHEN generate_series % 100 < 45 THEN 'payment_processing'
        WHEN generate_series % 100 < 60 THEN 'payment_completed'
        WHEN generate_series % 100 < 70 THEN 'ready_to_ship'
        WHEN generate_series % 100 < 85 THEN 'shipped'
        WHEN generate_series % 100 < 95 THEN 'delivered'
        WHEN generate_series % 100 < 98 THEN 'cancelled'
        ELSE 'failed'
    END::varchar as status,

    -- Total amount (se calculará después con los items)
    (200000 + (generate_series % 2000000))::decimal as total_amount,

    -- Workflow IDs realistas
    'order-workflow-' || generate_series || '-' || extract(epoch from now())::bigint as workflow_id,
    'run-' || generate_series || '-' || (generate_series % 1000) as workflow_run_id,

    -- Payment ID para órdenes que han llegado a pago
    CASE
        WHEN generate_series % 100 >= 35 THEN 'pay_' || generate_series || '_' || (generate_series % 9999)
        ELSE NULL
    END as payment_id,

    -- Direcciones colombianas realistas
    CASE
        WHEN generate_series % 15 = 0 THEN 'Calle ' || (1 + generate_series % 200) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Bogotá D.C.'
        WHEN generate_series % 15 = 1 THEN 'Carrera ' || (1 + generate_series % 150) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Medellín, Antioquia'
        WHEN generate_series % 15 = 2 THEN 'Avenida ' || (1 + generate_series % 100) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Cali, Valle del Cauca'
        WHEN generate_series % 15 = 3 THEN 'Transversal ' || (1 + generate_series % 50) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Barranquilla, Atlántico'
        WHEN generate_series % 15 = 4 THEN 'Diagonal ' || (1 + generate_series % 80) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Cartagena, Bolívar'
        WHEN generate_series % 15 = 5 THEN 'Calle ' || (1 + generate_series % 120) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Bucaramanga, Santander'
        WHEN generate_series % 15 = 6 THEN 'Carrera ' || (1 + generate_series % 90) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Pereira, Risaralda'
        WHEN generate_series % 15 = 7 THEN 'Avenida ' || (1 + generate_series % 70) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Manizales, Caldas'
        WHEN generate_series % 15 = 8 THEN 'Calle ' || (1 + generate_series % 110) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Ibagué, Tolima'
        WHEN generate_series % 15 = 9 THEN 'Carrera ' || (1 + generate_series % 85) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Santa Marta, Magdalena'
        WHEN generate_series % 15 = 10 THEN 'Calle ' || (1 + generate_series % 95) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Neiva, Huila'
        WHEN generate_series % 15 = 11 THEN 'Avenida ' || (1 + generate_series % 60) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Villavicencio, Meta'
        WHEN generate_series % 15 = 12 THEN 'Carrera ' || (1 + generate_series % 75) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Pasto, Nariño'
        WHEN generate_series % 15 = 13 THEN 'Calle ' || (1 + generate_series % 105) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Armenia, Quindío'
        ELSE 'Carrera ' || (1 + generate_series % 130) || ' #' || (1 + generate_series % 99) || '-' || (1 + generate_series % 99) || ', Cúcuta, Norte de Santander'
    END as shipping_address,

    -- Metadata JSON realista
    ('{"source": "' ||
        CASE
            WHEN generate_series % 4 = 0 THEN 'web'
            WHEN generate_series % 4 = 1 THEN 'mobile_app'
            WHEN generate_series % 4 = 2 THEN 'call_center'
            ELSE 'office'
        END ||
        '", "priority": "' ||
        CASE
            WHEN generate_series % 10 = 0 THEN 'high'
            WHEN generate_series % 10 < 3 THEN 'medium'
            ELSE 'normal'
        END ||
        '", "service_type": "' ||
        CASE
            WHEN generate_series % 3 = 0 THEN 'gas'
            WHEN generate_series % 3 = 1 THEN 'electricity'
            ELSE 'maintenance'
        END ||
        '", "scheduled_date": "' || (NOW() + INTERVAL '1 day' * (1 + generate_series % 30))::date ||
        '", "customer_notes": "' ||
        CASE
            WHEN generate_series % 5 = 0 THEN 'Servicio urgente requerido'
            WHEN generate_series % 5 = 1 THEN 'Coordinar con portería del edificio'
            WHEN generate_series % 5 = 2 THEN 'Cliente disponible entre 8am-5pm'
            WHEN generate_series % 5 = 3 THEN 'Revisar instalaciones previas'
            ELSE 'Sin observaciones especiales'
        END ||
        '"}')::jsonb as metadata,

    -- Fechas realistas
    NOW() - INTERVAL '1 day' * (generate_series % 90) as created_at,
    NOW() - INTERVAL '1 day' * (generate_series % 30) as updated_at
FROM generate_series(1, :orders_count);

-- ================================================
-- INSERCIÓN DE ORDER_ITEMS (ITEMS DE ÓRDENES)
-- ================================================
INSERT INTO order_items (order_id, product_id, quantity, unit_price, total_price)
SELECT
    order_id,
    product_id,
    quantity,
    unit_price,
    (quantity * unit_price) as total_price
FROM (
    SELECT
        o.id as order_id,
        (1 + (random() * (:products_count - 1))::int) as product_id,
        (1 + (random() * 3)::int) as quantity,  -- 1-4 items por orden
        p.price as unit_price
    FROM orders o
    CROSS JOIN LATERAL (
        SELECT * FROM generate_series(1, (1 + (random() * :max_order_items)::int))
    ) g(item_num)
    JOIN products p ON p.id = (1 + (random() * (:products_count - 1))::int)
) order_items_data;

-- ================================================
-- ACTUALIZACIÓN DE TOTALES DE ÓRDENES
-- ================================================
UPDATE orders
SET total_amount = item_totals.total
FROM (
    SELECT
        order_id,
        SUM(total_price) as total
    FROM order_items
    GROUP BY order_id
) item_totals
WHERE orders.id = item_totals.order_id;

-- ================================================
-- INSERCIÓN DE INVENTORY_RESERVATIONS (RESERVAS)
-- ================================================
INSERT INTO inventory_reservations (order_id, product_id, quantity, status, reserved_at, expires_at, confirmed_at, released_at)
SELECT
    oi.order_id,
    oi.product_id,
    oi.quantity,
    CASE
        WHEN o.status IN ('inventory_reserved', 'payment_processing', 'payment_completed', 'ready_to_ship', 'shipped', 'delivered') THEN 'confirmed'
        WHEN o.status IN ('cancelled', 'failed') THEN 'released'
        WHEN o.status = 'processing' THEN 'reserved'
        ELSE 'reserved'
    END as status,
    o.created_at + INTERVAL '10 minutes' as reserved_at,
    o.created_at + INTERVAL '2 hours' as expires_at,
    CASE
        WHEN o.status IN ('inventory_reserved', 'payment_processing', 'payment_completed', 'ready_to_ship', 'shipped', 'delivered')
        THEN o.created_at + INTERVAL '15 minutes'
        ELSE NULL
    END as confirmed_at,
    CASE
        WHEN o.status IN ('cancelled', 'failed')
        THEN o.updated_at
        ELSE NULL
    END as released_at
FROM order_items oi
JOIN orders o ON oi.order_id = o.id
WHERE o.status NOT IN ('pending');

-- ================================================
-- ESTADÍSTICAS FINALES
-- ================================================
SELECT
    'Customers' as tabla, COUNT(*) as registros FROM customers
UNION ALL
SELECT
    'Products' as tabla, COUNT(*) as registros FROM products
UNION ALL
SELECT
    'Orders' as tabla, COUNT(*) as registros FROM orders
UNION ALL
SELECT
    'Order Items' as tabla, COUNT(*) as registros FROM order_items
UNION ALL
SELECT
    'Inventory Reservations' as tabla, COUNT(*) as registros FROM inventory_reservations;

-- Distribución de estados de órdenes
SELECT
    status,
    COUNT(*) as cantidad,
    ROUND(COUNT(*) * 100.0 / (SELECT COUNT(*) FROM orders), 2) as porcentaje
FROM orders
GROUP BY status
ORDER BY cantidad DESC;

-- Productos más vendidos
SELECT
    p.name,
    SUM(oi.quantity) as total_vendido,
    COUNT(DISTINCT oi.order_id) as ordenes
FROM products p
JOIN order_items oi ON p.id = oi.product_id
GROUP BY p.id, p.name
ORDER BY total_vendido DESC
LIMIT 10;

-- ================================================
-- ÍNDICES RECOMENDADOS PARA PERFORMANCE
-- ================================================
-- Descomenta para crear índices que mejoren el rendimiento

-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_orders_customer_id ON orders(customer_id);
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_orders_status ON orders(status);
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_orders_created_at ON orders(created_at);
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_order_items_product_id ON order_items(product_id);
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_inventory_reservations_order_id ON inventory_reservations(order_id);
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_inventory_reservations_product_id ON inventory_reservations(product_id);
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_inventory_reservations_status ON inventory_reservations(status);

COMMIT;