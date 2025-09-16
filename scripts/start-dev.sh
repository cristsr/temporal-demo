#!/bin/bash
set -e

echo "🔧 Starting Resilience Lab in Development Mode..."

# Colors
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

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

# Check if already running
if docker-compose ps | grep -q "Up"; then
    print_warning "Some services are already running."
    echo "Do you want to restart? (y/N)"
    read -r response
    if [[ "$response" =~ ^([yY][eE][sS]|[yY])$ ]]; then
        print_status "Stopping existing services..."
        docker-compose down
        sleep 5
    else
        print_status "Continuing with existing services..."
    fi
fi

# Start in development mode
print_status "Starting services in development mode..."

# Start infrastructure first
print_status "Starting infrastructure services..."
docker-compose up -d postgres mongo redis
docker-compose up -d postgres mongo redis redis-secondary

# Wait for services to initialize
print_status "Waiting for databases to initialize..."
sleep 15

# Verify PostgreSQL
print_status "Checking PostgreSQL..."
until docker-compose exec -T postgres pg_isready -U temporal -d resilience_lab > /dev/null 2>&1; do
    print_warning "Waiting for PostgreSQL to be ready..."
    sleep 2
done
print_success "PostgreSQL is ready!"

# Verify MongoDB
print_status "Checking MongoDB..."
until docker-compose exec -T mongo mongosh --eval "db.adminCommand('ping')" --quiet > /dev/null 2>&1; do
    print_warning "Waiting for MongoDB to be ready..."
    sleep 2
done
print_success "MongoDB is ready!"

# Verify Redis
print_status "Checking Redis..."
until docker-compose exec -T redis redis-cli ping | grep -q PONG; do
    print_warning "Waiting for Redis to be ready..."
    sleep 2
done
print_success "Redis is ready!"

print_status "Checking Secondary Redis..."
until docker-compose exec -T redis-secondary redis-cli ping | grep -q PONG; do
    print_warning "Waiting for Secondary Redis to be ready..."
    sleep 2
done
print_success "Secondary Redis is ready!"

# Start monitoring
print_status "Starting monitoring services..."
docker-compose up -d prometheus grafana

# Start Temporal
print_status "Starting Temporal..."
docker-compose up -d temporal temporal-ui

# Wait for Temporal to be ready
print_status "Waiting for Temporal to initialize..."
sleep 20

# Start main application with hot reload
print_status "Starting main application with hot reload..."
docker-compose up -d resilience-app

# Start chaos simulator (if configured)
if docker-compose config --services | grep -q chaos-simulator; then
    print_status "Starting chaos simulator..."
    docker-compose up -d chaos-simulator
fi

# Wait for everything to be ready
print_status "Waiting for all services to be ready..."
sleep 20

# Verify all services
print_status "Verifying services status..."

# Check API health
if curl -f -s http://localhost:3000/api/system/health > /dev/null 2>&1; then
    print_success "API is responding!"
else
    print_warning "API is not responding yet. It might still be starting..."
fi

# Show logs for main application
print_status "Services are starting up..."
echo ""
print_success "All services started in development mode!"
echo ""
echo "📊 Dashboard URLs:"
echo "════════════════════════════════════════════════════════════"
echo "   Main App:          http://localhost:3000"
echo "   API Docs:          http://localhost:3000/api/docs"
echo "   System Health:     http://localhost:3000/api/system/health"
echo "   Dashboard:         http://localhost:3000/api/system/dashboard"
echo "   Grafana:           http://localhost:3001 (admin/admin123)"
echo "   Prometheus:        http://localhost:9090"
echo "   Temporal UI:       http://localhost:8080"

if docker-compose config --services | grep -q chaos-simulator; then
    echo "   Chaos Sim:         http://localhost:3002"
fi

echo ""
echo "📋 Useful Commands:"
echo "════════════════════════════════════════════════════════════"
echo "   View logs:         docker-compose logs -f [service-name]"
echo "   View all logs:     docker-compose logs -f"
echo "   Stop all:          docker-compose down"
echo "   Restart service:   docker-compose restart [service-name]"
echo "   Service status:    docker-compose ps"
echo ""
echo "🔧 Development Tips:"
echo "════════════════════════════════════════════════════════════"
echo "   The application has hot-reload enabled."
echo "   Changes in src/ will automatically restart the app."
echo "   To debug: docker-compose logs -f resilience-app"
echo ""
echo "📊 Check Service Health:"
echo "   curl http://localhost:3000/api/system/health | jq"
echo ""

# Follow logs based on user preference
echo "Do you want to follow the application logs? (Y/n)"
read -r follow_logs

if [[ ! "$follow_logs" =~ ^([nN][oO]|[nN])$ ]]; then
    print_status "Showing application logs (Ctrl+C to stop logs, services will continue running)..."
    docker-compose logs -f resilience-app
else
    print_status "Services are running in the background."
    print_status "Use 'docker-compose logs -f resilience-app' to view logs anytime."
fi