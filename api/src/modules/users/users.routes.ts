/**
 * Admin-only user management.
 * GET   /api/users
 * POST  /api/users                        { email, password, role }
 * PATCH /api/users/:id                    { role?, active? }   (not yourself; keeps one admin)
 * POST  /api/users/:id/reset-password     { password }         (ends that user's sessions)
 */
import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool';
import { writeAudit } from '../../lib/audit';
import { idParams } from '../../lib/validation';
import { canWrite } from '../../middleware/auth';
import { passwordSchema } from '../auth/auth.routes';
import * as users from './users.service';

const role = z.enum(['admin', 'viewer']);
const createUserBody = z.object({ email: z.email(), password: passwordSchema, role });
const updateUserBody = z
  .object({ role: role.optional(), active: z.boolean().optional() })
  .refine((body) => body.role !== undefined || body.active !== undefined, { message: 'Send role and/or active' });
const resetPasswordBody = z.object({ password: passwordSchema });

export const usersRouter = Router();

usersRouter.get('/', canWrite, async (_req, res) => {
  res.json({ items: await users.listUsers(pool) });
});

usersRouter.post('/', canWrite, async (req, res) => {
  const input = createUserBody.parse(req.body);
  const user = await withTransaction(async (client) => {
    const created = await users.createUser(client, input.email, input.password, input.role);
    await writeAudit(client, {
      userId: req.user!.id,
      action: 'user.create',
      entityType: 'user',
      entityId: created.id,
      details: { email: created.email, role: created.role },
    });
    return created;
  });
  res.status(201).json(user);
});

usersRouter.patch('/:id', canWrite, async (req, res) => {
  const { id } = idParams.parse(req.params);
  const changes = updateUserBody.parse(req.body);
  const user = await withTransaction(async (client) => {
    const updated = await users.updateUser(client, req.user!.id, id, changes);
    await writeAudit(client, { userId: req.user!.id, action: 'user.update', entityType: 'user', entityId: id, details: changes });
    return updated;
  });
  res.json(user);
});

usersRouter.post('/:id/reset-password', canWrite, async (req, res) => {
  const { id } = idParams.parse(req.params);
  const { password } = resetPasswordBody.parse(req.body);
  await withTransaction(async (client) => {
    await users.resetPassword(client, id, password);
    await writeAudit(client, { userId: req.user!.id, action: 'user.reset_password', entityType: 'user', entityId: id });
  });
  res.status(204).end();
});
