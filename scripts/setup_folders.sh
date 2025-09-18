#!/bin/bash
set -e

# Crear archivos raíz
touch docker-compose.yml README.md .gitignore .env.example

# Redis Cluster
mkdir -p redis-cluster
for i in {1..6}; do
  touch "redis-cluster/redis-node-$i.conf"
done

# Prometheus
mkdir -p prometheus
touch prometheus/prometheus.yml

# Grafana
mkdir -p grafana/provisioning/{dashboards/dashboards,datasources}
touch grafana/provisioning/dashboards/dashboard.yml
touch grafana/provisioning/dashboards/dashboards/{order-processing.json,redis-cluster.json,circuit-breakers.json,temporal-workflows.json}
touch grafana/provisioning/datasources/datasource.yml
touch grafana/grafana.ini

# Temporal
mkdir -p temporal/dynamicconfig
touch temporal/dynamicconfig/development-sql.yaml

# Postgres
mkdir -p postgres
touch postgres/init.sql

# Order Service
mkdir -p order-service/{src/{config,common/{constants,decorators,filters,guards,interceptors,pipes,services,utils},redis/interfaces,temporal/{workers,workflows,activities,interfaces},order/{dto,entities,interfaces},health/indicators,migrations},test/{fixtures,utils},scripts}
touch order-service/{package.json,package-lock.json,tsconfig.json,tsconfig.build.json,nest-cli.json,Dockerfile,.dockerignore,.env,.env.example}
touch order-service/src/{main.ts,app.module.ts}
touch order-service/src/config/{database.config.ts,redis.config.ts,temporal.config.ts,app.config.ts}
touch order-service/src/common/{common.module.ts}
touch order-service/src/common/constants/{cache-keys.ts,metrics.ts}
touch order-service/src/common/decorators/{cache.decorator.ts,retry.decorator.ts,circuit-breaker.decorator.ts}
touch order-service/src/common/filters/{global-exception.filter.ts,http-exception.filter.ts}
touch order-service/src/common/guards/{throttler.guard.ts,auth.guard.ts}
touch order-service/src/common/interceptors/{logging.interceptor.ts,metrics.interceptor.ts,cache.interceptor.ts,circuit-breaker.interceptor.ts,timeout.interceptor.ts}
touch order-service/src/common/pipes/{validation.pipe.ts,transform.pipe.ts}
touch order-service/src/common/services/{prometheus.service.ts,circuit-breaker.service.ts,retry.service.ts,rate-limiter.service.ts,telemetry.service.ts}
touch order-service/src/common/utils/{logger.util.ts,hash.util.ts,validation.util.ts}
touch order-service/src/redis/{redis.module.ts,redis.service.ts}
touch order-service/src/redis/interfaces/redis.interface.ts
touch order-service/src/temporal/{temporal.module.ts,temporal.service.ts}
touch order-service/src/temporal/workers/{order.worker.ts,worker.module.ts}
touch order-service/src/temporal/workflows/{order-processing.workflow.ts,inventory-check.workflow.ts,payment-processing.workflow.ts}
touch order-service/src/temporal/activities/{order.activities.ts,inventory.activities.ts,payment.activities.ts,shipping.activities.ts,notification.activities.ts}
touch order-service/src/temporal/interfaces/{workflow.interface.ts,activity.interface.ts}
touch order-service/src/order/{order.module.ts,order.controller.ts,order.service.ts}
touch order-service/src/order/dto/{order.dto.ts,create-order.dto.ts,update-order.dto.ts,order-query.dto.ts}
touch order-service/src/order/entities/{order.entity.ts,order-event.entity.ts}
touch order-service/src/order/interfaces/{order.interface.ts,order-repository.interface.ts}
touch order-service/src/health/{health.module.ts,health.controller.ts,health.service.ts}
touch order-service/src/health/indicators/{redis.health.ts,database.health.ts,temporal.health.ts}
touch order-service/src/migrations/{1701000000000-CreateOrderTable.ts,1701000001000-CreateOrderEventTable.ts,1701000002000-AddIndexes.ts}
touch order-service/test/{app.e2e-spec.ts,jest-e2e.json}
touch order-service/test/fixtures/order.fixtures.ts
touch order-service/test/utils/test.utils.ts
touch order-service/scripts/{build.sh,test.sh,deploy.sh}

# Inventory Service
mkdir -p inventory-service/src/{inventory/dto,health}
touch inventory-service/{package.json,Dockerfile,.env.example}
touch inventory-service/src/{main.ts,app.module.ts}
touch inventory-service/src/inventory/{inventory.controller.ts,inventory.service.ts}
touch inventory-service/src/inventory/dto/inventory.dto.ts
touch inventory-service/src/health/{health.controller.ts,health.service.ts}

# Payment Service
mkdir -p payment-service/src/{payment/dto,health}
touch payment-service/{package.json,Dockerfile,.env.example}
touch payment-service/src/{main.ts,app.module.ts}
touch payment-service/src/payment/{payment.controller.ts,payment.service.ts}
touch payment-service/src/payment/dto/payment.dto.ts
touch payment-service/src/health/{health.controller.ts,health.service.ts}

# Notification Service
mkdir -p notification-service/src/{notification/dto,health}
touch notification-service/{package.json,Dockerfile,.env.example}
touch notification-service/src/{main.ts,app.module.ts}
touch notification-service/src/notification/{notification.controller.ts,notification.service.ts}
touch notification-service/src/notification/dto/notification.dto.ts
touch notification-service/src/health/{health.controller.ts,health.service.ts}

# Kubernetes
mkdir -p k8s/{configmaps,deployments/monitoring,services/monitoring,ingress,secrets,istio}
touch k8s/namespace.yaml
touch k8s/configmaps/{order-service-config.yaml,redis-config.yaml,prometheus-config.yaml}
touch k8s/deployments/{order-service.yaml,redis-cluster.yaml,postgres.yaml,temporal.yaml}
touch k8s/deployments/monitoring/{prometheus.yaml,grafana.yaml,jaeger.yaml}
touch k8s/services/{order-service.yaml,redis-cluster.yaml,postgres.yaml}
touch k8s/services/monitoring/{prometheus.yaml,grafana.yaml,jaeger.yaml}
touch k8s/ingress/{order-service-ingress.yaml,monitoring-ingress.yaml}
touch k8s/secrets/{database-secrets.yaml,redis-secrets.yaml}
touch k8s/istio/{virtual-service.yaml,destination-rule.yaml,circuit-breaker.yaml}

# Monitoring
mkdir -p monitoring/{alerts,dashboards,recording-rules}
touch monitoring/alerts/{order-service.yml,redis-cluster.yml,temporal.yml}
touch monitoring/dashboards/{business-metrics.json,technical-metrics.json,sla-dashboard.json}
touch monitoring/recording-rules/order-service.yml

# Scripts
mkdir -p scripts/monitoring
touch scripts/{setup.sh,build-all.sh,deploy.sh,test-load.sh,backup-redis.sh}
touch scripts/monitoring/{setup-grafana.sh,import-dashboards.sh}

# Docs
mkdir -p docs/diagrams
touch docs/{architecture.md,api-documentation.md,deployment-guide.md,monitoring-guide.md,troubleshooting.md,performance-tuning.md}
touch docs/diagrams/{system-architecture.png,order-flow.png,saga-pattern.png,circuit-breaker-states.png}

# Tests
mkdir -p tests/{integration,load/{k6,artillery},chaos,fixtures}
touch tests/integration/{order-flow.test.ts,circuit-breaker.test.ts,singleflight.test.ts}
touch tests/load/k6/{order-creation.js,order-status.js,stress-test.js}
touch tests/load/artillery/load-test.yml
touch tests/chaos/{redis-failure.js,temporal-failure.js,network-partition.js}
touch tests/fixtures/{orders.json,customers.json,products.json}

# Helm
mkdir -p helm/templates/monitoring helm/charts/{redis-cluster,postgresql,temporal}
touch helm/{Chart.yaml,values.yaml,values-production.yaml}
touch helm/templates/{deployment.yaml,service.yaml,configmap.yaml,secret.yaml,ingress.yaml}
touch helm/templates/monitoring/{servicemonitor.yaml,prometheusrule.yaml}
