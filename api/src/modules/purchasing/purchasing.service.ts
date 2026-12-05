/**
 * Purchase orders: order stock from a supplier into one warehouse.
 * Lifecycle: ordered -> received (adds the stock) or ordered -> cancelled.
 */
import type { PoolClient } from 'pg';
import type { Db } from '../../db/pool';
import { conflict, notFound } from '../../lib/errors';
import { assertActive } from '../../lib/sql';
import { recordMovement } from '../stock/stock.service';

export interface PurchaseOrderInput {
  supplierId: number;
  warehouseId: number;
  notes?: string | null;
  items: { productId: number; quantity: number; unitCost: number }[];
}

const ORDER_COLUMNS = `
  po.id, po.status, po.notes,
  po.supplier_id AS "supplierId", s.name AS "supplierName",
  po.warehouse_id AS "warehouseId", w.code AS "warehouseCode",
  po.created_by AS "createdBy", po.created_at AS "createdAt",
  po.received_by AS "receivedBy", po.received_at AS "receivedAt"`;

const ORDER_JOINS = `
  JOIN suppliers s ON s.id = po.supplier_id
  JOIN warehouses w ON w.id = po.warehouse_id`;

export async function listPurchaseOrders(db: Db, filters: { status?: string; limit: number; offset: number }) {
  const { rows } = await db.query(
    `SELECT ${ORDER_COLUMNS},
            (SELECT COALESCE(SUM(i.quantity * i.unit_cost), 0) FROM purchase_order_items i
              WHERE i.purchase_order_id = po.id) AS "totalCost"
       FROM purchase_orders po ${ORDER_JOINS}
      WHERE ($1::text IS NULL OR po.status = $1)
      ORDER BY po.id DESC
      LIMIT $2 OFFSET $3`,
    [filters.status ?? null, filters.limit, filters.offset],
  );
  return rows;
}

export async function getPurchaseOrder(db: Db, id: number) {
  const order = await db.query(`SELECT ${ORDER_COLUMNS} FROM purchase_orders po ${ORDER_JOINS} WHERE po.id = $1`, [id]);
  if (order.rows.length === 0) throw notFound(`Purchase order ${id}`);

  const items = await db.query(
    `SELECT i.id, i.product_id AS "productId", p.sku, p.name AS "productName",
            i.quantity, i.unit_cost AS "unitCost"
       FROM purchase_order_items i JOIN products p ON p.id = i.product_id
      WHERE i.purchase_order_id = $1
      ORDER BY i.id`,
    [id],
  );
  return { ...order.rows[0], items: items.rows };
}

export async function createPurchaseOrder(client: PoolClient, input: PurchaseOrderInput, userId: number) {
  await assertActive(client, 'supplier', input.supplierId);
  await assertActive(client, 'warehouse', input.warehouseId);
  for (const item of input.items) await assertActive(client, 'product', item.productId);

  const { rows } = await client.query(
    `INSERT INTO purchase_orders (supplier_id, warehouse_id, notes, created_by)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [input.supplierId, input.warehouseId, input.notes ?? null, userId],
  );
  const orderId: number = rows[0].id;

  for (const item of input.items) {
    await client.query(
      `INSERT INTO purchase_order_items (purchase_order_id, product_id, quantity, unit_cost)
       VALUES ($1, $2, $3, $4)`,
      [orderId, item.productId, item.quantity, item.unitCost],
    );
  }
  return getPurchaseOrder(client, orderId);
}

/** Lock the order row so two people can't receive (or cancel) the same order at once. */
async function lockOpenOrder(client: PoolClient, id: number) {
  const { rows } = await client.query('SELECT status FROM purchase_orders WHERE id = $1 FOR UPDATE', [id]);
  if (rows.length === 0) throw notFound(`Purchase order ${id}`);
  if (rows[0].status !== 'ordered') {
    throw conflict('ORDER_NOT_OPEN', `Purchase order ${id} is already ${rows[0].status}`);
  }
}

/** Receiving an order adds every line's quantity to the order's warehouse. */
export async function receivePurchaseOrder(client: PoolClient, id: number, userId: number) {
  await lockOpenOrder(client, id);
  const order = await getPurchaseOrder(client, id);

  for (const item of order.items) {
    await recordMovement(client, {
      productId: item.productId,
      warehouseId: order.warehouseId,
      quantityChange: item.quantity,
      reason: 'purchase_receipt',
      note: `Purchase order #${id}`,
      purchaseOrderId: id,
      userId,
    });
  }

  await client.query(
    `UPDATE purchase_orders SET status = 'received', received_by = $2, received_at = now() WHERE id = $1`,
    [id, userId],
  );
  return getPurchaseOrder(client, id);
}

export async function cancelPurchaseOrder(client: PoolClient, id: number) {
  await lockOpenOrder(client, id);
  await client.query(`UPDATE purchase_orders SET status = 'cancelled' WHERE id = $1`, [id]);
  return getPurchaseOrder(client, id);
}
