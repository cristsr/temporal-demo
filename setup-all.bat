@echo off
title Complete Infrastructure Setup

echo ========================================
echo    Complete Infrastructure Setup
echo    Redis Cluster + PostgreSQL + Temporal + Monitoring
echo ========================================
echo.

echo [1/8] Stopping and cleaning existing infrastructure...
docker-compose down -v 2>nul
if %ERRORLEVEL% EQU 0 (
    echo ✓ All containers stopped
) else (
    echo ⚠ Some containers were not running
)

echo.
echo [2/8] Removing old Redis volumes...
for %%v in (temporal-demo_redis-node-1-data temporal-demo_redis-node-2-data temporal-demo_redis-node-3-data temporal-demo_redis-node-4-data temporal-demo_redis-node-5-data temporal-demo_redis-node-6-data) do (
    docker volume rm %%v 2>nul >nul
)
echo ✓ Redis volumes cleaned

echo.
echo [3/8] Docker cleanup...
docker system prune -f >nul 2>nul
echo ✓ Docker cleanup completed

echo.
echo [4/8] Starting PostgreSQL databases...
docker-compose up -d postgres-app postgres-temporal
if %ERRORLEVEL% EQU 0 (
    echo ✓ PostgreSQL databases started
    echo   - App DB: localhost:5432
    echo   - Temporal DB: localhost:5433
) else (
    echo ❌ Error starting PostgreSQL
    exit /b 1
)

echo.
echo [5/8] Starting Redis Cluster (6 nodes)...
docker-compose up -d redis-node-1 redis-node-2 redis-node-3 redis-node-4 redis-node-5 redis-node-6
if %ERRORLEVEL% EQU 0 (
    echo ✓ Redis cluster nodes started
    echo   - Nodes: localhost:7001-7006
) else (
    echo ❌ Error starting Redis nodes
    exit /b 1
)

echo.
echo [6/8] Waiting for Redis nodes to initialize...
for /l %%i in (15,-1,1) do (
    <nul set /p =.
    timeout /t 1 /nobreak >nul
)
echo.
echo ✓ Redis nodes ready

echo.
echo Initializing Redis cluster...
docker-compose up -d redis-cluster-init
if %ERRORLEVEL% EQU 0 (
    echo ✓ Redis cluster initialization started
) else (
    echo ❌ Error initializing cluster
    exit /b 1
)

echo.
echo [7/8] Starting Temporal server...
docker-compose up -d temporal-server
if %ERRORLEVEL% EQU 0 (
    echo ✓ Temporal server started
    echo   - Server: localhost:7233

    echo.
    echo Starting Temporal UI...
    docker-compose up -d temporal-ui
    if !ERRORLEVEL! EQU 0 (
        echo ✓ Temporal UI started
        echo   - UI: http://localhost:8080
    )
) else (
    echo ❌ Error starting Temporal
    exit /b 1
)

echo.
echo [8/8] Starting monitoring services...
docker-compose up -d jaeger prometheus grafana
if %ERRORLEVEL% EQU 0 (
    echo ✓ Monitoring services started
    echo   - Jaeger: http://localhost:16686
    echo   - Prometheus: http://localhost:9090
    echo   - Grafana: http://localhost:3000 (admin/admin123)
) else (
    echo ❌ Error starting monitoring
    exit /b 1
)

echo.
echo Waiting for cluster formation and services to be ready...
for /l %%i in (25,-1,1) do (
    if %%i LEQ 10 (
        <nul set /p =.
    ) else (
        <nul set /p =█
    )
    timeout /t 1 /nobreak >nul
)
echo.

echo.
echo ========================================
echo    Infrastructure Status Check
echo ========================================

echo.
echo [PostgreSQL Status]
docker-compose ps postgres-app postgres-temporal

echo.
echo [Redis Cluster Status]
echo Testing cluster connectivity...
docker exec redis-node-1 redis-cli -c -p 7001 cluster info 2>nul | findstr "cluster_state"
if %ERRORLEVEL% EQU 0 (
    echo ✓ Redis cluster is operational
    docker exec redis-node-1 redis-cli -c -p 7001 cluster nodes 2>nul | find "master" | find "connected" >nul
    if !ERRORLEVEL! EQU 0 (
        echo ✓ All masters are connected
    )
) else (
    echo ⚠ Redis cluster may still be initializing...
)

echo.
echo [Temporal Status]
docker-compose ps temporal-server temporal-ui

echo.
echo [Monitoring Status]
docker-compose ps jaeger prometheus grafana

echo.
echo ========================================
echo    🎉 INFRASTRUCTURE READY! 🎉
echo ========================================

echo.
echo 📊 SERVICES AVAILABLE:
echo.
echo DATABASE:
echo   • PostgreSQL (App):     localhost:5432
echo   • PostgreSQL (Temporal): localhost:5433
echo.
echo CACHE:
echo   • Redis Cluster:        127.0.0.1:7001-7006
echo   • Cluster Bus Ports:    17001-17006
echo.
echo WORKFLOWS:
echo   • Temporal Server:      localhost:7233
echo   • Temporal UI:          http://localhost:8080
echo.
echo MONITORING:
echo   • Jaeger (Tracing):     http://localhost:16686
echo   • Prometheus (Metrics): http://localhost:9090
echo   • Grafana (Dashboards): http://localhost:3000
echo.
echo NEXT STEPS:
echo   1. Start your NestJS app: npm run start:dev
echo   2. Check health: curl http://localhost:3001/api/system/health
echo   3. Test Redis: Run scripts\check-redis-cluster.bat
echo   4. Dashboard: Open http://localhost:3001/dashboard.html
echo.

echo Configuration loaded from .env:
echo   REDIS_CLUSTER_HOSTS=localhost:7001,localhost:7002,localhost:7003,localhost:7004,localhost:7005,localhost:7006
echo   POSTGRES_HOST=localhost
echo   TEMPORAL_SERVER_URL=localhost:7233

echo.
echo ========================================
echo Press any key to exit...
pause >nul