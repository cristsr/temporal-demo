@echo off
title Stop All Infrastructure

echo ========================================
echo    Stopping All Infrastructure
echo ========================================
echo.

echo [1/4] Stopping application services...
docker-compose stop ecommerce-middleware 2>nul
echo ✓ Application stopped

echo.
echo [2/4] Stopping Redis cluster...
docker-compose stop redis-node-1 redis-node-2 redis-node-3 redis-node-4 redis-node-5 redis-node-6 redis-cluster-init
echo ✓ Redis cluster stopped

echo.
echo [3/4] Stopping databases and workflow engine...
docker-compose stop postgres-app postgres-temporal temporal-server temporal-ui
echo ✓ Databases and Temporal stopped

echo.
echo [4/4] Stopping monitoring services...
docker-compose stop jaeger prometheus grafana
echo ✓ Monitoring services stopped

echo.
echo ========================================
echo    All Services Stopped
echo ========================================

echo.
echo Status:
docker-compose ps

echo.
echo To completely remove (including data):
echo   docker-compose down -v
echo.
echo To restart everything:
echo   setup-all.bat

pause