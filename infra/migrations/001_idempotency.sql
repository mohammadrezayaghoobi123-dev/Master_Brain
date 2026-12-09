-- Durable receiver-side idempotency receipts.
-- Rows are intentionally retained indefinitely: deleting a receipt can make an old retry create a duplicate.
CREATE TABLE IF NOT EXISTS public.memory_idempotency (
    idempotency_key VARCHAR(255) PRIMARY KEY
        CHECK (length(idempotency_key) BETWEEN 1 AND 255),
    request_hash CHAR(64) NOT NULL
        CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    response_body JSONB NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.memory_idempotency IS
    'Durable append idempotency receipts; retention is indefinite to prevent an old retry from duplicating a write.';

REVOKE ALL PRIVILEGES ON TABLE public.memory_idempotency FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON TABLE public.memory_idempotency TO brain_runtime;
