@echo off
title Redis Cluster Management

:menu
cls
echo ========================================
echo      Redis Cluster Management
echo ========================================
echo.
echo 1. Reset cluster (full reinstall)
echo 2. Check cluster health
echo 3. Troubleshoot cluster
echo 4. Start only cluster nodes
echo 5. Stop cluster
echo 6. View cluster logs
echo 7. Exit
echo.
set /p choice=Select option (1-7):

if "%choice%"=="1" goto reset
if "%choice%"=="2" goto check
if "%choice%"=="3" goto troubleshoot
if "%choice%"=="4" goto start
if "%choice%"=="5" goto stop
if "%choice%"=="6" goto logs
if "%choice%"=="7" goto exit

echo Invalid option. Press any key to continue...
pause >nul
goto menu

:reset
cls
echo Starting full cluster reset...
call scripts\reset-redis-cluster.bat
echo.
echo Press any key to return to menu...
pause >nul
goto menu

:check
cls
echo Checking cluster health...
call scripts\check-redis-cluster.bat
echo.
echo Press any key to return to menu...
pause >nul
goto menu

:troubleshoot
cls
echo Running troubleshooting diagnostics...
call scripts\troubleshoot-redis.bat
echo.
echo Press any key to return to menu...
pause >nul
goto menu

:start
cls
echo Starting Redis cluster nodes...
docker-compose up -d redis-node-1 redis-node-2 redis-node-3 redis-node-4 redis-node-5 redis-node-6
echo.
echo Waiting 10 seconds for nodes to start...
timeout /t 10 /nobreak >nul
echo.
echo Starting cluster initialization...
docker-compose up -d redis-cluster-init
echo.
echo Cluster startup initiated. Use option 2 to check status.
echo Press any key to return to menu...
pause >nul
goto menu

:stop
cls
echo Stopping Redis cluster...
docker-compose stop redis-node-1 redis-node-2 redis-node-3 redis-node-4 redis-node-5 redis-node-6 redis-cluster-init
echo ✓ Cluster stopped
echo Press any key to return to menu...
pause >nul
goto menu

:logs
cls
echo ========================================
echo      Recent Cluster Logs
echo ========================================
echo.
echo === Cluster Init Logs ===
docker logs redis-cluster-init --tail 15
echo.
echo === Node 1 Logs ===
docker logs redis-node-1 --tail 10
echo.
echo === Node 2 Logs ===
docker logs redis-node-2 --tail 10
echo.
echo Press any key to return to menu...
pause >nul
goto menu

:exit
echo.
echo Thanks for using Redis Cluster Management!
echo.
exit /b 0