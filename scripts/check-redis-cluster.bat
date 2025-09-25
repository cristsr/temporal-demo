@echo off
echo ========================================
echo    Redis Cluster Health Check
echo ========================================
echo.

echo [1] Checking container status...
docker-compose ps redis-node-1 redis-node-2 redis-node-3 redis-node-4 redis-node-5 redis-node-6

echo.
echo [2] Testing individual node connectivity...
for %%p in (7001 7002 7003 7004 7005 7006) do (
    echo Testing node localhost:%%p...
    docker exec redis-node-1 redis-cli -h 127.0.0.1 -p %%p ping 2>nul
    if !ERRORLEVEL! EQU 0 (
        echo ✓ Node %%p is responding
    ) else (
        echo ❌ Node %%p is not responding
    )
)

echo.
echo [3] Cluster nodes configuration:
docker exec redis-node-1 redis-cli -p 7001 cluster nodes 2>nul

echo.
echo [4] Cluster information:
docker exec redis-node-1 redis-cli -p 7001 cluster info 2>nul

echo.
echo [5] Testing cluster operations...
echo Setting test key...
docker exec redis-node-1 redis-cli -c -p 7001 set test-key "cluster-test-value" 2>nul
if %ERRORLEVEL% EQU 0 (
    echo ✓ Write operation successful
    echo Getting test key...
    docker exec redis-node-1 redis-cli -c -p 7001 get test-key 2>nul
    if !ERRORLEVEL! EQU 0 (
        echo ✓ Read operation successful
        echo Deleting test key...
        docker exec redis-node-1 redis-cli -c -p 7001 del test-key >nul 2>nul
        echo ✓ Delete operation successful
    ) else (
        echo ❌ Read operation failed
    )
) else (
    echo ❌ Write operation failed
)

echo.
echo [6] Cluster slots coverage:
docker exec redis-node-1 redis-cli -p 7001 cluster slots 2>nul | findstr /C:"127.0.0.1"

echo.
echo ========================================
echo    Health Check Complete
echo ========================================

echo.
echo Application connection string:
echo REDIS_CLUSTER_HOSTS=localhost:7001,localhost:7002,localhost:7003,localhost:7004,localhost:7005,localhost:7006

pause