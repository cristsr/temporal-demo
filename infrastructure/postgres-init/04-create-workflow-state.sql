-- infrastructure/postgres-init/04-create-workflow-states.sql
-- Migration to create workflow_states table for resilience

CREATE TABLE IF NOT EXISTS workflow_states (
                                               id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    workflow_id VARCHAR(255) UNIQUE NOT NULL,
    state JSONB NOT NULL,
    status VARCHAR(50) DEFAULT 'pending',
    order_id VARCHAR(255),
    customer_id VARCHAR(255),
    amount DECIMAL(10, 2),
    source VARCHAR(50),
    error TEXT,
    retry_count INTEGER DEFAULT 0,
    last_retry_at TIMESTAMP,
    completed_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    metadata JSONB
    );

-- Indices for performance
CREATE INDEX idx_workflow_states_workflow_id ON workflow_states(workflow_id);
CREATE INDEX idx_workflow_states_status ON workflow_states(status);
CREATE INDEX idx_workflow_states_composite ON workflow_states(workflow_id, status);
CREATE INDEX idx_workflow_states_last_updated ON workflow_states(last_updated);
CREATE INDEX idx_workflow_states_created_at ON workflow_states(created_at);
CREATE INDEX idx_workflow_states_order_id ON workflow_states(order_id) WHERE order_id IS NOT NULL;
CREATE INDEX idx_workflow_states_customer_id ON workflow_states(customer_id) WHERE customer_id IS NOT NULL;

-- Trigger to auto-update last_updated
CREATE OR REPLACE FUNCTION update_workflow_states_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.last_updated = CURRENT_TIMESTAMP;
RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_workflow_states_updated_at
    BEFORE UPDATE ON workflow_states
    FOR EACH ROW
    EXECUTE FUNCTION update_workflow_states_updated_at();

-- Create table for workflow snapshots
CREATE TABLE IF NOT EXISTS workflow_snapshots (
                                                  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    workflow_id VARCHAR(255) NOT NULL,
    snapshot_data JSONB NOT NULL,
    checkpoint_data JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (workflow_id) REFERENCES workflow_states(workflow_id) ON DELETE CASCADE
    );

CREATE INDEX idx_workflow_snapshots_workflow_id ON workflow_snapshots(workflow_id);
CREATE INDEX idx_workflow_snapshots_created_at ON workflow_snapshots(created_at);

-- Create table for workflow events (audit trail)
CREATE TABLE IF NOT EXISTS workflow_events (
                                               id SERIAL PRIMARY KEY,
                                               workflow_id VARCHAR(255) NOT NULL,
    event_type VARCHAR(50) NOT NULL,
    event_data JSONB,
    source VARCHAR(50),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

CREATE INDEX idx_workflow_events_workflow_id ON workflow_events(workflow_id);
CREATE INDEX idx_workflow_events_event_type ON workflow_events(event_type);
CREATE INDEX idx_workflow_events_created_at ON workflow_events(created_at);

-- Create view for active workflows
CREATE OR REPLACE VIEW active_workflows AS
SELECT
    ws.workflow_id,
    ws.status,
    ws.order_id,
    ws.customer_id,
    ws.amount,
    ws.retry_count,
    ws.created_at,
    ws.last_updated,
    ws.source,
    EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - ws.created_at)) as duration_seconds
FROM workflow_states ws
WHERE ws.status IN ('pending', 'running', 'retrying')
ORDER BY ws.created_at DESC;

-- Create view for workflow statistics
CREATE OR REPLACE VIEW workflow_statistics AS
SELECT
    status,
    COUNT(*) as count,
    AVG(retry_count) as avg_retries,
    MAX(retry_count) as max_retries,
    AVG(CASE
        WHEN completed_at IS NOT NULL
        THEN EXTRACT(EPOCH FROM (completed_at - created_at))
        ELSE NULL
    END) as avg_completion_time_seconds
FROM workflow_states
GROUP BY status;

-- Function to clean old completed workflows
CREATE OR REPLACE FUNCTION cleanup_old_workflows(days_to_keep INTEGER DEFAULT 30)
RETURNS INTEGER AS $$
DECLARE
deleted_count INTEGER;
BEGIN
DELETE FROM workflow_states
WHERE status = 'completed'
  AND completed_at < CURRENT_TIMESTAMP - INTERVAL '1 day' * days_to_keep;

GET DIAGNOSTICS deleted_count = ROW_COUNT;
RETURN deleted_count;
END;
$$ LANGUAGE plpgsql;

-- Grant permissions (adjust based on your user setup)
GRANT ALL ON workflow_states TO temporal;
GRANT ALL ON workflow_snapshots TO temporal;
GRANT ALL ON workflow_events TO temporal;
GRANT SELECT ON active_workflows TO temporal;
GRANT SELECT ON workflow_statistics TO temporal;