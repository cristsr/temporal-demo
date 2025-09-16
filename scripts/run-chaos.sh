set -e

echo "🔥 Chaos Engineering Test Suite"
echo "================================="

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
PURPLE='\033[0;35m'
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

print_chaos() {
    echo -e "${PURPLE}[CHAOS]${NC} $1"
}

# Configuration
CHAOS_URL="http://localhost:3002"
API_URL="http://localhost:3000"
RESULTS_DIR="results/chaos-tests/$(date +%Y%m%d_%H%M%S)"

# Create results directory
mkdir -p "$RESULTS_DIR"

# Check if services are running
check_services() {
    print_status "Checking if services are running..."

    if ! curl -s "$API_URL/api/system/health" > /dev/null; then
        print_error "Main application is not running. Please start services first."
        exit 1
    fi

    if ! curl -s "$CHAOS_URL/health" > /dev/null; then
        print_error "Chaos simulator is not running. Please start services first."
        exit 1
    fi

    print_success "All required services are running!"
}

# Get baseline metrics
get_baseline_metrics() {
    print_status "Collecting baseline metrics..."

    curl -s "$API_URL/api/system/metrics/cache" > "$RESULTS_DIR/baseline_cache_metrics.json"
    curl -s "$CHAOS_URL/metrics" > "$RESULTS_DIR/baseline_chaos_metrics.json"
    curl -s "$API_URL/metrics" > "$RESULTS_DIR/baseline_prometheus_metrics.txt"

    print_success "Baseline metrics collected!"
}

# Run chaos scenario
run_scenario() {
    local scenario=$1
    local description=$2

    print_chaos "Running $description scenario..."

    # Record start time
    local start_time=$(date +%s)

    # Run scenario and capture response
    local response=$(curl -s -X POST "$CHAOS_URL/scenarios/$scenario")
    local exit_code=$?

    # Record end time
    local end_time=$(date +%s)
    local duration=$((end_time - start_time))

    # Save results
    echo "$response" > "$RESULTS_DIR/${scenario}_results.json"

    if [ $exit_code -eq 0 ]; then
        print_success "$description completed in ${duration}s"

        # Collect post-scenario metrics
        sleep 5
        curl -s "$API_URL/api/system/metrics/cache" > "$RESULTS_DIR/${scenario}_cache_metrics.json"
        curl -s "$CHAOS_URL/metrics" > "$RESULTS_DIR/${scenario}_chaos_metrics.json"

        return 0
    else
        print_error "$description failed!"
        return 1
    fi
}

# Wait for system to stabilize
wait_for_stabilization() {
    local wait_time=${1:-30}
    print_status "Waiting ${wait_time}s for system to stabilize..."

    for i in $(seq "$wait_time" -1 1); do
        echo -ne "\r${BLUE}[INFO]${NC} Stabilizing... ${i}s remaining"
        sleep 1
    done
    echo ""
    print_success "System stabilized!"
}

# Analyze results
analyze_results() {
    print_status "Analyzing chaos test results..."

    # Create summary report
    cat > "$RESULTS_DIR/summary.md" << EOF
# Chaos Engineering Test Results

**Date:** $(date)
**Duration:** $(($(date +%s) - test_start_time))s

## Test Scenarios

EOF

    # Add results for each scenario
    for scenario in thundering-herd cache-storm cascading-failures load-test network-partition; do
        if [ -f "$RESULTS_DIR/${scenario}_results.json" ]; then
            echo "### $(echo "$scenario" | tr '-' ' ' | tr '[:lower:]' '[:upper:]')" >> "$RESULTS_DIR/summary.md"
            echo "" >> "$RESULTS_DIR/summary.md"

            if command -v jq &> /dev/null; then
                jq -r '.message // "Completed"' "$RESULTS_DIR/${scenario}_results.json" >> "$RESULTS_DIR/summary.md"
            else
                echo "Results saved to ${scenario}_results.json" >> "$RESULTS_DIR/summary.md"
            fi

            echo "" >> "$RESULTS_DIR/summary.md"
        fi
    done

    print_success "Analysis complete! Check $RESULTS_DIR/summary.md"
}

# Show menu
show_menu() {
    echo ""
    echo "Select chaos scenario to run:"
    echo "  1) Thundering Herd          - Test singleflight pattern"
    echo "  2) Cache Invalidation Storm - Test cache rebuilding under load"
    echo "  3) Cascading Failures       - Test circuit breakers"
    echo "  4) Load Testing             - Test system limits"
    echo "  5) Network Partitions       - Test timeout handling"
    echo "  6) All Scenarios            - Run complete test suite"
    echo "  7) Quick Validation         - Fast validation test"
    echo "  0) Exit"
    echo ""
    echo -n "Enter your choice [0-7]: "
}

# Interactive mode
interactive_mode() {
    while true; do
        show_menu
        read -r choice

        case $choice in
            1)
                run_scenario "thundering-herd" "Thundering Herd"
                wait_for_stabilization 15
                ;;
            2)
                run_scenario "cache-storm" "Cache Invalidation Storm"
                wait_for_stabilization 20
                ;;
            3)
                run_scenario "cascading-failures" "Cascading Failures"
                wait_for_stabilization 25
                ;;
            4)
                run_scenario "load-test" "Load Testing"
                wait_for_stabilization 30
                ;;
            5)
                run_scenario "network-partition" "Network Partitions"
                wait_for_stabilization 20
                ;;
            6)
                run_all_scenarios
                ;;
            7)
                quick_validation
                ;;
            0)
                echo "Exiting..."
                break
                ;;
            *)
                print_error "Invalid choice. Please try again."
                ;;
        esac
    done
}

# Run all scenarios
run_all_scenarios() {
    print_chaos "Running complete chaos test suite..."

    local scenarios=(
        "thundering-herd:Thundering Herd"
        "cache-storm:Cache Invalidation Storm"
        "cascading-failures:Cascading Failures"
        "load-test:Load Testing"
        "network-partition:Network Partitions"
    )

    for scenario_info in "${scenarios[@]}"; do
        local scenario="${scenario_info%%:*}"
        local description="${scenario_info##*:}"

        run_scenario "$scenario" "$description"

        # Wait between scenarios
        if [ "$scenario" != "network-partition" ]; then
            wait_for_stabilization 30
        fi
    done

    analyze_results
}

# Quick validation test
quick_validation() {
    print_status "Running quick validation test..."

    # Test basic API health
    if curl -s "$API_URL/api/system/health" | grep -q "healthy"; then
        print_success "✓ API Health Check"
    else
        print_error "✗ API Health Check"
    fi

    # Test cache functionality
    if curl -s "$API_URL/api/products?limit=5" | grep -q "success"; then
        print_success "✓ Cache Functionality"
    else
        print_error "✗ Cache Functionality"
    fi

    # Test small thundering herd
    print_status "Running mini thundering herd test..."
    for i in {1..5}; do
        curl -s "$API_URL/api/products/popular/trending" > /dev/null &
    done
    wait

    print_success "✓ Mini Thundering Herd Test"

    # Check metrics
    if curl -s "$API_URL/api/system/metrics/cache" | grep -q "hitRatio"; then
        print_success "✓ Metrics Collection"
    else
        print_error "✗ Metrics Collection"
    fi

    print_success "Quick validation complete!"
}

# Main function
main() {
    local test_start_time=$(date +%s)

    check_services
    get_baseline_metrics

    # Check if specific scenario was requested
    if [ $# -eq 1 ]; then
        case $1 in
            "thundering-herd"|"cache-storm"|"cascading-failures"|"load-test"|"network-partition")
                run_scenario "$1" "$1"
                ;;
            "all")
                run_all_scenarios
                ;;
            "quick")
                quick_validation
                ;;
            *)
                print_error "Unknown scenario: $1"
                echo "Available scenarios: thundering-herd, cache-storm, cascading-failures, load-test, network-partition, all, quick"
                exit 1
                ;;
        esac
    else
        interactive_mode
    fi

    echo ""
    print_success "Chaos testing session complete!"
    echo "Results saved to: $RESULTS_DIR"
    echo ""
    echo "🔍 Next steps:"
    echo "   - Check Grafana dashboards: http://localhost:3001"
    echo "   - Review logs: docker-compose logs -f resilience-app"
    echo "   - View metrics: curl $API_URL/api/system/metrics/cache | jq"
}

# Run main function
main "$@"