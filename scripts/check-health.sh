set -e

echo "🏥 Resilience Lab Health Check"
echo "==============================="

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

print_status() {
    echo -e "${BLUE}[CHECK]${NC} $1"
}

print_success() {
    echo -e "${GREEN}[✓ PASS]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[⚠ WARN]${NC} $1"
}

print_error() {
    echo -e "${RED}[✗ FAIL]${NC} $1"
}

# Health check counters
TOTAL_CHECKS=0
PASSED_CHECKS=0
FAILED_CHECKS=0
WARNING_CHECKS=0

# Function to perform health check
health_check() {
    local service_name=$1
    local check_command=$2
    local expected_result=$3
    local is_critical=${4:-true}

    TOTAL_CHECKS=$((TOTAL_CHECKS + 1))
    print_status "Checking $service_name..."

    if eval "$check_command" | grep -q "$expected_result" 2>/dev/null; then
        print_success "$service_name is healthy"
        PASSED_CHECKS=$((PASSED_CHECKS + 1))
        return 0
    else
        if [ "$is_critical" = true ]; then
            print_error "$service_name is unhealthy"
            FAILED_CHECKS=$((FAILED_CHECKS + 1))
        else
            print_warning "$service_name has issues (non-critical)"
            WARNING_CHECKS=$((WARNING_CHECKS + 1))
        fi
        return 1
    fi
}

# Function to check HTTP endpoint
http_check() {
    local name=$1
    local url=$2
    local expected=$3
    local is_critical=${4:-true}

    health_check "$name" "curl -s -f --max-time 10 $url" "$expected" "$is_critical"
}

# Function to check Docker service
docker_check() {
    local service_name=$1

    TOTAL_CHECKS=$((TOTAL_CHECKS + 1))
    print_status "Checking Docker service: $service_name"

    if docker-compose ps "$service_name" | grep -q "Up"; then
        print_success "$service_name container is running"
        PASSED_CHECKS=$((PASSED_CHECKS + 1))
        return 0
    else
        print_error "$service_name container is not running"
        FAILED_CHECKS=$((FAILED_CHECKS + 1))
        return 1
    fi
}

echo ""
print_status "Starting comprehensive health check..."
echo ""

# Docker Services Check
echo "🐳 Docker Services:"
echo "-------------------"
docker_check "resilience-app"
docker_check "postgres"
docker_check "mongo"
docker_check "redis-master-1"
docker_check "redis-master-2"
docker_check "redis-master-3"
docker_check "temporal"
docker_check "prometheus"
docker_check "grafana"
docker_check "chaos-simulator"

echo ""

# HTTP Endpoints Check
echo "🌐 HTTP Endpoints:"
echo "------------------"
http_check "Main Application Health" "http://localhost:3000/api/system/health" "healthy"
http_check "Main Application API Docs" "http://localhost:3000/api/docs" "Swagger"
http_check "Chaos Simulator" "http://localhost:3002/health" "healthy"
http_check "Prometheus" "http://localhost:9090/-/healthy" "Prometheus is Healthy"
http_check "Grafana" "http://localhost:3001/api/health" "ok"
http_check "Temporal UI" "http://localhost:8080" "Temporal Web UI" false

echo ""

# Database Connectivity Check
echo "🗄️ Database Connectivity:"
echo "-------------------------"
health_check "PostgreSQL Connection" \
    "docker-compose exec -T postgres pg_isready -U temporal -d resilience_lab" \
    "accepting connections"

health_check "MongoDB Connection" \
    "docker-compose exec -T mongo mongosh --eval 'db.adminCommand(\"ping\")' --quiet" \
    "ok"

echo ""

# Redis Cluster Check
echo "🔴 Redis Cluster:"
echo "----------------"
health_check "Redis Cluster Info" \
    "docker-compose exec -T redis-master-1 redis-cli cluster info" \
    "cluster_state:ok"

health_check "Redis Cluster Nodes" \
    "docker-compose exec -T redis-master-1 redis-cli cluster nodes" \
    "master"

echo ""

# Application-Specific Checks
echo "🎯 Application Features:"
echo "-----------------------"
http_check "Cache Metrics Endpoint" "http://localhost:3000/api/system/metrics/cache" "hitRatio"
http_check "Products API" "http://localhost:3000/api/products?limit=1" "success"
http_check "Prometheus Metrics" "http://localhost:3000/metrics" "resilience_lab_"

echo ""

# Performance Checks
echo "⚡ Performance Checks:"
echo "--------------------"

# Check response times
print_status "Checking API response times..."
API_RESPONSE_TIME=$(curl -o /dev/null -s -w "%{time_total}" http://localhost:3000/api/system/health)
if (( $(echo "$API_RESPONSE_TIME < 1.0" | bc -l) )); then
    print_success "API response time: ${API_RESPONSE_TIME}s (Good)"
    PASSED_CHECKS=$((PASSED_CHECKS + 1))
elif (( $(echo "$API_RESPONSE_TIME < 5.0" | bc -l) )); then
    print_warning "API response time: ${API_RESPONSE_TIME}s (Acceptable)"
    WARNING_CHECKS=$((WARNING_CHECKS + 1))
else
    print_error "API response time: ${API_RESPONSE_TIME}s (Too slow)"
    FAILED_CHECKS=$((FAILED_CHECKS + 1))
fi
TOTAL_CHECKS=$((TOTAL_CHECKS + 1))

# Check memory usage
print_status "Checking memory usage..."
if command -v docker stats --no-stream &> /dev/null; then
    MEMORY_USAGE=$(docker stats --no-stream --format "table {{.Container}}\t{{.MemUsage}}" | grep resilience-app | awk '{print $2}' | cut -d'/' -f1)
    if [ -n "$MEMORY_USAGE" ]; then
        print_success "Memory usage: $MEMORY_USAGE"
        PASSED_CHECKS=$((PASSED_CHECKS + 1))
    else
        print_warning "Could not determine memory usage"
        WARNING_CHECKS=$((WARNING_CHECKS + 1))
    fi
else
    print_warning "Docker stats not available"
    WARNING_CHECKS=$((WARNING_CHECKS + 1))
fi
TOTAL_CHECKS=$((TOTAL_CHECKS + 1))

echo ""

# Cache Performance Check
echo "💾 Cache Performance:"
echo "--------------------"
print_status "Testing cache functionality..."

# Make a request to populate cache
curl -s "http://localhost:3000/api/products/popular/trending" > /dev/null

# Make the same request again to test cache hit
CACHE_TEST_START=$(date +%s%N)
curl -s "http://localhost:3000/api/products/popular/trending" > /dev/null
CACHE_TEST_END=$(date +%s%N)
CACHE_TEST_DURATION=$(((CACHE_TEST_END - CACHE_TEST_START) / 1000000))

if [ "$CACHE_TEST_DURATION" -lt 100 ]; then
    print_success "Cache hit response time: ${CACHE_TEST_DURATION}ms (Excellent)"
    PASSED_CHECKS=$((PASSED_CHECKS + 1))
elif [ "$CACHE_TEST_DURATION" -lt 500 ]; then
    print_success "Cache hit response time: ${CACHE_TEST_DURATION}ms (Good)"
    PASSED_CHECKS=$((PASSED_CHECKS + 1))
else
    print_warning "Cache hit response time: ${CACHE_TEST_DURATION}ms (Could be better)"
    WARNING_CHECKS=$((WARNING_CHECKS + 1))
fi
TOTAL_CHECKS=$((TOTAL_CHECKS + 1))

echo ""

# Resource Usage Summary
echo "📊 Resource Usage Summary:"
echo "-------------------------"
if command -v docker stats --no-stream &> /dev/null; then
    docker stats --no-stream --format "table {{.Container}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.NetIO}}" | head -10
else
    print_warning "Docker stats not available"
fi

echo ""

# Summary
echo "📋 Health Check Summary:"
echo "========================"
echo "Total Checks: $TOTAL_CHECKS"
echo -e "✅ Passed: ${GREEN}$PASSED_CHECKS${NC}"
echo -e "⚠️  Warnings: ${YELLOW}$WARNING_CHECKS${NC}"
echo -e "❌ Failed: ${RED}$FAILED_CHECKS${NC}"

# Calculate health percentage
HEALTH_PERCENTAGE=$(( (PASSED_CHECKS * 100) / TOTAL_CHECKS ))
echo ""
echo -n "Overall Health: "
if [ "$HEALTH_PERCENTAGE" -ge 90 ]; then
    echo -e "${GREEN}${HEALTH_PERCENTAGE}% (Excellent)${NC}"
elif [ "$HEALTH_PERCENTAGE" -ge 75 ]; then
    echo -e "${YELLOW}${HEALTH_PERCENTAGE}% (Good)${NC}"
else
    echo -e "${RED}${HEALTH_PERCENTAGE}% (Needs Attention)${NC}"
fi

echo ""

# Provide recommendations
if [ "$FAILED_CHECKS" -gt 0 ]; then
    echo "🔧 Recommendations:"
    echo "- Check failed services with: docker-compose logs [service-name]"
    echo "- Restart unhealthy services with: docker-compose restart [service-name]"
    echo "- For database issues, try: docker-compose down && docker-compose up -d"
fi

if [ "$WARNING_CHECKS" -gt 0 ]; then
    echo "💡 Optimization Tips:"
    echo "- Monitor resource usage and consider increasing Docker memory limits"
    echo "- Check Grafana dashboards for performance insights: http://localhost:3001"
    echo "- Review application logs for any recurring warnings"
fi

echo ""
echo "🔗 Quick Links:"
echo "- Main App: http://localhost:3000"
echo "- Grafana: http://localhost:3001 (admin/admin123)"
echo "- API Docs: http://localhost:3000/api/docs"
echo "- Chaos Simulator: http://localhost:3002"
echo ""

# Exit with appropriate code
if [ "$FAILED_CHECKS" -gt 0 ]; then
    exit 1
else
    exit 0
fi