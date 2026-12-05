/**
 * POST /api/auth/login     { email, password }  -> tokens
 * POST /api/auth/refresh   { refreshToken }     -> new tokens (old refresh token revoked)
 * POST /api/auth/logout    { refreshToken }     -> 204
 * GET  /api/auth/me                             -> the logged-in user
 */
import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { loginRateLimit } from '../../middleware/rateLimit';
import * as authService from './auth.service';

const loginBody = z.object({
  email: z.email(),
  password: z.string().min(1).max(200),
});
const refreshBody = z.object({ refreshToken: z.string().min(1).max(500) });

export const authRouter = Router();

authRouter.post('/login', loginRateLimit, async (req, res) => {
  const { email, password } = loginBody.parse(req.body);
  res.json(await authService.login(email, password));
});

authRouter.post('/refresh', async (req, res) => {
  const { refreshToken } = refreshBody.parse(req.body);
  res.json(await authService.refresh(refreshToken));
});

authRouter.post('/logout', async (req, res) => {
  const { refreshToken } = refreshBody.parse(req.body);
  await authService.logout(refreshToken);
  res.status(204).end();
});

authRouter.get('/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});
