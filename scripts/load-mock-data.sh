#!/bin/bash

# ================================================
# SCRIPT PARA CARGAR DATA MOCK EN VANTI DATABASE
# ================================================

set -e  # Salir en caso de error

# Colores para output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Configuración de base de datos
DB_HOST="${POSTGRES_HOST:-localhost}"
DB_PORT="${POSTGRES_PORT:-5432}"
DB_NAME="${POSTGRES_DB:-ecommerce}"
DB_USER="${POSTGRES_USER:-ecommerce}"
DB_PASSWORD="${POSTGRES_PASSWORD:-ecommerce123}"

# Configuración por defecto de cantidad de registros
DEFAULT_CUSTOMERS=1000
DEFAULT_PRODUCTS=200
DEFAULT_ORDERS=2000
DEFAULT_MAX_ORDER_ITEMS=5

echo -e "${BLUE}=================================================${NC}"
echo -e "${BLUE}    VANTI E-COMMERCE MOCK DATA GENERATOR      ${NC}"
echo -e "${BLUE}=================================================${NC}"
echo ""

# Función para mostrar ayuda
show_help() {
    echo "Uso: $0 [opciones]"
    echo ""
    echo "Opciones:"
    echo "  -c, --customers NUM      Número de clientes a generar (default: $DEFAULT_CUSTOMERS)"
    echo "  -p, --products NUM       Número de productos a generar (default: $DEFAULT_PRODUCTS)"
    echo "  -o, --orders NUM         Número de órdenes a generar (default: $DEFAULT_ORDERS)"
    echo "  -i, --max-items NUM      Máximo items por orden (default: $DEFAULT_MAX_ORDER_ITEMS)"
    echo "  --clean                  Limpiar tablas antes de insertar"
    echo "  --no-indices             No crear índices de performance"
    echo "  -h, --help              Mostrar esta ayuda"
    echo ""
    echo "Variables de entorno:"
    echo "  POSTGRES_HOST           Host de PostgreSQL (default: localhost)"
    echo "  POSTGRES_PORT           Puerto de PostgreSQL (default: 5432)"
    echo "  POSTGRES_DB             Nombre de la base de datos (default: ecommerce)"
    echo "  POSTGRES_USER           Usuario de PostgreSQL (default: ecommerce)"
    echo "  POSTGRES_PASSWORD       Contraseña de PostgreSQL (default: ecommerce123)"
    echo ""
    echo "Ejemplos:"
    echo "  $0                                    # Usar valores por defecto"
    echo "  $0 -c 5000 -p 500 -o 10000          # Generar más data"
    echo "  $0 --clean -c 100 -p 50 -o 200      # Limpiar y generar poca data"
    echo "  $0 -c 10000 --no-indices            # Sin crear índices"
}

# Valores por defecto
CUSTOMERS=$DEFAULT_CUSTOMERS
PRODUCTS=$DEFAULT_PRODUCTS
ORDERS=$DEFAULT_ORDERS
MAX_ORDER_ITEMS=$DEFAULT_MAX_ORDER_ITEMS
CLEAN_TABLES=false
CREATE_INDICES=true

# Procesar argumentos
while [[ $# -gt 0 ]]; do
    case $1 in
        -c|--customers)
            CUSTOMERS="$2"
            shift 2
            ;;
        -p|--products)
            PRODUCTS="$2"
            shift 2
            ;;
        -o|--orders)
            ORDERS="$2"
            shift 2
            ;;
        -i|--max-items)
            MAX_ORDER_ITEMS="$2"
            shift 2
            ;;
        --clean)
            CLEAN_TABLES=true
            shift
            ;;
        --no-indices)
            CREATE_INDICES=false
            shift
            ;;
        -h|--help)
            show_help
            exit 0
            ;;
        *)
            echo -e "${RED}Error: Opción desconocida $1${NC}"
            show_help
            exit 1
            ;;
    esac
done

# Validar que los valores sean números
if ! [[ "$CUSTOMERS" =~ ^[0-9]+$ ]] || [ "$CUSTOMERS" -lt 1 ]; then
    echo -e "${RED}Error: El número de clientes debe ser un entero positivo${NC}"
    exit 1
fi

if ! [[ "$PRODUCTS" =~ ^[0-9]+$ ]] || [ "$PRODUCTS" -lt 1 ]; then
    echo -e "${RED}Error: El número de productos debe ser un entero positivo${NC}"
    exit 1
fi

if ! [[ "$ORDERS" =~ ^[0-9]+$ ]] || [ "$ORDERS" -lt 1 ]; then
    echo -e "${RED}Error: El número de órdenes debe ser un entero positivo${NC}"
    exit 1
fi

if ! [[ "$MAX_ORDER_ITEMS" =~ ^[0-9]+$ ]] || [ "$MAX_ORDER_ITEMS" -lt 1 ]; then
    echo -e "${RED}Error: El máximo de items por orden debe ser un entero positivo${NC}"
    exit 1
fi

# Mostrar configuración
echo -e "${YELLOW}Configuración:${NC}"
echo "  📊 Base de datos: $DB_HOST:$DB_PORT/$DB_NAME"
echo "  👥 Clientes: $CUSTOMERS"
echo "  📦 Productos: $PRODUCTS"
echo "  🛒 Órdenes: $ORDERS"
echo "  📋 Max items por orden: $MAX_ORDER_ITEMS"
echo "  🧹 Limpiar tablas: $CLEAN_TABLES"
echo "  🚀 Crear índices: $CREATE_INDICES"
echo ""

# Confirmar antes de proceder
read -p "¿Continuar con la generación de data? (y/N): " -n 1 -r
echo
if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo -e "${YELLOW}Operación cancelada${NC}"
    exit 0
fi

# Verificar conexión a la base de datos
echo -e "${BLUE}🔌 Verificando conexión a la base de datos...${NC}"
if ! PGPASSWORD="$DB_PASSWORD" psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -c "SELECT 1;" > /dev/null 2>&1; then
    echo -e "${RED}❌ Error: No se puede conectar a la base de datos${NC}"
    echo "Verifica la configuración de conexión y que PostgreSQL esté corriendo"
    exit 1
fi
echo -e "${GREEN}✅ Conexión exitosa${NC}"

# Crear archivo SQL temporal con las variables sustituidas
TEMP_SQL=$(mktemp)
trap "rm -f $TEMP_SQL" EXIT

echo -e "${BLUE}📝 Preparando script SQL...${NC}"

# Substituir variables en el script
sed \
    -e "s/:customers_count/$CUSTOMERS/g" \
    -e "s/:products_count/$PRODUCTS/g" \
    -e "s/:orders_count/$ORDERS/g" \
    -e "s/:max_order_items/$MAX_ORDER_ITEMS/g" \
    "$(dirname "$0")/generate-mock-data.sql" > "$TEMP_SQL"

# Si se requiere limpiar, descomentar las líneas de limpieza
if [ "$CLEAN_TABLES" = true ]; then
    echo -e "${YELLOW}🧹 Configurando limpieza de tablas...${NC}"
    sed -i 's/^-- TRUNCATE/TRUNCATE/g' "$TEMP_SQL"
    sed -i 's/^-- ALTER SEQUENCE/ALTER SEQUENCE/g' "$TEMP_SQL"
fi

# Si se requiere crear índices, descomentar las líneas de índices
if [ "$CREATE_INDICES" = true ]; then
    echo -e "${YELLOW}🚀 Configurando creación de índices...${NC}"
    sed -i 's/^-- CREATE INDEX/CREATE INDEX/g' "$TEMP_SQL"
fi

# Ejecutar el script
echo -e "${BLUE}⚡ Iniciando generación de data mock...${NC}"
echo "Esto puede tomar varios minutos dependiendo de la cantidad de registros..."
echo ""

START_TIME=$(date +%s)

if PGPASSWORD="$DB_PASSWORD" psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -f "$TEMP_SQL"; then
    END_TIME=$(date +%s)
    DURATION=$((END_TIME - START_TIME))

    echo ""
    echo -e "${GREEN}=================================================${NC}"
    echo -e "${GREEN}✅ Data mock generada exitosamente!${NC}"
    echo -e "${GREEN}=================================================${NC}"
    echo -e "${GREEN}📊 Tiempo total: ${DURATION}s${NC}"
    echo ""
    echo -e "${YELLOW}📈 Estadísticas generadas:${NC}"
    echo "  👥 Clientes: $CUSTOMERS"
    echo "  📦 Productos: $PRODUCTS"
    echo "  🛒 Órdenes: $ORDERS"
    echo "  📋 Items estimados: ~$((ORDERS * MAX_ORDER_ITEMS / 2))"
    echo ""
    echo -e "${BLUE}🚀 La base de datos está lista para testing!${NC}"
    echo ""
    echo -e "${YELLOW}Próximos pasos:${NC}"
    echo "  1. Iniciar el middleware: npm run start:dev"
    echo "  2. Probar endpoints con Postman"
    echo "  3. Verificar métricas en Grafana (http://localhost:3000)"
    echo "  4. Monitorear Redis Cluster"

else
    echo ""
    echo -e "${RED}=================================================${NC}"
    echo -e "${RED}❌ Error durante la generación de data${NC}"
    echo -e "${RED}=================================================${NC}"
    echo ""
    echo "Revisa los logs anteriores para más detalles del error."
    exit 1
fi