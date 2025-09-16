#!/bin/bash
set -e

echo "🚀 Setting up Resilience Lab..."

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Function to print colored output
print_status() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

print_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Check if required tools are installed
check_requirements() {
    print_status "Checking requirements..."

    if ! command -v docker &> /dev/null; then
        print_error "Docker is not installed. Please install Docker first."
        exit 1
    fi

    if ! command -v docker-compose &> /dev/null; then
        print_error "Docker Compose is not installed. Please install Docker Compose first."
        exit 1
    fi

    if ! command -v curl &> /dev/null; then
        print_warning "curl is not installed. Some health checks may fail."
    fi

    if ! command -v jq &> /dev/null; then
        print_warning "jq is not installed. JSON formatting in scripts will be disabled."
    fi

    print_success "All requirements satisfied!"
}

# Create necessary directories
create_directories() {
    print_status "Creating directory structure..."

    # Create logs directory
    mkdir -p logs

    # Create data directories for volumes
    mkdir -p data/{postgres,mongo,redis,prometheus,grafana}

    # Create temporary chaos test results directory
    mkdir -p results/chaos-tests

    print_success "Directory structure created!"
}

# Set up environment file
setup_environment() {
    print_status "Setting up environment variables..."

    if [ ! -f .env ]; then
        cat > .env << EOF
# Environment Configuration
NODE_ENV=development
LOG_LEVEL=debug
PORT=3000

# Database Configuration
POSTGRES_HOST=postgres
POSTGRES_PORT=5432
POSTGRES_USER=temporal
POSTGRES_PASSWORD=temporal
POSTGRES_DB=resilience_lab

MONGO_HOST=mongo
MONGO_PORT=27017
MONGO_USER=admin
MONGO_PASSWORD=admin123
MONGO_DB=catalog

# Redis Configuration (Simple Redis, not cluster)
REDIS_HOST=redis
REDIS_PORT=6379
REDIS_PASSWORD=
REDIS_KEY_PREFIX=resilience:
REDIS_DB=0

# Temporal Configuration
TEMPORAL_HOST=temporal
TEMPORAL_PORT=7233
TEMPORAL_NAMESPACE=default
TEMPORAL_TASK_QUEUE=resilience-queue

# Cache Configuration
CACHE_LOCAL_MAX_SIZE=1000
CACHE_LOCAL_TTL=300
CACHE_DISTRIBUTED_TTL=600
CACHE_SWR_ENABLED=true
CACHE_SWR_STALE_TIME=900
CACHE_SINGLEFLIGHT_ENABLED=true

# Circuit Breaker Configuration
CIRCUIT_BREAKER_ENABLED=true
CIRCUIT_BREAKER_TIMEOUT=10000
CIRCUIT_BREAKER_ERROR_THRESHOLD=50
CIRCUIT_BREAKER_RESET_TIMEOUT=30000

# Retry Configuration
RETRY_ENABLED=true
RETRY_MAX_ATTEMPTS=3
RETRY_BASE_DELAY=1000
RETRY_MAX_DELAY=10000
RETRY_JITTER=true

# Monitoring
ENABLE_METRICS=true
CACHE_METRICS_ENABLED=true
CACHE_DEBUG=true

# Chaos Testing
CHAOS_ENABLED=true
CHAOS_DEFAULT_FAILURE_RATE=30
EOF
        print_success "Environment file created: .env"
    else
        print_warning "Environment file already exists: .env"
    fi
}

# Pull required Docker images
pull_images() {
    print_status "Pulling Docker images..."

    docker-compose pull

    print_success "Docker images pulled successfully!"
}

# Build custom images
build_images() {
    print_status "Building custom Docker images..."

    docker-compose build --no-cache

    print_success "Custom images built successfully!"
}

# Initialize databases
init_databases() {
    print_status "Initializing databases..."

    # Start only database services first
    docker-compose up -d postgres mongo

    print_status "Waiting for databases to be ready..."
    sleep 30

    # Wait for PostgreSQL to be ready
    print_status "Waiting for PostgreSQL..."
    until docker-compose exec -T postgres pg_isready -U temporal -d resilience_lab; do
        sleep 2
    done
    print_success "PostgreSQL is ready!"

    # Wait for MongoDB to be ready
    print_status "Waiting for MongoDB..."
    until docker-compose exec -T mongo mongosh --eval "db.adminCommand('ping')" --quiet; do
        sleep 2
    done
    print_success "MongoDB is ready!"

    print_success "Databases initialized successfully!"
}

# Setup Redis (Simple, not cluster)
setup_redis() {
    print_status "Setting up Redis..."

    # Start Redis
    docker-compose up -d redis

    print_status "Waiting for Redis to be ready..."
    sleep 5

    # Verify Redis status
    print_status "Verifying Redis..."
    if docker-compose exec -T redis redis-cli ping | grep -q PONG; then
        print_success "Redis is responding correctly!"
    else
        print_warning "Redis ping failed, but service might still be starting..."
    fi

    print_success "Redis setup complete!"
}

# Start all services
start_all_services() {
    print_status "Starting all services..."

    docker-compose up -d

    print_status "Waiting for all services to be ready..."
    sleep 30

    print_success "All services started!"
}

# Verify installation
verify_installation() {
    print_status "Verifying installation..."

    # Check if all services are running
    if docker-compose ps | grep -q "Exit"; then
        print_error "Some services failed to start. Check with: docker-compose ps"
        return 1
    fi

    # Test API health
    print_status "Testing API health..."
    if curl -f -s http://localhost:3000/api/system/health > /dev/null; then
        print_success "API is healthy!"
    else
        print_warning "API health check failed. Service might still be starting..."
    fi

    # Test Chaos Simulator (if exists)
    print_status "Testing Chaos Simulator..."
    if curl -f -s http://localhost:3002/health > /dev/null; then
        print_success "Chaos Simulator is healthy!"
    else
        print_warning "Chaos Simulator health check failed. Service might still be starting or not configured..."
    fi

    # Test Grafana
    print_status "Testing Grafana..."
    if curl -f -s http://localhost:3001/api/health > /dev/null; then
        print_success "Grafana is healthy!"
    else
        print_warning "Grafana health check failed. Service might still be starting..."
    fi

    print_success "Installation verification complete!"
}

# Show access information
show_access_info() {
    echo ""
    echo "🎉 Resilience Lab setup complete!"
    echo ""
    echo "📋 Access Information:"
    echo "════════════════════════════════════════════════════════════"
    echo "🌐 Main Application:       http://localhost:3000"
    echo "📖 API Documentation:     http://localhost:3000/api/docs"
    echo "📊 System Health:         http://localhost:3000/api/system/health"
    echo "📊 Real-time Dashboard:   http://localhost:3000/api/system/dashboard"
    echo ""
    echo "🔥 Chaos Simulator:       http://localhost:3002"
    echo "📈 Prometheus:            http://localhost:9090"
    echo "📊 Grafana:               http://localhost:3001 (admin/admin123)"
    echo "⏱️  Temporal UI:           http://localhost:8080"
    echo ""
    echo "🗄️ Database Connections:"
    echo "   PostgreSQL:            localhost:5432 (temporal/temporal)"
    echo "   MongoDB:               localhost:27017 (admin/admin123)"
    echo "   Redis:                 localhost:6379"
    echo ""
    echo "🚀 Quick Start Commands:"
    echo "════════════════════════════════════════════════════════════"
    echo "   ./scripts/check-health.sh     # Check system health"
    echo "   ./scripts/run-chaos.sh        # Run chaos scenarios"
    echo "   ./scripts/start-dev.sh        # Start in development mode"
    echo ""
    echo "🧪 Chaos Testing:"
    echo "   curl -X POST http://localhost:3002/scenarios/thundering-herd"
    echo "   curl -X POST http://localhost:3002/scenarios/cache-storm"
    echo "   curl -X POST http://localhost:3002/scenarios/all"
    echo ""
    echo "📊 View Metrics:"
    echo "   curl http://localhost:3000/api/system/metrics/cache | jq"
    echo "   curl http://localhost:3000/api/system/health | jq"
    echo "   curl http://localhost:3000/api/system/dashboard | jq"
    echo ""
    echo "🔧 Service Management:"
    echo "   curl -X POST http://localhost:3000/api/system/services/temporal/restart"
    echo "   curl -X POST http://localhost:3000/api/system/cache/clear"
    echo ""
}

# Main setup function
main() {
    echo "🔬 Resilience Lab Setup Script"
    echo "================================"
    echo ""

    check_requirements
    create_directories
    setup_environment
    pull_images
    build_images
    init_databases
    setup_redis
    start_all_services
    verify_installation
    show_access_info

    echo ""
    print_success "Setup completed successfully! 🎉"
    echo ""
    echo "💡 Tip: Run './scripts/check-health.sh' to verify all services are working correctly."
    echo "💡 Open the dashboard.html file in your browser for real-time monitoring."
    echo ""
}

# Run main function
main "$@"