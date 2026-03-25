import { Request, Response, NextFunction } from 'express';
import { supabaseAdmin } from '../config/supabase';

// Extend Express Request to carry user info
declare global {
  namespace Express {
    interface Request {
      userId?: string;
      userEmail?: string;
      userJwt?: string;
      isGuest?: boolean;
    }
  }
}

// Validates the Supabase JWT from Authorization header
// Attaches userId, userEmail, userJwt to the request
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Missing or invalid token' } });
  }

  const token = authHeader.split(' ')[1];

  try {
    const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);

    if (error || !user) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid token' } });
    }

    req.userId = user.id;
    req.userEmail = user.email;
    req.userJwt = token;
    req.isGuest = user.is_anonymous || false;

    next();
  } catch (err) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Token validation failed' } });
  }
}

// Optional auth — sets user if token present, continues if not
// Used for guest-accessible endpoints (e.g., Lite NOW Window)
export async function optionalAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith('Bearer ')) {
    return next(); // No token — proceed as anonymous
  }

  const token = authHeader.split(' ')[1];

  try {
    const { data: { user } } = await supabaseAdmin.auth.getUser(token);
    if (user) {
      req.userId = user.id;
      req.userEmail = user.email;
      req.userJwt = token;
      req.isGuest = user.is_anonymous || false;
    }
  } catch {
    // Token invalid — proceed as anonymous, don't block
  }

  next();
}
