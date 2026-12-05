/**
 * GET /api/audit?entityType=&entityId=&userId=   admin only: who did what, when
 */
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool';
import { pagination } from '../../lib/validation';
import { canWrite } from '../../middleware/auth';

const auditQuery = pagination.extend({
  entityType: z.string().max(50).optional(),
  entityId: z.string().max(50).optional(),
  userId: z.coerce.number().int().positive().optional(),
});

export const auditRouter = Router();

auditRouter.get('/', canWrite, async (req, res) => {
  const query = auditQuery.parse(req.query);
  const { rows } = await pool.query(
    `SELECT a.id, a.action, a.entity_type AS "entityType", a.entity_id AS "entityId", a.details,
            a.trace_id AS "traceId", a.user_id AS "userId", u.email AS "userEmail", a.created_at AS "createdAt"
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
      WHERE ($1::text IS NULL OR a.entity_type = $1)
        AND ($2::text IS NULL OR a.entity_id = $2)
        AND ($3::bigint IS NULL OR a.user_id = $3)
      ORDER BY a.id DESC
      LIMIT $4 OFFSET $5`,
    [query.entityType ?? null, query.entityId ?? null, query.userId ?? null, query.limit, query.offset],
  );
  res.json({ items: rows });
});
