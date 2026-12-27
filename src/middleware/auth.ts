import type { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/auth-tokens.ts';

export interface VerifiedAuthUser {
  uid: string;
  email: string;
  name: string;
  phone?: string;
  authType: 'firebase' | 'phone';
  dbUserId?: number;
}

export interface AuthRequest extends Request {
  user?: VerifiedAuthUser;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  // First check our HMAC-signed Phone+Password session token
  if (token.startsWith('nfd.')) {
    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Unauthorized: Session expired or invalid' });
      return;
    }
    req.user = {
      uid: payload.uid,
      email: payload.email,
      name: payload.name,
      phone: payload.phone,
      authType: 'phone',
      dbUserId: payload.userId,
    };
    next();
    return;
  }

  // Otherwise verify Firebase ID token (Google Sign-In)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = {
      uid: decoded.uid,
      email: decoded.email ?? '',
      name: decoded.name ?? '',
      phone: decoded.phone_number,
      authType: 'firebase',
    };
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};
