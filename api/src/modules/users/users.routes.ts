/**
 * Admin-only user management.
 * GET  /api/users
 * POST /api/users   { email, password, role }
 */
import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool';
import { writeAudit } from '../../lib/audit';
import { canWrite } from '../../middleware/auth';
import { createUser, listUsers } from '../auth/auth.service';

const createUserBody = z.object({
  email: z.email(),
  password: z.string().min(12, 'Password must be at least 12 characters').max(200),
  role: z.enum(['admin', 'viewer']),
});

export const usersRouter = Router();

usersRouter.get('/', canWrite, async (_req, res) => {
  res.json({ items: await listUsers(pool) });
});

usersRouter.post('/', canWrite, async (req, res) => {
  const input = createUserBody.parse(req.body);
  const user = await withTransaction(async (client) => {
    const created = await createUser(client, input.email, input.password, input.role);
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
