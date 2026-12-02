import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';
import { SUBJECT_NAMES, normalizeSubjectName } from '../constants/subjects.ts';
import type { AuthUser } from '../types.ts';

let cachedPersistentSecret: string | null = null;

function loadOrCreatePersistentSecret(): string {
  if (cachedPersistentSecret) return cachedPersistentSecret;
  try {
    const dataDir = path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const secretFile = path.join(dataDir, '.session-secret');
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) {
        cachedPersistentSecret = existing;
        return existing;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    cachedPersistentSecret = generated;
    return generated;
  } catch {
    if (!cachedPersistentSecret) {
      cachedPersistentSecret = crypto.randomBytes(32).toString('hex');
    }
    return cachedPersistentSecret;
  }
}

export function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : loadOrCreatePersistentSecret();
}

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(secret: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(secret, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

export function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface TokenPayload extends AuthUser {
  iat: number;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

export function signAuthToken(
  user: AuthUser,
  ttlMs = 72 * 60 * 60 * 1000
): string {
  const now = Date.now();
  const payload: TokenPayload = {
    role: user.role,
    userId: user.userId,
    displayName: user.displayName,
    username: user.username,
    allowedSubjects: user.allowedSubjects,
    iat: now,
    exp: now + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function signAdminToken(ttlMs = 72 * 60 * 60 * 1000): string {
  return signAuthToken(
    {
      role: 'admin',
      userId: 'admin',
      displayName: 'Administrator',
      allowedSubjects: [...SUBJECT_NAMES],
    },
    ttlMs
  );
}

export function verifyAuthToken(token: string): AuthUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  if (!safeEqualString(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as Partial<TokenPayload>;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    if (parsed.role !== 'admin' && parsed.role !== 'teacher') return null;

    return {
      role: parsed.role,
      userId: parsed.userId || (parsed.role === 'admin' ? 'admin' : ''),
      displayName: parsed.displayName || (parsed.role === 'admin' ? 'Administrator' : 'Guru'),
      username: parsed.username,
      allowedSubjects:
        parsed.role === 'admin'
          ? [...SUBJECT_NAMES]
          : Array.isArray(parsed.allowedSubjects)
            ? parsed.allowedSubjects.map((s) => normalizeSubjectName(String(s)))
            : [],
    };
  } catch {
    return null;
  }
}

export function verifyAdminToken(token: string): boolean {
  return verifyAuthToken(token) !== null;
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi guru/administrator tidak valid atau telah berakhir.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const user = verifyAuthToken(token);
  if (!user) {
    res.status(401).json({ error: 'Token sesi tidak valid atau kedaluwarsa. Silakan login ulang.' });
    return;
  }
  (req as AuthenticatedRequest).authUser = user;
  next();
}

export function requireAdminOnly(req: Request, res: Response, next: NextFunction): void {
  const user = (req as AuthenticatedRequest).authUser;
  if (!user || user.role !== 'admin') {
    res.status(403).json({ error: 'Akses ditolak. Fitur ini hanya tersedia untuk Administrator.' });
    return;
  }
  next();
}

export function canAccessSubject(user: AuthUser | undefined, subject: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const normalized = normalizeSubjectName(subject);
  return user.allowedSubjects.some((s) => normalizeSubjectName(s) === normalized);
}

export function canManageExamRow(
  user: AuthUser | undefined,
  examRow: Record<string, unknown>
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (!canAccessSubject(user, String(examRow.subject || ''))) return false;
  const ownerId = examRow.teacher_id ? String(examRow.teacher_id) : '';
  // Guru tidak boleh melihat, mengubah, atau menghapus ujian/soal milik guru lain
  if (ownerId && ownerId !== 'admin' && ownerId !== user.userId) {
    return false;
  }
  return true;
}

export function canManageBankRow(
  user: AuthUser | undefined,
  bankRow: Record<string, unknown>
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (!canAccessSubject(user, String(bankRow.subject || ''))) return false;
  const ownerId = bankRow.teacher_id ? String(bankRow.teacher_id) : '';
  if (ownerId && ownerId !== 'admin' && ownerId !== user.userId) {
    return false;
  }
  return true;
}
