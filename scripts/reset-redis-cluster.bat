@echo off
echo ========================================
echo    Redis Cluster Reset Script
echo ========================================
echo.

echo [1/6] Stopping and removing all containers...
docker-compose down -v 2>nul
if %ERRORLEVEL% EQU 0 (
    echo ✓ Containers stopped successfully
) else (
    echo ⚠ Some containers were not running
)

echo.
echo [2/6] Removing Redis data volumes...
for %%v in (temporal-demo_redis-node-1-data temporal-demo_redis-node-2-data temporal-demo_redis-node-3-data temporal-demo_redis-node-4-data temporal-demo_redis-node-5-data temporal-demo_redis-node-6-data) do (
    docker volume rm %%v 2>nul
    if !ERRORLEVEL! EQU 0 (
        echo ✓ Removed %%v
    ) else (
        echo ⚠ Volume %%v not found or already removed
    )
)

echo.
echo [3/6] Pruning unused Docker resources...
docker system prune -f >nul 2>nul
echo ✓ Docker cleanup completed

echo.
echo [4/6] Starting Redis cluster nodes...
docker-compose up -d redis-node-1 redis-node-2 redis-node-3 redis-node-4 redis-node-5 redis-node-6
if %ERRORLEVEL% EQU 0 (
    echo ✓ All Redis nodes started
) else (
    echo ❌ Error starting Redis nodes
    exit /b 1
)

echo.
echo [5/6] Waiting for nodes to initialize...
for /l %%i in (15,-1,1) do (
    echo Waiting %%i seconds...
    timeout /t 1 /nobreak >nul
)

echo.
echo [6/6] Initializing Redis cluster...
docker-compose up -d redis-cluster-init
if %ERRORLEVEL% EQU 0 (
    echo ✓ Cluster initialization started
) else (
    echo ❌ Error starting cluster initialization
    exit /b 1
)

echo.
echo Waiting for cluster formation...
for /l %%i in (20,-1,1) do (
    echo Waiting %%i seconds...
    timeout /t 1 /nobreak >nul
)

echo.
echo ========================================
echo    Cluster Status Check
echo ========================================

echo.
echo Checking cluster nodes:
docker exec redis-node-1 redis-cli -p 7001 cluster nodes 2>nul
if %ERRORLEVEL% EQU 0 (
    echo.
    echo Checking cluster info:
    docker exec redis-node-1 redis-cli -p 7001 cluster info 2>nul
    echo.
    echo ✅ Redis cluster is ready!
    echo.
    echo Connection details:
    echo - Cluster nodes: 127.0.0.1:7001-7006
    echo - Your app can now connect to the cluster
    echo.
) else (
    echo ❌ Error: Could not connect to cluster
    echo.
    echo Troubleshooting:
    echo 1. Check container logs: docker logs redis-cluster-init
    echo 2. Check individual nodes: docker exec redis-node-1 redis-cli -p 7001 ping
    echo.
)

echo ========================================
echo    Script Completed
echo ========================================
pause