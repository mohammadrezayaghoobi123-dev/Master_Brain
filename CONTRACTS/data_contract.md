# Data Contract

> **REGEL:** DB Felder/Tabellen hier definieren. Keine stillen Änderungen.
> Änderungen nur mit expliziter Genehmigung: `ÄNDERUNG ERLAUBT: ...`

**Version:** 1.0.0
**Database:** PostgreSQL / SQLite / MongoDB
**Letzte Änderung:** YYYY-MM-DD

---

## Konventionen

### Naming
- Tabellen: `snake_case`, Plural (`users`, `audit_logs`)
- Felder: `snake_case`
- Primary Keys: `id`
- Foreign Keys: `{table}_id`
- Timestamps: `created_at`, `updated_at`

### Standard-Felder (empfohlen für jede Tabelle)
```sql
id            UUID/SERIAL PRIMARY KEY
created_at    TIMESTAMP WITH TIME ZONE DEFAULT NOW()
updated_at    TIMESTAMP WITH TIME ZONE DEFAULT NOW()
```

---

## Tabellen

### users (falls Auth benötigt)
```sql
CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255),           -- NULL für OAuth/MagicLink
  name          VARCHAR(255),
  role          VARCHAR(50) DEFAULT 'user',
  is_active     BOOLEAN DEFAULT true,
  created_at    TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at    TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_users_email ON users(email);
```

### audit_logs (empfohlen)
```sql
CREATE TABLE audit_logs (
  id          SERIAL PRIMARY KEY,
  user_id     UUID REFERENCES users(id),
  action      VARCHAR(100) NOT NULL,
  entity_type VARCHAR(100),
  entity_id   VARCHAR(255),
  payload     JSONB,
  ip_address  INET,
  created_at  TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_audit_user ON audit_logs(user_id);
CREATE INDEX idx_audit_created ON audit_logs(created_at DESC);
```

### [YOUR_TABLE]
```sql
CREATE TABLE your_table (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Felder hier
  created_at  TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at  TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indizes
CREATE INDEX idx_your_table_field ON your_table(field);
```

---

### tbfw_heads (TBFW test-adapter state)

```sql
CREATE TABLE tbfw_heads (
  partition_key TEXT PRIMARY KEY,
  head_json TEXT NOT NULL, -- exact partition identity + verified head tuple
  state TEXT NOT NULL CHECK (state IN ('WITNESSED', 'COMMITTED_UNWITNESSED')),
  checkpoint_proof_digest TEXT
);
```

- partition_key is the canonical exact five-field partition key:
  authorityId, protocol, registryId, trustDomain, policyId.
- head_json always stores the complete head tuple, including partition identity;
  genesis and every subsequent head have the same shape.
- COMMITTED_UNWITNESSED is non-authoritative and freezes writes until the exact
  event is independently witnessed. It is never returned as a verified head.
- checkpoint_proof_digest is NULL only while the row is unwitnessed.

### tbfw_requests (durable idempotency ledger)

```sql
CREATE TABLE tbfw_requests (
  partition_key TEXT NOT NULL,
  request_id TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  receipt_json TEXT NOT NULL,
  PRIMARY KEY (partition_key, request_id)
);
```

- The composite primary key prevents request-ID reuse within one exact partition.
- Same ID + same digest returns the immutable receipt; same ID + changed digest
  is rejected as REQUEST_ID_COLLISION.
- Request rows are local durability evidence only; they do not prove independent
  checkpoint freshness or restore resistance.

### TBFW indexes and constraints

| Table | Index / constraint | Fields | Rationale |
|---|---|---|---|
| tbfw_heads | PRIMARY KEY | partition_key | One current head per exact partition; indexed point lookup and CAS |
| tbfw_heads | CHECK state | state | Prevents unrecognized lifecycle states |
| tbfw_requests | PRIMARY KEY | partition_key, request_id | Durable idempotency uniqueness and partition-scoped lookup |

**Scope:** These tables are a local test-adapter persistence schema only. They are
not the production TBFW provider schema and do not establish monitor independence,
external checkpoint validity, anti-rollback, or provider restore resistance.

## Relationen

```
users 1──────< audit_logs
      └──────< [your_relations]
```

---

## Indizes (Pflicht)

Für jede Tabelle dokumentieren:

| Tabelle | Index | Felder | Grund |
|---------|-------|--------|-------|
| users | idx_users_email | email | Login-Lookup |
| audit_logs | idx_audit_user | user_id | User-History |
| audit_logs | idx_audit_created | created_at DESC | Recent Logs |

---

## Migrations

Migrations werden in `/migrations/` oder via ORM verwaltet.

```
migrations/
├── 001_initial_schema.sql
├── 002_add_users.sql
└── 003_add_audit_logs.sql
```

---

## Seed Data

Initiale Daten in `/seeds/` oder `init.sql`:

```sql
-- Beispiel: Admin User
INSERT INTO users (email, password_hash, role)
VALUES ('admin@example.com', '$2b$...', 'admin');
```

---

## Changelog

| Datum | Änderung | Genehmigt von |
|-------|----------|---------------|
| YYYY-MM-DD | Initial Schema | ... |
| 2026-12-17 | Document local TBFW SQLite test-adapter head and request-ledger tables | Draft PR #57 |
