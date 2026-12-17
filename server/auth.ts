import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { AdminCountryScope, CountryCode, PublicUser, UserAccount, UserRole } from '../shared/types.ts';

// Ephemeral fallback signing key strictly for local development when SESSION_SECRET is unset
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function assertProductionSecurityConfig(): void {
  if (!isProductionRuntime()) return;
  const secret = process.env.SESSION_SECRET?.trim() ?? '';
  if (secret.length < 32 || secret === 'MY_SESSION_SECRET' || secret === 'changeme') {
    throw new Error(
      'SESSION_SECRET must be set to a cryptographically random string of at least 32 characters in production.',
    );
  }
}

export function areDemoAccountsEnabled(): boolean {
  if (isProductionRuntime()) return false;
  return process.env.ALLOW_DEMO_ACCOUNTS !== 'false';
}

function getSigningSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 32) {
    return configured;
  }
  if (isProductionRuntime()) {
    throw new Error('SESSION_SECRET is missing or shorter than 32 characters in production.');
  }
  if (configured && configured.length >= 16) {
    return configured;
  }
  return EPHEMERAL_DEV_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export interface SessionPayload {
  userId: string;
  email: string;
  role: UserRole;
  countryScopes?: AdminCountryScope[];
  exp: number;
}

export function signSessionToken(
  user: Pick<UserAccount, 'id' | 'email' | 'role' | 'countryScopes'>,
): string {
  const payload: SessionPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
    countryScopes: user.countryScopes,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  let expectedSig: string;
  try {
    expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(encoded)
      .digest('base64url');
  } catch {
    return null;
  }

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.userId || !payload.role || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function toPublicUser(user: UserAccount): PublicUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    countryCode: user.countryCode,
    preferredCurrency: user.preferredCurrency,
    countryScopes: user.countryScopes,
    isActive: user.isActive,
    createdAt: user.createdAt,
  };
}

export interface AuthedRequest extends Request {
  auth?: SessionPayload;
}

export type CountryPermissionKey =
  | 'canManageSettings'
  | 'canModerateListings'
  | 'canVerifyVendors'
  | 'canManageConnectors';

export function hasCountryPermission(
  auth: SessionPayload | undefined,
  countryCode: CountryCode | '*' | undefined,
  permissionKey?: CountryPermissionKey,
): boolean {
  if (!auth) return false;
  if (auth.role === 'super_admin') return true;
  if (auth.role !== 'admin') return false;

  const scopes = auth.countryScopes ?? [];
  if (scopes.length === 0) return false;

  const target = countryCode ? String(countryCode).toUpperCase() : '*';
  const match =
    scopes.find((s) => s.countryCode === '*') ??
    scopes.find((s) => String(s.countryCode).toUpperCase() === target);

  if (!match) return false;
  if (!permissionKey) return true;
  return Boolean(match[permissionKey]);
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.auth = payload;
  next();
}

export function requireRoles(roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.auth.role)) {
      res.status(403).json({ error: 'Insufficient role permissions for this action.' });
      return;
    }
    next();
  };
}

// Per-account + IP brute-force login limiter with exponential lockout
interface LockRecord {
  failures: number;
  lockedUntil: number;
  lastAttemptAt: number;
}

export class LoginBruteForceGuard {
  private readonly records = new Map<string, LockRecord>();
  private readonly maxFailuresBeforeLock: number;
  private readonly baseLockMs: number;

  constructor(maxFailuresBeforeLock = 5, baseLockMs = 60_000) {
    this.maxFailuresBeforeLock = maxFailuresBeforeLock;
    this.baseLockMs = baseLockMs;
  }

  checkAllowed(key: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    const rec = this.records.get(key);
    if (!rec) return { allowed: true, retryAfterSeconds: 0 };
    if (rec.lockedUntil > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000)),
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  recordFailure(key: string, now = Date.now()): void {
    const rec = this.records.get(key);
    if (!rec || now - rec.lastAttemptAt > 15 * 60_000) {
      this.records.set(key, { failures: 1, lockedUntil: 0, lastAttemptAt: now });
      return;
    }
    const failures = rec.failures + 1;
    let lockedUntil = 0;
    if (failures >= this.maxFailuresBeforeLock) {
      const exponent = Math.min(4, failures - this.maxFailuresBeforeLock);
      lockedUntil = now + this.baseLockMs * Math.pow(2, exponent);
    }
    this.records.set(key, { failures, lockedUntil, lastAttemptAt: now });
  }

  recordSuccess(key: string): void {
    this.records.delete(key);
  }
}

export const loginGuard = new LoginBruteForceGuard(5, 60_000);
