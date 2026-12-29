CREATE TABLE IF NOT EXISTS brain_operation_registry (
    operation_id VARCHAR(255) PRIMARY KEY CHECK (length(operation_id) BETWEEN 1 AND 255),
    state VARCHAR(16) NOT NULL CHECK (state IN ('open', 'terminalized')),
    fence_id UUID UNIQUE,
    terminalized_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CHECK (
        (state = 'open' AND fence_id IS NULL AND terminalized_at IS NULL)
        OR (state = 'terminalized' AND fence_id IS NOT NULL AND terminalized_at IS NOT NULL)
    )
);
COMMENT ON TABLE brain_operation_registry IS
    'Serializes BrainEntry writes with terminalization fences for caller-supplied idempotency keys.';
