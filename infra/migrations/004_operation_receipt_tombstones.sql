ALTER TABLE brain_entry_idempotency
    ADD COLUMN IF NOT EXISTS tombstoned_at TIMESTAMP WITH TIME ZONE;


COMMENT ON COLUMN brain_entry_idempotency.tombstoned_at IS
    'Set atomically with BrainEntry deletion; response_body is redacted and the key remains reserved.';
