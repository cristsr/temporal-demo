@echo off
title Infrastructure Management Console

:menu
cls
echo ========================================
echo    INFRASTRUCTURE MANAGEMENT CONSOLE
echo    Redis + PostgreSQL + Temporal + Monitoring
echo ========================================
echo.
echo 🚀 SETUP OPTIONS:
echo   1. Setup ALL infrastructure (complete reset)
echo   2. Start all services (without reset)
echo   3. Stop all services
echo.
echo 📊 STATUS & MONITORING:
echo   4. Check status of all services
echo   5. View container logs
echo   6. Resource usage monitoring
echo.
echo 🔧 REDIS CLUSTER:
echo   7. Redis cluster management
echo   8. Reset only Redis cluster
echo   9. Test Redis operations
echo.
echo 🗄️ DATABASE:
echo   10. Test database connections
echo   11. Load mock data
echo.
echo 🔄 WORKFLOWS:
echo   12. Test Temporal workflows
echo.
echo 🌐 WEB INTERFACES:
echo   13. Open all web UIs
echo.
echo 0. Exit
echo.
set /p choice=Select option (0-13):

if "%choice%"=="1" goto setup_all
if "%choice%"=="2" goto start_all
if "%choice%"=="3" goto stop_all
if "%choice%"=="4" goto status
if "%choice%"=="5" goto logs
if "%choice%"=="6" goto resources
if "%choice%"=="7" goto redis_manage
if "%choice%"=="8" goto redis_reset
if "%choice%"=="9" goto redis_test
if "%choice%"=="10" goto db_test
if "%choice%"=="11" goto mock_data
if "%choice%"=="12" goto temporal_test
if "%choice%"=="13" goto open_uis
if "%choice%"=="0" goto exit

echo Invalid option. Press any key to continue...
pause >nul
goto menu

:setup_all
cls
echo Starting complete infrastructure setup...
call setup-all.bat
pause
goto menu

:start_all
cls
echo Starting all services without reset...
docker-compose up -d
echo ✓ All services started
pause
goto menu

:stop_all
cls
call stop-all.bat
pause
goto menu

:status
cls
call status-all.bat
pause
goto menu

:logs
cls
echo ========================================
echo    Recent Container Logs
echo ========================================
echo.
echo Select service to view logs:
echo 1. Redis cluster
echo 2. PostgreSQL
echo 3. Temporal
echo 4. Monitoring
echo 5. All services
echo.
set /p log_choice=Select (1-5):

if "%log_choice%"=="1" (
    echo === Redis Cluster Logs ===
    docker logs redis-cluster-init --tail 20
    echo.
    docker logs redis-node-1 --tail 10
)
if "%log_choice%"=="2" (
    echo === PostgreSQL Logs ===
    docker logs postgres-app --tail 15
    echo.
    docker logs postgres-temporal --tail 15
)
if "%log_choice%"=="3" (
    echo === Temporal Logs ===
    docker logs temporal-server --tail 15
    echo.
    docker logs temporal-ui --tail 10
)
if "%log_choice%"=="4" (
    echo === Monitoring Logs ===
    docker logs jaeger --tail 10
    echo.
    docker logs prometheus --tail 10
    echo.
    docker logs grafana --tail 10
)
if "%log_choice%"=="5" (
    docker-compose logs --tail 5
)
pause
goto menu

:resources
cls
echo ========================================
echo    Resource Usage Monitoring
echo ========================================
echo.
echo Real-time resource usage (press Ctrl+C to stop):
docker stats
pause
goto menu

:redis_manage
cls
call redis-setup.bat
goto menu

:redis_reset
cls
echo Resetting Redis cluster only...
call scripts\reset-redis-cluster.bat
pause
goto menu

:redis_test
cls
echo ========================================
echo    Redis Operations Test
echo ========================================
echo.
echo Testing Redis cluster operations...
echo.
echo Setting test data...
docker exec redis-node-1 redis-cli -c -p 7001 set test:key1 "Hello Redis Cluster" EX 300
docker exec redis-node-1 redis-cli -c -p 7001 set test:key2 "Node distribution test" EX 300
docker exec redis-node-1 redis-cli -c -p 7001 set test:key3 "Performance test data" EX 300

echo.
echo Reading test data...
echo Key 1:
docker exec redis-node-1 redis-cli -c -p 7001 get test:key1
echo Key 2:
docker exec redis-node-1 redis-cli -c -p 7001 get test:key2
echo Key 3:
docker exec redis-node-1 redis-cli -c -p 7001 get test:key3

echo.
echo Cluster key distribution:
docker exec redis-node-1 redis-cli -c -p 7001 cluster keyslot test:key1
docker exec redis-node-1 redis-cli -c -p 7001 cluster keyslot test:key2
docker exec redis-node-1 redis-cli -c -p 7001 cluster keyslot test:key3

echo.
echo ✅ Redis cluster test completed
pause
goto menu

:db_test
cls
echo ========================================
echo    Database Connection Test
echo ========================================
echo.
echo Testing PostgreSQL connections...
echo.
echo App Database (port 5432):
docker exec postgres-app psql -U ecommerce -d ecommerce -c "SELECT version();" 2>nul
if %ERRORLEVEL% EQU 0 (
    echo ✅ App database connection: OK
) else (
    echo ❌ App database connection: FAILED
)

echo.
echo Temporal Database (port 5433):
docker exec postgres-temporal psql -U temporal -d temporal -c "SELECT version();" 2>nul
if %ERRORLEVEL% EQU 0 (
    echo ✅ Temporal database connection: OK
) else (
    echo ❌ Temporal database connection: FAILED
)
pause
goto menu

:mock_data
cls
echo ========================================
echo    Loading Mock Data
echo ========================================
echo.
echo Loading mock data into application database...
if exist "scripts\load-mock-data.sh" (
    bash scripts/load-mock-data.sh
    echo ✅ Mock data loaded
) else (
    echo ⚠ Mock data script not found
)
pause
goto menu

:temporal_test
cls
echo ========================================
echo    Temporal Workflow Test
echo ========================================
echo.
echo Testing Temporal server connection...
powershell -Command "Test-NetConnection localhost -Port 7233"
echo.
echo To test workflows, start your NestJS app and create an order:
echo curl -X POST http://localhost:3001/api/v1/orders ^
echo   -H "Content-Type: application/json" ^
echo   -d "{\"customerId\": 13, \"items\": [{\"productId\": 24, \"quantity\": 1}]}"
echo.
echo Then check Temporal UI: http://localhost:8080
pause
goto menu

:open_uis
cls
echo ========================================
echo    Opening Web Interfaces
echo ========================================
echo.
echo Opening web interfaces in your default browser...
start http://localhost:3001
start http://localhost:3001/dashboard.html
start http://localhost:8080
start http://localhost:16686
start http://localhost:9090
start http://localhost:3000
echo.
echo ✅ All interfaces opened
pause
goto menu

:exit
cls
echo ========================================
echo    Thanks for using Infrastructure Management!
echo ========================================
echo.
echo Current status:
docker-compose ps
echo.
echo Remember:
echo • Use 'setup-all.bat' to reset everything
echo • Use 'status-all.bat' to check services
echo • Use 'stop-all.bat' to stop everything
echo.
exit /b 0