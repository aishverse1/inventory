/**
 * GET    /api/products?search=&limit=&offset=
 * GET    /api/products/:id          (includes stock per warehouse)
 * POST   /api/products              admin
 * PATCH  /api/products/:id          admin
 * DELETE /api/products/:id          admin (only when stock is 0)
 */
import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool';
import { writeAudit } from '../../lib/audit';
import { idParams, optionalText, pagination } from '../../lib/validation';
import { canRead, canWrite } from '../../middleware/auth';
import * as products from './products.service';

const productBody = z.object({
  sku: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9._-]+$/, 'SKU may only contain letters, digits, dot, dash and underscore'),
  name: z.string().trim().min(1).max(200),
  description: optionalText(2000),
  reorderLevel: z.number().int().min(0).max(1_000_000).optional(),
});
const productPatch = productBody.partial().refine((body) => Object.keys(body).length > 0, {
  message: 'Send at least one field to change',
});
const listQuery = pagination.extend({ search: z.string().trim().max(100).optional() });

export const productsRouter = Router();

productsRouter.get('/', canRead, async (req, res) => {
  const query = listQuery.parse(req.query);
  res.json({ items: await products.listProducts(pool, query) });
});

productsRouter.get('/:id', canRead, async (req, res) => {
  const { id } = idParams.parse(req.params);
  res.json(await products.getProduct(pool, id));
});

productsRouter.post('/', canWrite, async (req, res) => {
  const input = productBody.parse(req.body);
  const product = await withTransaction(async (client) => {
    const created = await products.createProduct(client, input);
    await writeAudit(client, {
      userId: req.user!.id,
      action: 'product.create',
      entityType: 'product',
      entityId: created.id,
      details: input,
    });
    return created;
  });
  res.status(201).json(product);
});

productsRouter.patch('/:id', canWrite, async (req, res) => {
  const { id } = idParams.parse(req.params);
  const changes = productPatch.parse(req.body);
  const product = await withTransaction(async (client) => {
    const updated = await products.updateProduct(client, id, changes);
    await writeAudit(client, {
      userId: req.user!.id,
      action: 'product.update',
      entityType: 'product',
      entityId: id,
      details: changes,
    });
    return updated;
  });
  res.json(product);
});

productsRouter.delete('/:id', canWrite, async (req, res) => {
  const { id } = idParams.parse(req.params);
  await withTransaction(async (client) => {
    await products.deleteProduct(client, id);
    await writeAudit(client, { userId: req.user!.id, action: 'product.delete', entityType: 'product', entityId: id });
  });
  res.status(204).end();
});
