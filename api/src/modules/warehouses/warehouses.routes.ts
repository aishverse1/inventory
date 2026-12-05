/**
 * GET    /api/warehouses
 * GET    /api/warehouses/:id        (includes quantity per product)
 * POST   /api/warehouses            admin
 * PATCH  /api/warehouses/:id        admin
 * DELETE /api/warehouses/:id        admin (only when empty)
 */
import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool';
import { writeAudit } from '../../lib/audit';
import { idParams, optionalText } from '../../lib/validation';
import { canRead, canWrite } from '../../middleware/auth';
import * as warehouses from './warehouses.service';

const warehouseBody = z.object({
  code: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/, 'Code may only contain letters, digits, dash and underscore'),
  name: z.string().trim().min(1).max(200),
  address: optionalText(500),
});
const warehousePatch = warehouseBody.partial().refine((body) => Object.keys(body).length > 0, {
  message: 'Send at least one field to change',
});

export const warehousesRouter = Router();

warehousesRouter.get('/', canRead, async (_req, res) => {
  res.json({ items: await warehouses.listWarehouses(pool) });
});

warehousesRouter.get('/:id', canRead, async (req, res) => {
  const { id } = idParams.parse(req.params);
  res.json(await warehouses.getWarehouse(pool, id));
});

warehousesRouter.post('/', canWrite, async (req, res) => {
  const input = warehouseBody.parse(req.body);
  const warehouse = await withTransaction(async (client) => {
    const created = await warehouses.createWarehouse(client, input);
    await writeAudit(client, {
      userId: req.user!.id,
      action: 'warehouse.create',
      entityType: 'warehouse',
      entityId: created.id,
      details: input,
    });
    return created;
  });
  res.status(201).json(warehouse);
});

warehousesRouter.patch('/:id', canWrite, async (req, res) => {
  const { id } = idParams.parse(req.params);
  const changes = warehousePatch.parse(req.body);
  const warehouse = await withTransaction(async (client) => {
    const updated = await warehouses.updateWarehouse(client, id, changes);
    await writeAudit(client, {
      userId: req.user!.id,
      action: 'warehouse.update',
      entityType: 'warehouse',
      entityId: id,
      details: changes,
    });
    return updated;
  });
  res.json(warehouse);
});

warehousesRouter.delete('/:id', canWrite, async (req, res) => {
  const { id } = idParams.parse(req.params);
  await withTransaction(async (client) => {
    await warehouses.deleteWarehouse(client, id);
    await writeAudit(client, { userId: req.user!.id, action: 'warehouse.delete', entityType: 'warehouse', entityId: id });
  });
  res.status(204).end();
});
