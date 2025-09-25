@echo off
title Infrastructure Status

echo ========================================
echo    Complete Infrastructure Status
echo ========================================

echo.
echo [DOCKER CONTAINERS]
docker-compose ps

echo.
echo ========================================
echo [DETAILED SERVICE STATUS]
echo ========================================

echo.
echo [PostgreSQL Databases]
echo Testing App DB (localhost:5432)...
powershell -Command "Test-NetConnection localhost -Port 5432 -InformationLevel Quiet" >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    echo ✅ App Database: READY
) else (
    echo ❌ App Database: DOWN
)

echo Testing Temporal DB (localhost:5433)...
powershell -Command "Test-NetConnection localhost -Port 5433 -InformationLevel Quiet" >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    echo ✅ Temporal Database: READY
) else (
    echo ❌ Temporal Database: DOWN
)

echo.
echo [Redis Cluster]
for %%p in (7001 7002 7003 7004 7005 7006) do (
    powershell -Command "Test-NetConnection 127.0.0.1 -Port %%p -InformationLevel Quiet" >nul 2>nul
    if !ERRORLEVEL! EQU 0 (
        echo ✅ Redis Node %%p: READY
    ) else (
        echo ❌ Redis Node %%p: DOWN
    )
)

echo.
echo Testing cluster operations...
docker exec redis-node-1 redis-cli -c -p 7001 ping >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    echo ✅ Redis Cluster: OPERATIONAL
    docker exec redis-node-1 redis-cli -c -p 7001 cluster info 2>nul | findstr "cluster_state:ok" >nul
    if !ERRORLEVEL! EQU 0 (
        echo ✅ Cluster State: OK
    ) else (
        echo ⚠ Cluster State: FORMING
    )
) else (
    echo ❌ Redis Cluster: DOWN
)

echo.
echo [Temporal Services]
powershell -Command "Test-NetConnection localhost -Port 7233 -InformationLevel Quiet" >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    echo ✅ Temporal Server: READY
) else (
    echo ❌ Temporal Server: DOWN
)

powershell -Command "Test-NetConnection localhost -Port 8080 -InformationLevel Quiet" >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    echo ✅ Temporal UI: READY
) else (
    echo ❌ Temporal UI: DOWN
)

echo.
echo [Monitoring Services]
powershell -Command "Test-NetConnection localhost -Port 16686 -InformationLevel Quiet" >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    echo ✅ Jaeger: READY
) else (
    echo ❌ Jaeger: DOWN
)

powershell -Command "Test-NetConnection localhost -Port 9090 -InformationLevel Quiet" >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    echo ✅ Prometheus: READY
) else (
    echo ❌ Prometheus: DOWN
)

powershell -Command "Test-NetConnection localhost -Port 3000 -InformationLevel Quiet" >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    echo ✅ Grafana: READY
) else (
    echo ❌ Grafana: DOWN
)

echo.
echo [Your NestJS Application]
powershell -Command "Test-NetConnection localhost -Port 3001 -InformationLevel Quiet" >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    echo ✅ NestJS App: RUNNING (localhost:3001)
) else (
    echo ⚠ NestJS App: NOT RUNNING (start with: npm run start:dev)
)

echo.
echo ========================================
echo [QUICK ACCESS URLS]
echo ========================================
echo • Application: http://localhost:3001
echo • Dashboard: http://localhost:3001/dashboard.html
echo • Health Check: http://localhost:3001/api/system/health
echo • Temporal UI: http://localhost:8080
echo • Jaeger Tracing: http://localhost:16686
echo • Prometheus: http://localhost:9090
echo • Grafana: http://localhost:3000 (admin/admin123)
echo.

echo ========================================
echo [RESOURCE USAGE]
echo ========================================
docker stats --no-stream --format "table {{.Container}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.NetIO}}" 2>nul

echo.
pause