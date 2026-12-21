import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export interface AuthUser {
  id: string;
  email: string;
  rol: 'asesor' | 'gerencia' | 'admin';
  asesor_id: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign(user, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN } as jwt.SignOptions);
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'token_ausente' });
  try {
    req.user = jwt.verify(token, env.JWT_SECRET) as AuthUser;
    next();
  } catch {
    return res.status(401).json({ error: 'token_invalido' });
  }
}

export function requireRole(...roles: AuthUser['rol'][]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: 'no_autenticado' });
    if (!roles.includes(req.user.rol)) {
      return res.status(403).json({ error: 'sin_permiso' });
    }
    next();
  };
}

// Rate limit simple en memoria para endpoints sensibles (login, webhooks)
const hits = new Map<string, { count: number; resetAt: number }>();
export function rateLimit({ windowMs, max, key }: { windowMs: number; max: number; key?: (req: Request) => string }) {
  return (req: Request, res: Response, next: NextFunction) => {
    const k = key ? key(req) : req.ip ?? 'unknown';
    const now = Date.now();
    const entry = hits.get(k);
    if (!entry || entry.resetAt < now) {
      hits.set(k, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (entry.count >= max) return res.status(429).json({ error: 'demasiadas_solicitudes' });
    entry.count += 1;
    next();
  };
}
