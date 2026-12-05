-- 001: initial schema for the inventory system.
-- Migrations are applied in filename order by src/db/migrate.ts and never edited after release:
-- to change the schema, add a new numbered file.

-- ---------------------------------------------------------------------------
-- Users and login sessions
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id            BIGSERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin', 'viewer')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- We store only a SHA-256 hash of each refresh token, never the token itself.
CREATE TABLE refresh_tokens (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Catalogue: products, warehouses, suppliers (soft-deleted via deleted_at)
-- ---------------------------------------------------------------------------
CREATE TABLE products (
  id            BIGSERIAL PRIMARY KEY,
  sku           TEXT NOT NULL,
  name          TEXT NOT NULL,
  description   TEXT,
  reorder_level INTEGER NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ
);
-- SKU must be unique among products that are not deleted.
CREATE UNIQUE INDEX products_sku_unique ON products (sku) WHERE deleted_at IS NULL;

CREATE TABLE warehouses (
  id          BIGSERIAL PRIMARY KEY,
  code        TEXT NOT NULL,
  name        TEXT NOT NULL,
  address     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ
);
CREATE UNIQUE INDEX warehouses_code_unique ON warehouses (code) WHERE deleted_at IS NULL;

CREATE TABLE suppliers (
  id          BIGSERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  email       TEXT,
  phone       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ
);

-- ---------------------------------------------------------------------------
-- Stock: current level per (product, warehouse) + an append-only ledger
-- ---------------------------------------------------------------------------
CREATE TABLE stock_levels (
  product_id    BIGINT NOT NULL REFERENCES products (id),
  warehouse_id  BIGINT NOT NULL REFERENCES warehouses (id),
  quantity      INTEGER NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, warehouse_id),
  -- Final backstop: even if application code has a bug, stock can never go negative.
  CONSTRAINT stock_never_negative CHECK (quantity >= 0)
);

CREATE TABLE transfers (
  id                 BIGSERIAL PRIMARY KEY,
  product_id         BIGINT NOT NULL REFERENCES products (id),
  from_warehouse_id  BIGINT NOT NULL REFERENCES warehouses (id),
  to_warehouse_id    BIGINT NOT NULL REFERENCES warehouses (id),
  quantity           INTEGER NOT NULL CHECK (quantity > 0),
  note               TEXT,
  created_by         BIGINT NOT NULL REFERENCES users (id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_warehouse_id <> to_warehouse_id)
);

CREATE TABLE purchase_orders (
  id            BIGSERIAL PRIMARY KEY,
  supplier_id   BIGINT NOT NULL REFERENCES suppliers (id),
  warehouse_id  BIGINT NOT NULL REFERENCES warehouses (id),
  status        TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'received', 'cancelled')),
  notes         TEXT,
  created_by    BIGINT NOT NULL REFERENCES users (id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_by   BIGINT REFERENCES users (id),
  received_at   TIMESTAMPTZ
);

CREATE TABLE purchase_order_items (
  id                 BIGSERIAL PRIMARY KEY,
  purchase_order_id  BIGINT NOT NULL REFERENCES purchase_orders (id) ON DELETE CASCADE,
  product_id         BIGINT NOT NULL REFERENCES products (id),
  quantity           INTEGER NOT NULL CHECK (quantity > 0),
  unit_cost          NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  UNIQUE (purchase_order_id, product_id)
);

-- The ledger: every change to stock_levels writes exactly one row here, in the same transaction.
CREATE TABLE stock_movements (
  id                 BIGSERIAL PRIMARY KEY,
  product_id         BIGINT NOT NULL REFERENCES products (id),
  warehouse_id       BIGINT NOT NULL REFERENCES warehouses (id),
  quantity_change    INTEGER NOT NULL CHECK (quantity_change <> 0),
  quantity_after     INTEGER NOT NULL CHECK (quantity_after >= 0),
  reason             TEXT NOT NULL CHECK (reason IN (
                       'restock', 'customer_return', 'sale', 'damaged', 'lost', 'count_correction',
                       'transfer_in', 'transfer_out', 'purchase_receipt')),
  note               TEXT,
  transfer_id        BIGINT REFERENCES transfers (id),
  purchase_order_id  BIGINT REFERENCES purchase_orders (id),
  created_by         BIGINT NOT NULL REFERENCES users (id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX stock_movements_product_idx ON stock_movements (product_id, created_at DESC);
CREATE INDEX stock_movements_warehouse_idx ON stock_movements (warehouse_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Idempotency: a retried request with the same key gets the saved response back
-- ---------------------------------------------------------------------------
CREATE TABLE idempotency_keys (
  user_id          BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  key              TEXT NOT NULL,
  endpoint         TEXT NOT NULL,
  request_hash     TEXT NOT NULL,
  response_status  INTEGER,
  response_body    JSONB,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

-- ---------------------------------------------------------------------------
-- Audit trail and reports
-- ---------------------------------------------------------------------------
CREATE TABLE audit_log (
  id           BIGSERIAL PRIMARY KEY,
  user_id      BIGINT REFERENCES users (id),
  action       TEXT NOT NULL,
  entity_type  TEXT NOT NULL,
  entity_id    TEXT,
  details      JSONB NOT NULL DEFAULT '{}',
  trace_id     TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_created_idx ON audit_log (created_at DESC);
CREATE INDEX audit_log_entity_idx ON audit_log (entity_type, entity_id);

CREATE TABLE reports (
  id          BIGSERIAL PRIMARY KEY,
  kind        TEXT NOT NULL,
  object_key  TEXT NOT NULL UNIQUE,
  row_count   INTEGER NOT NULL,
  size_bytes  INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
