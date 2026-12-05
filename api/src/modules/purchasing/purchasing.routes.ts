/**
 * GET  /api/purchase-orders?status=
 * GET  /api/purchase-orders/:id
 * POST /api/purchase-orders               admin
 * POST /api/purchase-orders/:id/receive   admin, needs Idempotency-Key (adds stock)
 * POST /api/purchase-orders/:id/cancel    admin
 */
import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool';
import { writeAudit } from '../../lib/audit';
import { runIdempotent } from '../../lib/idempotency';
import { stockMovementsTotal } from '../../lib/metrics';
import { idParams, optionalText, pagination } from '../../lib/validation';
import { canRead, canWrite } from '../../middleware/auth';
import * as purchasing from './purchasing.service';

const id = z.coerce.number().int().positive();

const orderBody = z.object({
  supplierId: id,
  warehouseId: id,
  notes: optionalText(1000),
  items: z
    .array(
      z.object({
        productId: id,
        quantity: z.number().int().positive().max(1_000_000),
        unitCost: z.number().min(0).max(1_000_000).default(0),
      }),
    )
    .min(1, 'Add at least one item')
    .max(200)
    .refine((items) => new Set(items.map((item) => item.productId)).size === items.length, {
      message: 'Each product may appear only once per order',
    }),
});
const listQuery = pagination.extend({ status: z.enum(['ordered', 'received', 'cancelled']).optional() });

export const purchasingRouter = Router();

purchasingRouter.get('/', canRead, async (req, res) => {
  const query = listQuery.parse(req.query);
  res.json({ items: await purchasing.listPurchaseOrders(pool, query) });
});

purchasingRouter.get('/:id', canRead, async (req, res) => {
  const { id } = idParams.parse(req.params);
  res.json(await purchasing.getPurchaseOrder(pool, id));
});

purchasingRouter.post('/', canWrite, async (req, res) => {
  const input = orderBody.parse(req.body);
  const order = await withTransaction(async (client) => {
    const created = await purchasing.createPurchaseOrder(client, input, req.user!.id);
    await writeAudit(client, {
      userId: req.user!.id,
      action: 'purchase_order.create',
      entityType: 'purchase_order',
      entityId: created.id,
      details: input,
    });
    return created;
  });
  res.status(201).json(order);
});

purchasingRouter.post('/:id/receive', canWrite, async (req, res) => {
  const { id } = idParams.parse(req.params);
  const userId = req.user!.id;

  const result = await runIdempotent(req, 'purchase_order.receive', { id }, async (client) => {
    const order = await purchasing.receivePurchaseOrder(client, id, userId);
    await writeAudit(client, { userId, action: 'purchase_order.receive', entityType: 'purchase_order', entityId: id });
    return { status: 200, body: order };
  });

  if (!result.replayed) {
    const order = result.body as { items: unknown[] };
    stockMovementsTotal.inc({ reason: 'purchase_receipt', direction: 'add' }, order.items.length);
  }
  res.status(result.status).set('Idempotent-Replayed', String(result.replayed)).json(result.body);
});

purchasingRouter.post('/:id/cancel', canWrite, async (req, res) => {
  const { id } = idParams.parse(req.params);
  const order = await withTransaction(async (client) => {
    const cancelled = await purchasing.cancelPurchaseOrder(client, id);
    await writeAudit(client, {
      userId: req.user!.id,
      action: 'purchase_order.cancel',
      entityType: 'purchase_order',
      entityId: id,
    });
    return cancelled;
  });
  res.json(order);
});
