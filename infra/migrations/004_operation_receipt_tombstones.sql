ALTER TABLE brain_entry_idempotency
    ADD COLUMN IF NOT EXISTS tombstoned_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_brain_entry_idempotency_response_id
    ON brain_entry_idempotency ((response_body->>'id')) WHERE tombstoned_at IS NULL;

COMMENT ON COLUMN brain_entry_idempotency.tombstoned_at IS
    'Set atomically with BrainEntry deletion; response_body is redacted and the key remains reserved.';
