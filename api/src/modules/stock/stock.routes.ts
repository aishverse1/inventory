/**
 * GET  /api/stock/levels?search=&warehouseId=&lowStock=true   live quantities
 * GET  /api/stock/movements?productId=&warehouseId=          the ledger
 * POST /api/stock/movements    admin, needs Idempotency-Key  add or remove stock
 * GET  /api/stock/transfers?productId=
 * POST /api/stock/transfers    admin, needs Idempotency-Key  move between warehouses
 */
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool';
import { writeAudit } from '../../lib/audit';
import { runIdempotent } from '../../lib/idempotency';
import { stockMovementsTotal } from '../../lib/metrics';
import { optionalText, pagination, queryBoolean } from '../../lib/validation';
import { canRead, canWrite } from '../../middleware/auth';
import * as stock from './stock.service';

const id = z.coerce.number().int().positive();
const quantity = z.number().int().positive().max(1_000_000);

const movementBody = z.object({
  productId: id,
  warehouseId: id,
  type: z.enum(['add', 'remove']),
  quantity,
  reason: z.enum(stock.MANUAL_REASONS),
  note: optionalText(500),
});

const transferBody = z.object({
  productId: id,
  fromWarehouseId: id,
  toWarehouseId: id,
  quantity,
  note: optionalText(500),
});

const levelsQuery = pagination.extend({
  search: z.string().trim().max(100).optional(),
  warehouseId: id.optional(),
  lowStock: queryBoolean,
});
const movementsQuery = pagination.extend({ productId: id.optional(), warehouseId: id.optional() });
const transfersQuery = pagination.extend({ productId: id.optional() });

export const stockRouter = Router();

stockRouter.get('/levels', canRead, async (req, res) => {
  const { lowStock, ...query } = levelsQuery.parse(req.query);
  res.json({ items: await stock.getStockLevels(pool, { ...query, lowStockOnly: lowStock }) });
});

stockRouter.get('/movements', canRead, async (req, res) => {
  const query = movementsQuery.parse(req.query);
  res.json({ items: await stock.listMovements(pool, query) });
});

stockRouter.post('/movements', canWrite, async (req, res) => {
  const input = movementBody.parse(req.body);
  const userId = req.user!.id;
  const quantityChange = input.type === 'add' ? input.quantity : -input.quantity;

  const result = await runIdempotent(req, 'stock.movement', input, async (client) => {
    const movement = await stock.recordMovement(client, { ...input, quantityChange, userId });
    await writeAudit(client, {
      userId,
      action: `stock.${input.type}`,
      entityType: 'stock_movement',
      entityId: movement.id,
      details: input,
    });
    return { status: 201, body: movement };
  });

  // Count only real writes, not replays of an earlier request.
  if (!result.replayed) stockMovementsTotal.inc({ reason: input.reason, direction: input.type });
  res.status(result.status).set('Idempotent-Replayed', String(result.replayed)).json(result.body);
});

stockRouter.get('/transfers', canRead, async (req, res) => {
  const query = transfersQuery.parse(req.query);
  res.json({ items: await stock.listTransfers(pool, query) });
});

stockRouter.post('/transfers', canWrite, async (req, res) => {
  const input = transferBody.parse(req.body);
  const userId = req.user!.id;

  const result = await runIdempotent(req, 'stock.transfer', input, async (client) => {
    const transfer = await stock.transferStock(client, { ...input, userId });
    await writeAudit(client, {
      userId,
      action: 'stock.transfer',
      entityType: 'transfer',
      entityId: transfer.id,
      details: input,
    });
    return { status: 201, body: transfer };
  });

  if (!result.replayed) {
    stockMovementsTotal.inc({ reason: 'transfer_out', direction: 'remove' });
    stockMovementsTotal.inc({ reason: 'transfer_in', direction: 'add' });
  }
  res.status(result.status).set('Idempotent-Replayed', String(result.replayed)).json(result.body);
});
