// Adds `req.user` (set by the authenticate middleware) to Express's Request type.
import type { AuthUser } from '../modules/auth/tokens';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export {};
