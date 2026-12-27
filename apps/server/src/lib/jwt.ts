import jwt from 'jsonwebtoken';
import { config } from '../config.js';

export interface AccessPayload {
  sub: string;
  email: string;
  name: string;
  isPlatformAdmin: boolean;
  language: string;
}

export function signAccessToken(user: {
  id: string;
  email: string;
  name: string;
  isPlatformAdmin: boolean;
  language: string;
}): string {
  const payload: AccessPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    isPlatformAdmin: user.isPlatformAdmin,
    language: user.language,
  };
  return jwt.sign(payload, config.jwt.accessSecret, {
    expiresIn: config.jwt.accessTtl as jwt.SignOptions['expiresIn'],
  });
}

export function verifyAccessToken(token: string): AccessPayload {
  return jwt.verify(token, config.jwt.accessSecret) as unknown as AccessPayload;
}
