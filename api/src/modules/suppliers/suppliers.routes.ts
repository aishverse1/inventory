/**
 * GET    /api/suppliers
 * GET    /api/suppliers/:id
 * POST   /api/suppliers        admin
 * PATCH  /api/suppliers/:id    admin
 * DELETE /api/suppliers/:id    admin
 */
import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool';
import { writeAudit } from '../../lib/audit';
import { idParams } from '../../lib/validation';
import { canRead, canWrite } from '../../middleware/auth';
import * as suppliers from './suppliers.service';

const supplierBody = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.email().nullish(),
  phone: z.string().trim().max(50).nullish(),
});
const supplierPatch = supplierBody.partial().refine((body) => Object.keys(body).length > 0, {
  message: 'Send at least one field to change',
});

export const suppliersRouter = Router();

suppliersRouter.get('/', canRead, async (_req, res) => {
  res.json({ items: await suppliers.listSuppliers(pool) });
});

suppliersRouter.get('/:id', canRead, async (req, res) => {
  const { id } = idParams.parse(req.params);
  res.json(await suppliers.getSupplier(pool, id));
});

suppliersRouter.post('/', canWrite, async (req, res) => {
  const input = supplierBody.parse(req.body);
  const supplier = await withTransaction(async (client) => {
    const created = await suppliers.createSupplier(client, input);
    await writeAudit(client, {
      userId: req.user!.id,
      action: 'supplier.create',
      entityType: 'supplier',
      entityId: created.id,
      details: input,
    });
    return created;
  });
  res.status(201).json(supplier);
});

suppliersRouter.patch('/:id', canWrite, async (req, res) => {
  const { id } = idParams.parse(req.params);
  const changes = supplierPatch.parse(req.body);
  const supplier = await withTransaction(async (client) => {
    const updated = await suppliers.updateSupplier(client, id, changes);
    await writeAudit(client, {
      userId: req.user!.id,
      action: 'supplier.update',
      entityType: 'supplier',
      entityId: id,
      details: changes,
    });
    return updated;
  });
  res.json(supplier);
});

suppliersRouter.delete('/:id', canWrite, async (req, res) => {
  const { id } = idParams.parse(req.params);
  await withTransaction(async (client) => {
    await suppliers.deleteSupplier(client, id);
    await writeAudit(client, { userId: req.user!.id, action: 'supplier.delete', entityType: 'supplier', entityId: id });
  });
  res.status(204).end();
});
