# 🏢 Vanti E-commerce Middleware

Sistema de middleware empresarial para Vanti con Redis Cluster, Temporal Workflows, y patrones de resiliencia para manejar **800-3500 RPS** con alta disponibilidad.

## 📊 Arquitectura del Sistema

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│   Load Balancer │    │  API Gateway    │    │   Middleware    │
│                 │ -> │                 │ -> │   (NestJS)      │
└─────────────────┘    └─────────────────┘    └─────────────────┘
                                                        │
        ┌───────────────────┬─────────────────────────┼─────────────────────────┐
        │                   │                         │                         │
┌─────────────┐    ┌─────────────┐           ┌─────────────┐           ┌─────────────┐
│ Redis Cluster│    │ PostgreSQL  │           │  Temporal   │           │   Jaeger    │
│ (6 nodes)   │    │ (Primary +  │           │ Workflows   │           │  Tracing    │
│             │    │  Replica)   │           │             │           │             │
└─────────────┘    └─────────────┘           └─────────────┘           └─────────────┘
```

## 🚀 Inicio Rápido

### Prerequisitos
- Docker & Docker Compose
- Node.js 18+
- PostgreSQL 15+

### 1. Configuración Inicial

```bash
# Clonar y configurar
git clone <repo>
cd temporal-demo

# Iniciar servicios base
docker-compose up -d

# Esperar que los servicios estén listos
./scripts/wait-for-services.sh
```

### 2. Generar Data Mock

**Opción A: Script Windows (Recomendado)**
```bash
# Configuraciones predefinidas
scripts\quick-setup.bat small   # 100 clientes, 50 productos, 200 órdenes
scripts\quick-setup.bat medium  # 1000 clientes, 200 productos, 2000 órdenes
scripts\quick-setup.bat large   # 5000 clientes, 500 productos, 10000 órdenes
scripts\quick-setup.bat xl      # 10000 clientes, 1000 productos, 25000 órdenes
```

**Opción B: Script Linux/Mac**
```bash
# Personalizado
./scripts/load-mock-data.sh -c 5000 -p 500 -o 10000

# Con limpieza
./scripts/load-mock-data.sh --clean -c 1000 -p 200 -o 2000
```

**Opción C: SQL Directo**
```bash
# Editar cantidades en scripts/generate-mock-data.sql
\set customers_count 1000
\set products_count 200
\set orders_count 2000

# Ejecutar
docker exec -i postgres-app psql -U ecommerce -d ecommerce -f scripts/generate-mock-data.sql
```

### 3. Iniciar Middleware

```bash
npm install
npm run start:dev

# O en contenedor
docker-compose up -d ecommerce-middleware
```

### 4. Importar Colección Postman

Importa `postman-collection.json` en Postman para probar todos los endpoints.

---

## 🔧 Configuración de Servicios

### Redis Cluster (6 Nodos)

**Configuración:** 3 Masters + 3 Replicas
- **Master 1**: redis-node-1:7001 (slots 0-5460)
- **Master 2**: redis-node-2:7002 (slots 5461-10922)
- **Master 3**: redis-node-3:7003 (slots 10923-16383)
- **Replica 1**: redis-node-4:7004 -> Master 3
- **Replica 2**: redis-node-5:7005 -> Master 1
- **Replica 3**: redis-node-6:7006 -> Master 2

**Verificar Estado del Cluster:**
```bash
# Estado general
docker exec redis-node-1 redis-cli -c -p 7001 cluster info

# Información de nodos
docker exec redis-node-1 redis-cli -c -p 7001 cluster nodes

# Probar escritura/lectura
docker exec redis-node-1 redis-cli -c -p 7001 set test:key "Hello Vanti"
docker exec redis-node-2 redis-cli -c -p 7002 get test:key
```

### PostgreSQL

**Base de datos principal:** `ecommerce`
- Host: `postgres-app:5432`
- Usuario: `ecommerce`
- Password: `ecommerce123`

**Base de datos Temporal:** `temporal`
- Host: `postgres-temporal:5433`
- Usuario: `temporal`
- Password: `temporal123`

### Temporal Server

- **UI**: http://localhost:8080
- **gRPC**: localhost:7233
- **Namespace**: `default`

---

## 📊 Monitoreo y Observabilidad

### Grafana (Dashboards)
**URL**: http://localhost:3000
**Credenciales**: admin / admin123

**Dashboards Disponibles:**
- **Redis Cluster Performance**: Métricas del cluster, hit ratio, latencia
- **Application Metrics**: RPS, errores, circuit breakers
- **Temporal Workflows**: Estado de workflows, duraciones
- **Infrastructure**: CPU, memoria, red

### Prometheus (Métricas)
**URL**: http://localhost:9090

**Targets Monitoreados:**
- `ecommerce-middleware:9464` - Métricas de aplicación
- `temporal-server:7233` - Métricas de Temporal
- `prometheus:9090` - Auto-monitoreo

### Jaeger (Tracing)
**URL**: http://localhost:16686

**Servicios Rastreados:**
- `ecommerce-middleware` - Traces de aplicación
- `temporal-workflows` - Traces de workflows

**Configuración de Tracing:**
```typescript
// En desarrollo local
JAEGER_ENDPOINT=http://localhost:14268/api/traces

// En Docker
JAEGER_ENDPOINT=http://jaeger:14268/api/traces
```

---

## 🔍 Tutorial: Testing Redis Cluster y SingleFlight

### 1. Verificar Funcionamiento del Cluster

```bash
# 1. Estado del cluster
curl http://localhost:3002/system/cache

# 2. Estadísticas en tiempo real
curl http://localhost:3002/system/info | jq '.cache'

# 3. Verificar distribución de datos
for i in {1..6}; do
  echo "Node $i:"
  docker exec redis-node-$i redis-cli -p 700$i info keyspace
done
```

### 2. Probar SingleFlight Pattern

El **SingleFlight** evita el problema de "thundering herd" agrupando múltiples requests idénticos.

**Crear Load Test para SingleFlight:**

```bash
# Terminal 1: Monitoring
watch -n 1 'curl -s http://localhost:3002/system/cache | jq ".singleflight_stats"'

# Terminal 2: Simular carga alta (mismo endpoint)
for i in {1..100}; do
  curl -s http://localhost:3002/orders/1 &
done
wait

# Terminal 3: Verificar logs
docker logs ecommerce-middleware | grep -i singleflight
```

**Verificar en el código:**
```typescript
// src/common/cache/singleflight.service.ts
// Los logs mostrarán:
// - "SingleFlight: Waiting for existing request"
// - "SingleFlight: First request, executing"
// - "SingleFlight: Request completed, notifying waiters"
```

### 3. Test de Resiliencia del Cache

```bash
# 1. Parar un nodo master
docker stop redis-node-1

# 2. Verificar failover automático
curl http://localhost:3002/orders/1
curl http://localhost:3002/system/cache

# 3. Revisar logs de aplicación
docker logs ecommerce-middleware | grep -i "redis\|cluster\|failover"

# 4. Reiniciar nodo
docker start redis-node-1

# 5. Verificar recuperación
docker exec redis-node-1 redis-cli -c -p 7001 cluster nodes
```

### 4. Métricas de Performance

```bash
# Ver métricas de cache en formato Prometheus
curl http://localhost:3002/metrics | grep redis

# Métricas clave a observar:
# - redis_cache_hits_total
# - redis_cache_misses_total
# - redis_operation_duration_seconds
# - redis_cluster_commands_total
# - singleflight_requests_total
# - singleflight_deduplicated_total
```

---

## ⚡ Tutorial: Temporal Sagas (Workflows)

### 1. Arquitectura de Sagas Implementada

**Saga de Procesamiento de Órdenes:**
```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│ 1. Validate     │ -> │ 2. Reserve      │ -> │ 3. Process      │
│    Inventory    │    │    Inventory    │    │    Payment      │
└─────────────────┘    └─────────────────┘    └─────────────────┘
          │                        │                        │
          v                        v                        v
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│ ❌ No Compensation │    │ ↩️ Release       │    │ ↩️ Refund        │
│                 │    │    Inventory    │    │    Payment      │
└─────────────────┘    └─────────────────┘    └─────────────────┘

          ↓                        ↓                        ↓
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│ 4. Create       │ -> │ 5. Send         │ -> │ ✅ Completed     │
│    Shipment     │    │    Notification │    │                 │
└─────────────────┘    └─────────────────┘    └─────────────────┘
          │                        │
          v                        v
┌─────────────────┐    ┌─────────────────┐
│ ↩️ Cancel        │    │ ❌ No Compensation │
│    Shipment     │    │                 │
└─────────────────┘    └─────────────────┘
```

### 2. Probar Saga Completa (Happy Path)

```bash
# 1. Crear orden
curl -X POST http://localhost:3002/orders \
  -H "Content-Type: application/json" \
  -d '{
    "customerId": 1,
    "items": [
      {"productId": 1, "quantity": 2},
      {"productId": 2, "quantity": 1}
    ],
    "shippingAddress": "Calle 123, Bogotá, Colombia"
  }'

# Guardar el orderId de la respuesta (ej: orderId = 123)

# 2. Monitorear progreso del workflow
curl http://localhost:3002/orders/123/workflow-state

# 3. Ver historial completo
curl http://localhost:3002/orders/123/history

# 4. Verificar en Temporal UI
# Abrir: http://localhost:8080
# Buscar workflow: order-workflow-123-<timestamp>
```

### 3. Probar Compensación (Saga Rollback)

**Escenario A: Cancelar orden durante procesamiento**
```bash
# 1. Crear orden
ORDER_ID=$(curl -X POST http://localhost:3002/orders \
  -H "Content-Type: application/json" \
  -d '{"customerId": 1, "items": [{"productId": 1, "quantity": 1}]}' \
  | jq -r '.orderId')

# 2. Inmediatamente cancelar (antes de que termine)
curl -X DELETE http://localhost:3002/orders/$ORDER_ID \
  -H "Content-Type: application/json" \
  -d '{"reason": "Testing saga compensation"}'

# 3. Verificar compensación
curl http://localhost:3002/orders/$ORDER_ID/workflow-state | jq '.workflowState.compensationSteps'
```

**Escenario B: Fallo simulado en payment**
```bash
# Modificar temporalmente el activity de payment para fallar
# O usar un customerId especial que cause fallo (ej: 999)

curl -X POST http://localhost:3002/orders \
  -H "Content-Type: application/json" \
  -d '{
    "customerId": 999,
    "items": [{"productId": 1, "quantity": 1}]
  }'

# Observar compensación automática en logs y Temporal UI
```

### 4. Signals y Queries en Temporal

**Actualizar dirección durante procesamiento:**
```bash
# 1. Crear orden
ORDER_ID=123

# 2. Cambiar dirección mientras se procesa
curl -X PUT http://localhost:3002/orders/$ORDER_ID/shipping-address \
  -H "Content-Type: application/json" \
  -d '{"shippingAddress": "Nueva dirección, Medellín"}'

# 3. Verificar cambio en workflow state
curl http://localhost:3002/orders/$ORDER_ID/workflow-state
```

**Query del estado en tiempo real:**
```bash
# Query directo al workflow (funciona solo si está activo)
curl http://localhost:3002/orders/$ORDER_ID/workflow-state | jq '.workflowState.steps'
```

### 5. Análisis de Performance de Sagas

```bash
# Métricas de workflows
curl http://localhost:3002/metrics | grep temporal

# Métricas clave:
# - temporal_workflow_executions_total
# - temporal_workflow_duration_seconds
# - temporal_activity_executions_total
# - temporal_workflow_failures_total
```

---

## 🔄 Patrones de Resiliencia Implementados

### Circuit Breaker
```typescript
// Configuración automática basada en fallos
// - Threshold: 5 fallos en 60 segundos
// - Half-open timeout: 30 segundos
// - Reset timeout: 60 segundos
```

### Retry Pattern
```typescript
// Reintentos exponenciales
// - Initial delay: 1s
// - Max delay: 30s
// - Max attempts: 3
// - Backoff factor: 2
```

### Timeout Pattern
```typescript
// Timeouts configurables
// - Database: 30s
// - Cache: 5s
// - HTTP: 30s
// - Workflow activity: 30s
```

### Rate Limiting
```typescript
// Por IP y por usuario
// - Global: 1000 req/min
// - Por IP: 100 req/min
// - Por usuario: 60 req/min
```

---

## 🧪 Testing de Carga

### Script de Carga Básica

```bash
# Test simple
ab -n 1000 -c 10 http://localhost:3002/health

# Test de órdenes
ab -n 100 -c 5 -p order-payload.json -T application/json http://localhost:3002/orders

# Crear order-payload.json:
echo '{
  "customerId": 1,
  "items": [{"productId": 1, "quantity": 1}]
}' > order-payload.json
```

### Test de SingleFlight

```bash
# Script para probar agrupación de requests
for i in {1..50}; do
  curl -s http://localhost:3002/orders/1 > /dev/null &
done
wait

# Verificar en logs cuántos requests reales se ejecutaron
docker logs ecommerce-middleware | grep "SingleFlight.*executed"
```

---

## 🔧 Solución de Problemas

### Redis Cluster Issues

```bash
# Verificar estado del cluster
docker exec redis-node-1 redis-cli -c -p 7001 cluster info

# Reinicializar cluster si es necesario
docker-compose down
docker volume prune -f
docker-compose up -d
```

### Temporal Connection Issues

```bash
# Verificar conectividad
docker exec ecommerce-middleware nc -zv temporal-server 7233

# Reiniciar Temporal
docker-compose restart temporal-server
```

### Prometheus Targets Down

```bash
# Verificar configuración
curl http://localhost:9090/api/v1/targets

# Reiniciar Prometheus
docker-compose restart prometheus
```

### Jaeger Tracing Not Working

```bash
# Verificar endpoint
curl http://localhost:14268/api/traces

# En desarrollo local, cambiar a:
export JAEGER_ENDPOINT=http://localhost:14268/api/traces
```

---

## 📈 Métricas de Rendimiento Esperadas

### Objetivos de Performance (Vanti)

- **RPS**: 800-3500 requests/segundo
- **Latencia P95**: < 200ms
- **Cache Hit Ratio**: > 85%
- **Uptime**: > 99.9%
- **Error Rate**: < 0.1%

### Monitoreo en Grafana

**Alertas Configuradas:**
- Cache hit ratio < 80%
- Error rate > 1%
- Response time P95 > 500ms
- Redis cluster node down
- Temporal workflow failures

---

## 🚀 Deployment

### Variables de Entorno Producción

```bash
# Aplicación
NODE_ENV=production
PORT=3001
LOG_LEVEL=info

# Redis Cluster
REDIS_CLUSTER_HOSTS=redis1:7001,redis2:7002,redis3:7003,redis4:7004,redis5:7005,redis6:7006

# Base de datos
POSTGRES_HOST=postgres-primary
POSTGRES_PORT=5432
POSTGRES_DB=vanti_ecommerce
POSTGRES_USER=vanti_app
POSTGRES_PASSWORD=<secure-password>

# Temporal
TEMPORAL_SERVER_URL=temporal-cluster:7233
TEMPORAL_NAMESPACE=vanti-production

# Observabilidad
JAEGER_ENDPOINT=http://jaeger-collector:14268/api/traces
PROMETHEUS_PORT=9464
```

### Health Checks

```bash
# Liveness
curl http://localhost:3002/health/live

# Readiness
curl http://localhost:3002/health/ready

# Detailed health
curl http://localhost:3002/health
```

---

## 📚 Recursos Adicionales

- **Temporal Docs**: https://docs.temporal.io/
- **Redis Cluster**: https://redis.io/topics/cluster-tutorial
- **NestJS**: https://docs.nestjs.com/
- **Prometheus**: https://prometheus.io/docs/
- **Grafana**: https://grafana.com/docs/

---

## 🤝 Soporte

Para soporte técnico o preguntas sobre la implementación, contactar al equipo de desarrollo de Vanti.

**Logs importantes:**
```bash
# Aplicación
docker logs ecommerce-middleware

# Redis Cluster
docker logs redis-node-1

# Temporal
docker logs temporal-server

# Prometheus
docker logs prometheus
```

---

*Desarrollado para Vanti - Sistema de Distribución de Energía y Gas Natural*