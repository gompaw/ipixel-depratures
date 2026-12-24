import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const AUTH_FILE = path.join(DATA_DIR, 'auth.json');

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
const MIN_PASSWORD_LEN = 8;

interface StoredAuth {
  passwordSalt: string;
  passwordHash: string;
  deviceToken: string;
  updatedAt: number;
}

interface AdminSession {
  createdAt: number;
  expiresAt: number;
}

interface RateLimitEntry {
  failures: number;
  windowStart: number;
}

const sessions = new Map<string, AdminSession>();
const loginFailures = new Map<string, RateLimitEntry>();

let cachedAuth: StoredAuth | null = null;
let loaded = false;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function loadAuth(): StoredAuth | null {
  if (loaded) return cachedAuth;
  loaded = true;
  try {
    if (!fs.existsSync(AUTH_FILE)) {
      cachedAuth = null;
      return null;
    }
    const raw = fs.readFileSync(AUTH_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoredAuth>;
    if (typeof parsed.deviceToken === 'string' && parsed.deviceToken.length > 0) {
      cachedAuth = {
        passwordSalt: typeof parsed.passwordSalt === 'string' ? parsed.passwordSalt : '',
        passwordHash: typeof parsed.passwordHash === 'string' ? parsed.passwordHash : '',
        deviceToken: parsed.deviceToken,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Math.floor(Date.now() / 1000),
      };
      return cachedAuth;
    }
  } catch {
    // Corrupted file treated as unset so operator can inspect or reconfigure via env
  }
  cachedAuth = null;
  return null;
}

function saveAuth(auth: StoredAuth): void {
  ensureDataDir();
  const tmpPath = `${AUTH_FILE}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(auth, null, 2), { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmpPath, AUTH_FILE);
  try {
    fs.chmodSync(AUTH_FILE, 0o600);
  } catch {
    // Best effort on filesystems without POSIX permissions
  }
  cachedAuth = auth;
  loaded = true;
}

function hasSavedPassword(): boolean {
  const auth = loadAuth();
  return Boolean(auth && auth.passwordSalt && auth.passwordHash);
}

function hashPassword(password: string, saltHex: string): string {
  return crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64).toString('hex');
}

function safeEqualStrings(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a, 'utf-8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf-8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

function generateDeviceToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function isEnvPasswordConfigured(): boolean {
  return (process.env.ADMIN_PASSWORD ?? '').trim().length > 0;
}

export function isEnvDeviceTokenConfigured(): boolean {
  return (process.env.BRIDGE_TOKEN ?? '').trim().length > 0;
}

export function isSetupRequired(): boolean {
  if (isEnvPasswordConfigured()) return false;
  return !hasSavedPassword();
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LEN) {
    return `Hasło musi mieć co najmniej ${MIN_PASSWORD_LEN} znaków.`;
  }
  if (password.length > 200) {
    return 'Hasło jest zbyt długie (maks. 200 znaków).';
  }
  return null;
}

export function setupFirstAdminPassword(password: string): { ok: true; deviceToken: string } | { ok: false; error: string; status: number } {
  if (isEnvPasswordConfigured()) {
    return { ok: false, error: 'Hasło administratora jest ustawione przez zmienną środowiskową ADMIN_PASSWORD.', status: 409 };
  }
  if (hasSavedPassword()) {
    return { ok: false, error: 'Konto administratora zostało już skonfigurowane.', status: 409 };
  }
  const err = validatePasswordStrength(password);
  if (err) return { ok: false, error: err, status: 400 };

  const existing = loadAuth();
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(password, salt);
  const deviceToken = existing?.deviceToken || generateDeviceToken();
  saveAuth({
    passwordSalt: salt,
    passwordHash: hash,
    deviceToken,
    updatedAt: Math.floor(Date.now() / 1000),
  });
  return { ok: true, deviceToken: getDeviceToken() };
}

export function verifyAdminPassword(password: string): boolean {
  if (typeof password !== 'string' || password.length === 0) return false;
  const envPass = (process.env.ADMIN_PASSWORD ?? '').trim();
  if (envPass.length > 0) {
    return safeEqualStrings(password, envPass);
  }
  const auth = loadAuth();
  if (!auth || !auth.passwordSalt || !auth.passwordHash) return false;
  const derivedHex = hashPassword(password, auth.passwordSalt);
  const a = Buffer.from(derivedHex, 'hex');
  const b = Buffer.from(auth.passwordHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function changeAdminPassword(
  currentPassword: string,
  newPassword: string,
): { ok: true } | { ok: false; error: string; status: number } {
  if (isEnvPasswordConfigured()) {
    return { ok: false, error: 'Hasło jest zarządzane przez zmienną środowiskową ADMIN_PASSWORD.', status: 409 };
  }
  if (!verifyAdminPassword(currentPassword)) {
    return { ok: false, error: 'Obecne hasło jest nieprawidłowe.', status: 401 };
  }
  const err = validatePasswordStrength(newPassword);
  if (err) return { ok: false, error: err, status: 400 };

  const existing = loadAuth();
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(newPassword, salt);
  saveAuth({
    passwordSalt: salt,
    passwordHash: hash,
    deviceToken: existing?.deviceToken || generateDeviceToken(),
    updatedAt: Math.floor(Date.now() / 1000),
  });
  return { ok: true };
}

export function getDeviceToken(): string {
  const envToken = (process.env.BRIDGE_TOKEN ?? '').trim();
  if (envToken.length > 0) return envToken;
  const auth = loadAuth();
  if (auth?.deviceToken) return auth.deviceToken;
  if (isEnvPasswordConfigured()) {
    const generated = generateDeviceToken();
    saveAuth({
      passwordSalt: '',
      passwordHash: '',
      deviceToken: generated,
      updatedAt: Math.floor(Date.now() / 1000),
    });
    return generated;
  }
  return '';
}

export function rotateDeviceToken(): { ok: true; deviceToken: string } | { ok: false; error: string; status: number } {
  if (isEnvDeviceTokenConfigured()) {
    return { ok: false, error: 'Token mostka jest ustawiony przez zmienną środowiskową BRIDGE_TOKEN.', status: 409 };
  }
  if (isSetupRequired()) {
    return { ok: false, error: 'Najpierw utwórz hasło administratora.', status: 409 };
  }
  const existing = loadAuth();
  const nextToken = generateDeviceToken();
  saveAuth({
    passwordSalt: existing?.passwordSalt || '',
    passwordHash: existing?.passwordHash || '',
    deviceToken: nextToken,
    updatedAt: Math.floor(Date.now() / 1000),
  });
  return { ok: true, deviceToken: nextToken };
}

export function verifyDeviceToken(token: string): boolean {
  if (!token) return false;
  const expected = getDeviceToken();
  if (!expected) return false;
  return safeEqualStrings(token, expected);
}

function pruneSessions(now: number): void {
  for (const [key, sess] of sessions.entries()) {
    if (sess.expiresAt <= now) sessions.delete(key);
  }
}

export function createSession(): { token: string; expiresAt: number } {
  const now = Date.now();
  pruneSessions(now);
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = now + SESSION_TTL_MS;
  sessions.set(token, { createdAt: now, expiresAt });
  return { token, expiresAt };
}

export function verifySession(token: string): boolean {
  if (!token) return false;
  const sess = sessions.get(token);
  if (!sess) return false;
  if (sess.expiresAt <= Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

export function revokeSession(token: string): void {
  if (token) sessions.delete(token);
}

export function clearAllSessionsExcept(keepToken?: string): void {
  for (const key of sessions.keys()) {
    if (key !== keepToken) sessions.delete(key);
  }
}

export function extractBearerToken(authHeader: string | undefined, altHeader?: string | undefined): string {
  if (typeof authHeader === 'string') {
    const m = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (m && m[1]) return m[1].trim();
  }
  if (typeof altHeader === 'string' && altHeader.trim()) {
    return altHeader.trim();
  }
  return '';
}

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = loginFailures.get(ip);
  if (!entry) return { allowed: true, retryAfterSec: 0 };
  if (now - entry.windowStart >= LOGIN_WINDOW_MS) {
    loginFailures.delete(ip);
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.failures >= LOGIN_MAX_FAILURES) {
    const retryAfterSec = Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (now - entry.windowStart)) / 1000));
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(ip: string): void {
  const now = Date.now();
  const entry = loginFailures.get(ip);
  if (!entry || now - entry.windowStart >= LOGIN_WINDOW_MS) {
    loginFailures.set(ip, { failures: 1, windowStart: now });
  } else {
    entry.failures += 1;
  }
  if (loginFailures.size > 1000) {
    for (const [k, v] of loginFailures.entries()) {
      if (now - v.windowStart >= LOGIN_WINDOW_MS) loginFailures.delete(k);
    }
  }
}

export function clearLoginFailures(ip: string): void {
  loginFailures.delete(ip);
}
