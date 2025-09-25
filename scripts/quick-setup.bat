@echo off
REM ================================================
REM SCRIPT RAPIDO PARA WINDOWS - VANTI MOCK DATA
REM ================================================

setlocal EnableDelayedExpansion

echo ================================================
echo     VANTI E-COMMERCE QUICK SETUP WINDOWS
echo ================================================
echo.

REM Configuración por defecto
set DEFAULT_CUSTOMERS=1000
set DEFAULT_PRODUCTS=200
set DEFAULT_ORDERS=2000

REM Verificar si se pasaron argumentos
if "%1"=="" (
    set CUSTOMERS=%DEFAULT_CUSTOMERS%
    set PRODUCTS=%DEFAULT_PRODUCTS%
    set ORDERS=%DEFAULT_ORDERS%
    echo Usando configuracion por defecto:
) else if "%1"=="small" (
    set CUSTOMERS=100
    set PRODUCTS=50
    set ORDERS=200
    echo Configuracion SMALL para testing rapido:
) else if "%1"=="medium" (
    set CUSTOMERS=1000
    set PRODUCTS=200
    set ORDERS=2000
    echo Configuracion MEDIUM para desarrollo:
) else if "%1"=="large" (
    set CUSTOMERS=5000
    set PRODUCTS=500
    set ORDERS=10000
    echo Configuracion LARGE para testing de carga:
) else if "%1"=="xl" (
    set CUSTOMERS=10000
    set PRODUCTS=1000
    set ORDERS=25000
    echo Configuracion XL para testing de stress:
) else (
    echo.
    echo Uso: %0 [small^|medium^|large^|xl]
    echo.
    echo Configuraciones disponibles:
    echo   small  - 100 clientes, 50 productos, 200 ordenes
    echo   medium - 1000 clientes, 200 productos, 2000 ordenes (default)
    echo   large  - 5000 clientes, 500 productos, 10000 ordenes
    echo   xl     - 10000 clientes, 1000 productos, 25000 ordenes
    echo.
    echo Sin parametros usa configuracion medium
    echo.
    pause
    exit /b 1
)

echo   Clientes: !CUSTOMERS!
echo   Productos: !PRODUCTS!
echo   Ordenes: !ORDERS!
echo.

REM Verificar dependencias
echo Verificando dependencias...

REM Verificar Docker
docker --version >nul 2>&1
if errorlevel 1 (
    echo ERROR: Docker no encontrado. Instala Docker Desktop.
    pause
    exit /b 1
)

REM Verificar Docker Compose
docker-compose --version >nul 2>&1
if errorlevel 1 (
    echo ERROR: Docker Compose no encontrado.
    pause
    exit /b 1
)

echo ✓ Docker y Docker Compose encontrados

REM Verificar si los contenedores están corriendo
echo.
echo Verificando estado de contenedores...
docker ps | findstr postgres-app >nul
if errorlevel 1 (
    echo WARNING: PostgreSQL no está corriendo.
    echo Iniciando servicios con Docker Compose...
    docker-compose up -d postgres-app
    echo Esperando que PostgreSQL esté listo...
    timeout /t 10 /nobreak >nul
) else (
    echo ✓ PostgreSQL está corriendo
)

echo.
echo ================================================
echo Generando data mock para Vanti...
echo ================================================
echo.

REM Crear variables de entorno para el script SQL
set PGPASSWORD=ecommerce123

REM Generar archivo SQL temporal
set TEMP_SQL=%TEMP%\vanti_mock_data_%RANDOM%.sql

REM Crear el archivo SQL con las variables sustituidas
(
echo -- Data mock generada para Vanti E-commerce
echo -- Clientes: !CUSTOMERS!, Productos: !PRODUCTS!, Ordenes: !ORDERS!
echo.
echo \set customers_count !CUSTOMERS!
echo \set products_count !PRODUCTS!
echo \set orders_count !ORDERS!
echo \set max_order_items 5
echo.
) > "%TEMP_SQL%"

REM Agregar el contenido del script principal
type scripts\generate-mock-data.sql >> "%TEMP_SQL%"

REM Ejecutar el script SQL
echo Ejecutando script SQL en PostgreSQL...
docker exec -i postgres-app psql -U ecommerce -d ecommerce -f - < "%TEMP_SQL%"

if errorlevel 1 (
    echo.
    echo ERROR: Falló la ejecución del script SQL
    echo Verifica que PostgreSQL esté corriendo y la conexión sea correcta
    pause
    exit /b 1
)

REM Limpiar archivo temporal
del "%TEMP_SQL%" 2>nul

echo.
echo ================================================
echo ✓ Data mock generada exitosamente!
echo ================================================
echo.
echo Estadisticas:
echo   👥 Clientes: !CUSTOMERS!
echo   📦 Productos: !PRODUCTS!
echo   🛒 Ordenes: !ORDERS!
echo.
echo Servicios disponibles:
echo   🗄️  PostgreSQL: localhost:5432
echo   🔥 Redis Cluster: localhost:7001-7006
echo   📊 Grafana: http://localhost:3000 (admin/admin123)
echo   🔍 Temporal UI: http://localhost:8080
echo   📈 Prometheus: http://localhost:9090
echo.
echo Proximos pasos:
echo   1. Ejecutar: npm run start:dev
echo   2. Probar API en: http://localhost:3002
echo   3. Importar postman-collection.json
echo.

REM Verificar si el middleware está corriendo
echo Verificando si el middleware está corriendo...
curl -s http://localhost:3002/health >nul 2>&1
if errorlevel 1 (
    echo.
    echo NOTA: El middleware no está corriendo.
    echo Para iniciarlo ejecuta: npm run start:dev
    echo.
) else (
    echo ✓ Middleware está corriendo en http://localhost:3002
    echo.
    echo 🚀 Todo listo! El sistema Vanti está funcionando.
)

pause