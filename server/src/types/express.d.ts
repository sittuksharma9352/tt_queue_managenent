import type { Role } from '../domain/types.js';

export interface AuthUser {
  id: string;
  role: Role;
  name: string;
}

declare global {
  namespace Express {
    interface Request {
      /** Set by the authenticate middleware. Always loaded from the DB, never from the client. */
      user?: AuthUser;
    }
  }
}
