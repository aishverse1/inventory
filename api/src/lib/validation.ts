/** Small Zod schemas shared by several routes. */
import { z } from 'zod';

export const idParams = z.object({ id: z.coerce.number().int().positive() });

export const pagination = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/** Query-string booleans arrive as text: "true" / "false". */
export const queryBoolean = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');

export const optionalText = (max: number) => z.string().trim().max(max).nullish();
