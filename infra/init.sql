-- RETIRED: application schema is managed only by infra/src/migrate.js.
-- Do not mount or execute this file. For fresh installs and existing volumes,
-- run the one-shot brain-migrator service after PostgreSQL becomes healthy.
DO $$
BEGIN
    RAISE EXCEPTION
      'infra/init.sql is retired; use the versioned migration runner (docker compose up)';
END
$$;
