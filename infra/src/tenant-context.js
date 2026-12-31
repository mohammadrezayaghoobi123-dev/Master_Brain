'use strict';

async function withTenantTransaction(pool, tenantContext, operation) {
  if (!pool || typeof pool.connect !== 'function') {
    throw new TypeError('A PostgreSQL pool with connect() is required');
  }
  if (
    !tenantContext ||
    typeof tenantContext.orgId !== 'string' ||
    tenantContext.orgId.length === 0 ||
    typeof tenantContext.projectId !== 'string' ||
    tenantContext.projectId.length === 0
  ) {
    throw new TypeError('A validated organization/project tenant context is required');
  }
  if (typeof operation !== 'function') {
    throw new TypeError('A tenant transaction callback is required');
  }

  const client = await pool.connect();
  let transactionOpen = false;
  let releaseError;
  try {
    await client.query('BEGIN');
    transactionOpen = true;
    await client.query(
      "SELECT set_config('app.tenant_org_id', $1, true), set_config('app.tenant_project_id', $2, true)",
      [tenantContext.orgId, tenantContext.projectId]
    );

    const result = await operation(client);
    await client.query('COMMIT');
    transactionOpen = false;
    return result;
  } catch (error) {
    if (!transactionOpen) {
      // BEGIN failed, so the connection's transaction state is not trustworthy.
      releaseError = error || new Error('Discarding client after an unconfirmed BEGIN failure');
    } else {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        releaseError = rollbackError || new Error('Discarding client after an unconfirmed ROLLBACK failure');
        if (error && typeof error === 'object') {
          try {
            error.rollbackError = rollbackError;
          } catch {
            // Preserve the original operation error when it cannot be extended.
          }
        }
      }
    }
    throw error;
  } finally {
    client.release(releaseError);
  }
}

module.exports = { withTenantTransaction };
