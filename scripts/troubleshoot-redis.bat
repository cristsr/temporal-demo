@echo off
echo ========================================
echo    Redis Cluster Troubleshooting
echo ========================================
echo.

echo [1] Container logs - Recent errors:
echo.
echo === redis-node-1 logs ===
docker logs redis-node-1 --tail 10 2>nul

echo.
echo === redis-node-2 logs ===
docker logs redis-node-2 --tail 10 2>nul

echo.
echo === redis-node-3 logs ===
docker logs redis-node-3 --tail 10 2>nul

echo.
echo === redis-cluster-init logs ===
docker logs redis-cluster-init --tail 20 2>nul

echo.
echo [2] Port connectivity test:
for %%p in (7001 7002 7003 7004 7005 7006 17001 17002 17003 17004 17005 17006) do (
    powershell -Command "Test-NetConnection localhost -Port %%p -InformationLevel Quiet" >nul 2>nul
    if !ERRORLEVEL! EQU 0 (
        echo ✓ Port %%p is open
    ) else (
        echo ❌ Port %%p is closed or not responding
    )
)

echo.
echo [3] Network configuration:
echo Docker network info:
docker network ls | findstr temporal-demo

echo.
echo [4] Volume information:
echo Redis data volumes:
docker volume ls | findstr redis-node

echo.
echo [5] Resource usage:
echo Container resource usage:
docker stats --no-stream --format "table {{.Container}}\t{{.CPUPerc}}\t{{.MemUsage}}" redis-node-1 redis-node-2 redis-node-3 redis-node-4 redis-node-5 redis-node-6 2>nul

echo.
echo [6] Cluster fix commands:
echo.
echo If cluster is broken, try these commands:
echo 1. docker-compose restart redis-cluster-init
echo 2. docker exec redis-node-1 redis-cli -p 7001 cluster reset hard
echo 3. docker-compose down -v && docker-compose up -d
echo.

echo ========================================
echo    Troubleshooting Complete
echo ========================================
pause