/**
 * Stock: the most important rules in the system live here.
 *
 *  1. `stock_levels` holds the live quantity per (product, warehouse).
 *  2. Every change also writes one row to `stock_movements` (the ledger), in the same transaction.
 *  3. Before changing a quantity we lock its row (SELECT ... FOR UPDATE). If two people remove
 *     the last item at the same moment, the second one waits, then sees 0 and gets a 409.
 *  4. The CHECK (quantity >= 0) constraint is the final backstop if the code above ever has a bug.
 *
 * All functions here expect to be called inside a transaction (see withTransaction).
 */
import type { PoolClient } from 'pg';
import type { Db } from '../../db/pool';
import { conflict, unprocessable } from '../../lib/errors';
import { stockLockWaitSeconds } from '../../lib/metrics';
import { assertActive, likePattern } from '../../lib/sql';

/** Reasons a person can pick when adding or removing stock by hand. */
export const MANUAL_REASONS = ['restock', 'customer_return', 'sale', 'damaged', 'lost', 'count_correction'] as const;
/** Reasons the system uses for transfers and purchase orders. */
export type SystemReason = 'transfer_in' | 'transfer_out' | 'purchase_receipt';
export type MovementReason = (typeof MANUAL_REASONS)[number] | SystemReason;

export interface MovementInput {
  productId: number;
  warehouseId: number;
  /** Positive to add stock, negative to remove it. */
  quantityChange: number;
  reason: MovementReason;
  note?: string | null;
  userId: number;
  transferId?: number;
  purchaseOrderId?: number;
}

const MOVEMENT_COLUMNS = `
  m.id, m.product_id AS "productId", m.warehouse_id AS "warehouseId",
  m.quantity_change AS "quantityChange", m.quantity_after AS "quantityAfter",
  m.reason, m.note, m.transfer_id AS "transferId", m.purchase_order_id AS "purchaseOrderId",
  m.created_by AS "createdBy", m.created_at AS "createdAt"`;

/**
 * Lock the stock rows for one product in the given warehouses, creating them (at 0) if needed.
 * Rows are always locked in warehouse-id order, so two transfers going in opposite
 * directions can't deadlock each other.
 */
async function lockStockRows(client: PoolClient, productId: number, warehouseIds: number[]) {
  const sortedIds = [...warehouseIds].sort((a, b) => a - b);
  for (const warehouseId of sortedIds) {
    await client.query(
      `INSERT INTO stock_levels (product_id, warehouse_id, quantity) VALUES ($1, $2, 0)
       ON CONFLICT (product_id, warehouse_id) DO NOTHING`,
      [productId, warehouseId],
    );
  }

  const stopTimer = stockLockWaitSeconds.startTimer();
  const { rows } = await client.query<{ warehouse_id: number; quantity: number }>(
    `SELECT warehouse_id, quantity FROM stock_levels
      WHERE product_id = $1 AND warehouse_id = ANY($2::bigint[])
      ORDER BY warehouse_id
      FOR UPDATE`,
    [productId, sortedIds],
  );
  stopTimer();

  // Map of warehouseId -> current quantity
  return new Map(rows.map((row) => [row.warehouse_id, row.quantity]));
}

/** Apply one change to one stock row and write it to the ledger. The row must already be locked. */
async function applyMovement(client: PoolClient, input: MovementInput, currentQuantity: number) {
  if (currentQuantity + input.quantityChange < 0) {
    throw conflict(
      'INSUFFICIENT_STOCK',
      `Only ${currentQuantity} in stock, cannot remove ${-input.quantityChange}`,
      { available: currentQuantity, requested: -input.quantityChange },
    );
  }

  const updated = await client.query<{ quantity: number }>(
    `UPDATE stock_levels SET quantity = quantity + $3, updated_at = now()
      WHERE product_id = $1 AND warehouse_id = $2
      RETURNING quantity`,
    [input.productId, input.warehouseId, input.quantityChange],
  );

  const { rows } = await client.query(
    `INSERT INTO stock_movements AS m
       (product_id, warehouse_id, quantity_change, quantity_after, reason, note,
        transfer_id, purchase_order_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING ${MOVEMENT_COLUMNS}`,
    [
      input.productId,
      input.warehouseId,
      input.quantityChange,
      updated.rows[0].quantity,
      input.reason,
      input.note ?? null,
      input.transferId ?? null,
      input.purchaseOrderId ?? null,
      input.userId,
    ],
  );
  return rows[0];
}

/** Add or remove stock in one warehouse. Returns the ledger row (with quantityAfter). */
export async function recordMovement(client: PoolClient, input: MovementInput) {
  if (input.quantityChange === 0) throw unprocessable('ZERO_QUANTITY', 'Quantity change cannot be zero');
  await assertActive(client, 'product', input.productId);
  await assertActive(client, 'warehouse', input.warehouseId);

  const quantities = await lockStockRows(client, input.productId, [input.warehouseId]);
  return applyMovement(client, input, quantities.get(input.warehouseId)!);
}

export interface TransferInput {
  productId: number;
  fromWarehouseId: number;
  toWarehouseId: number;
  quantity: number;
  note?: string | null;
  userId: number;
}

/**
 * Move stock between warehouses. Both sides change in one transaction, so stock is never
 * counted twice (or lost) even if the request fails halfway.
 */
export async function transferStock(client: PoolClient, input: TransferInput) {
  if (input.fromWarehouseId === input.toWarehouseId) {
    throw unprocessable('SAME_WAREHOUSE', 'Source and destination warehouse must be different');
  }
  await assertActive(client, 'product', input.productId);
  await assertActive(client, 'warehouse', input.fromWarehouseId);
  await assertActive(client, 'warehouse', input.toWarehouseId);

  const quantities = await lockStockRows(client, input.productId, [input.fromWarehouseId, input.toWarehouseId]);

  const { rows } = await client.query(
    `INSERT INTO transfers (product_id, from_warehouse_id, to_warehouse_id, quantity, note, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, product_id AS "productId", from_warehouse_id AS "fromWarehouseId",
               to_warehouse_id AS "toWarehouseId", quantity, note,
               created_by AS "createdBy", created_at AS "createdAt"`,
    [input.productId, input.fromWarehouseId, input.toWarehouseId, input.quantity, input.note ?? null, input.userId],
  );
  const transfer = rows[0];

  const shared = { productId: input.productId, note: input.note, userId: input.userId, transferId: transfer.id };
  const out = await applyMovement(
    client,
    { ...shared, warehouseId: input.fromWarehouseId, quantityChange: -input.quantity, reason: 'transfer_out' },
    quantities.get(input.fromWarehouseId)!,
  );
  const into = await applyMovement(
    client,
    { ...shared, warehouseId: input.toWarehouseId, quantityChange: input.quantity, reason: 'transfer_in' },
    quantities.get(input.toWarehouseId)!,
  );

  return { ...transfer, movements: [out, into] };
}

export async function listMovements(
  db: Db,
  filters: { productId?: number; warehouseId?: number; limit: number; offset: number },
) {
  const { rows } = await db.query(
    `SELECT ${MOVEMENT_COLUMNS}, p.sku, p.name AS "productName", w.code AS "warehouseCode", u.email AS "createdByEmail"
       FROM stock_movements m
       JOIN products p ON p.id = m.product_id
       JOIN warehouses w ON w.id = m.warehouse_id
       JOIN users u ON u.id = m.created_by
      WHERE ($1::bigint IS NULL OR m.product_id = $1)
        AND ($2::bigint IS NULL OR m.warehouse_id = $2)
      ORDER BY m.id DESC
      LIMIT $3 OFFSET $4`,
    [filters.productId ?? null, filters.warehouseId ?? null, filters.limit, filters.offset],
  );
  return rows;
}

export async function listTransfers(db: Db, filters: { productId?: number; limit: number; offset: number }) {
  const { rows } = await db.query(
    `SELECT t.id, t.product_id AS "productId", p.sku, p.name AS "productName",
            t.from_warehouse_id AS "fromWarehouseId", wf.code AS "fromWarehouseCode",
            t.to_warehouse_id AS "toWarehouseId", wt.code AS "toWarehouseCode",
            t.quantity, t.note, u.email AS "createdByEmail", t.created_at AS "createdAt"
       FROM transfers t
       JOIN products p ON p.id = t.product_id
       JOIN warehouses wf ON wf.id = t.from_warehouse_id
       JOIN warehouses wt ON wt.id = t.to_warehouse_id
       JOIN users u ON u.id = t.created_by
      WHERE ($1::bigint IS NULL OR t.product_id = $1)
      ORDER BY t.id DESC
      LIMIT $2 OFFSET $3`,
    [filters.productId ?? null, filters.limit, filters.offset],
  );
  return rows;
}

/**
 * Live stock per product, with a per-warehouse breakdown.
 * A product is "low stock" when its total is at or below its reorder level.
 */
export async function getStockLevels(
  db: Db,
  filters: { search?: string; warehouseId?: number; lowStockOnly: boolean; limit: number; offset: number },
) {
  const { rows } = await db.query(
    `SELECT p.id AS "productId", p.sku, p.name, p.reorder_level AS "reorderLevel",
            COALESCE(SUM(s.quantity), 0)::int AS "totalQuantity",
            COALESCE(SUM(s.quantity), 0) <= p.reorder_level AS "isLowStock",
            COALESCE(
              json_agg(json_build_object('warehouseId', w.id, 'warehouseCode', w.code, 'quantity', s.quantity)
                       ORDER BY w.code) FILTER (WHERE w.id IS NOT NULL),
              '[]'
            ) AS warehouses
       FROM products p
       LEFT JOIN stock_levels s ON s.product_id = p.id AND ($2::bigint IS NULL OR s.warehouse_id = $2)
       LEFT JOIN warehouses w ON w.id = s.warehouse_id AND w.deleted_at IS NULL
      WHERE p.deleted_at IS NULL
        AND ($1::text IS NULL OR p.sku ILIKE $1 OR p.name ILIKE $1)
      GROUP BY p.id
     HAVING NOT $3::boolean OR COALESCE(SUM(s.quantity), 0) <= p.reorder_level
      ORDER BY p.name
      LIMIT $4 OFFSET $5`,
    [
      filters.search ? likePattern(filters.search) : null,
      filters.warehouseId ?? null,
      filters.lowStockOnly,
      filters.limit,
      filters.offset,
    ],
  );
  return rows;
}
