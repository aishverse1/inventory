/**
 * POST /api/auth/login            { email, password } -> { accessToken, user } + refresh cookie
 * POST /api/auth/refresh          (uses the cookie)   -> new access token + new refresh cookie
 * POST /api/auth/logout           (uses the cookie)   -> 204, cookie cleared
 * POST /api/auth/change-password  { currentPassword, newPassword } (logged in)
 * GET  /api/auth/me
 *
 * The refresh token lives in an httpOnly cookie: page scripts can't read it, so an XSS bug
 * can't steal it. SameSite=Strict means other sites can't make the browser send it.
 */
import type { CookieOptions, Request, Response } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../../config';
import { unauthorized } from '../../lib/errors';
import { authenticate } from '../../middleware/auth';
import { loginRateLimit } from '../../middleware/rateLimit';
import * as authService from './auth.service';

export const REFRESH_COOKIE = 'refresh_token';
export const passwordSchema = z.string().min(12, 'Password must be at least 12 characters').max(200);

const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: config.COOKIE_SECURE,
  sameSite: 'strict',
  path: '/api/auth', // only sent to the auth endpoints, never with ordinary API calls
};

const loginBody = z.object({ email: z.email(), password: z.string().min(1).max(200) });
const changePasswordBody = z.object({ currentPassword: z.string().min(1).max(200), newPassword: passwordSchema });

/** Set the refresh cookie and return everything else as JSON. */
function sendSession(res: Response, session: authService.Session) {
  res.cookie(REFRESH_COOKIE, session.refreshToken, {
    ...cookieOptions,
    maxAge: config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
  res.json({ accessToken: session.accessToken, expiresIn: session.expiresIn, user: session.user });
}

const refreshCookie = (req: Request): string | undefined => req.cookies?.[REFRESH_COOKIE];

export const authRouter = Router();

authRouter.post('/login', loginRateLimit, async (req, res) => {
  const { email, password } = loginBody.parse(req.body);
  sendSession(res, await authService.login(email, password));
});

authRouter.post('/refresh', async (req, res) => {
  const token = refreshCookie(req);
  if (!token) throw unauthorized('Not logged in');
  try {
    sendSession(res, await authService.refresh(token));
  } catch (err) {
    res.clearCookie(REFRESH_COOKIE, cookieOptions);
    throw err;
  }
});

authRouter.post('/logout', async (req, res) => {
  const token = refreshCookie(req);
  if (token) await authService.logout(token);
  res.clearCookie(REFRESH_COOKIE, cookieOptions);
  res.status(204).end();
});

authRouter.post('/change-password', authenticate, async (req, res) => {
  const { currentPassword, newPassword } = changePasswordBody.parse(req.body);
  sendSession(res, await authService.changePassword(req.user!, currentPassword, newPassword));
});

authRouter.get('/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});
