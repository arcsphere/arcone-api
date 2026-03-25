import { Request, Response, NextFunction } from 'express';

const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim().toLowerCase());

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.userId || !req.userEmail) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } });
  }

  if (!ADMIN_EMAILS.includes(req.userEmail.toLowerCase())) {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Admin access required' } });
  }

  next();
}
