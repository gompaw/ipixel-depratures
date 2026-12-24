import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { normalizeCity, parseListParam, sanitizeStopIds } from './transit.ts';
import { normalizeHexColor, type LedColorScheme } from './ledFrame.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const CLIENTS_FILE = path.join(DATA_DIR, 'clients.json');

const SAFE_CLIENT_ID_RE = /^[a-zA-Z0-9._-]{2,64}$/;
const ONLINE_THRESHOLD_SEC = 45;

export type ClientKind = 'esp32' | 'python' | 'other';

export interface ClientBoardConfig extends LedColorScheme {
  city: string;
  stops: string[];
  lines: string[];
  maxMin: number;
  maxPages: number;
  width: number;
  height: number;
  brightness: number;
  slot: number;
  scroll: boolean;
  frameMs: number;
  pageSec: number;
  updatedAt: number;
}

export interface ClientRecord {
  id: string;
  name: string;
  kind: ClientKind;
  bleMac: string;
  bleName: string;
  ip: string;
  appVersion: string;
  lastSeen: number;
  lastStatus: string;
  config: ClientBoardConfig;
}

export interface ClientPublicView extends ClientRecord {
  online: boolean;
  secondsAgo: number;
}

export const DEFAULT_CLIENT_CONFIG: ClientBoardConfig = {
  city: 'bielskoBiala',
  stops: ['3-maja-dworzec2-1lmae'],
  lines: [],
  maxMin: 45,
  maxPages: 4,
  width: 64,
  height: 16,
  brightness: 90,
  slot: 0,
  scroll: true,
  frameMs: 160,
  pageSec: 6,
  bgColor: '#000000',
  lineColor: '#FFAA00',
  destColor: '#FFFFFF',
  carrierColor: '#00D4FF',
  liveColor: '#00FF88',
  schedColor: '#FFCC44',
  delayColor: '#FF5555',
  updatedAt: Math.floor(Date.now() / 1000),
};

const clientsMap = new Map<string, ClientRecord>();
let loaded = false;

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(String(val ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeClientId(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .slice(0, 64);
  return SAFE_CLIENT_ID_RE.test(cleaned) ? cleaned : '';
}

function sanitizeKind(raw: unknown): ClientKind {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'esp32' || s === 'python') return s;
  return 'other';
}

function sanitizeMac(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^0-9A-F:]/g, '')
    .slice(0, 17);
}

function sanitizeText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeConfig(input: Partial<ClientBoardConfig> | Record<string, unknown>, base: ClientBoardConfig): ClientBoardConfig {
  const rawCity = input.city !== undefined ? normalizeCity(String(input.city)) : base.city;
  const city = rawCity || base.city;

  let stops = base.stops;
  if (input.stops !== undefined) {
    const arr = Array.isArray(input.stops)
      ? input.stops.map((s) => String(s).trim())
      : parseListParam(String(input.stops), 12);
    const clean = sanitizeStopIds(arr).slice(0, 12);
    if (clean.length > 0) stops = clean;
  }

  let lines = base.lines;
  if (input.lines !== undefined) {
    const arr = Array.isArray(input.lines)
      ? input.lines.map((s) => String(s).trim()).filter(Boolean)
      : parseListParam(String(input.lines), 30);
    lines = arr.slice(0, 30);
  }

  const scroll =
    input.scroll !== undefined
      ? input.scroll === true || input.scroll === 1 || String(input.scroll) === '1' || String(input.scroll).toLowerCase() === 'true'
      : base.scroll;

  return {
    city,
    stops,
    lines,
    maxMin: clampInt(input.maxMin, base.maxMin, 0, 240),
    maxPages: clampInt(input.maxPages, base.maxPages, 1, 8),
    width: clampInt(input.width, base.width, 16, 128),
    height: clampInt(input.height, base.height, 8, 32),
    brightness: clampInt(input.brightness, base.brightness, 5, 100),
    slot: clampInt(input.slot, base.slot, 0, 1),
    scroll,
    frameMs: clampInt(input.frameMs, base.frameMs, 60, 500),
    pageSec: clampInt(input.pageSec, base.pageSec, 3, 60),
    bgColor: normalizeHexColor(input.bgColor, base.bgColor),
    lineColor: normalizeHexColor(input.lineColor, base.lineColor),
    destColor: normalizeHexColor(input.destColor, base.destColor),
    carrierColor: normalizeHexColor(input.carrierColor, base.carrierColor),
    liveColor: normalizeHexColor(input.liveColor, base.liveColor),
    schedColor: normalizeHexColor(input.schedColor, base.schedColor),
    delayColor: normalizeHexColor(input.delayColor, base.delayColor),
    updatedAt: Math.floor(Date.now() / 1000),
  };
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  try {
    if (!fs.existsSync(CLIENTS_FILE)) return;
    const raw = fs.readFileSync(CLIENTS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Partial<ClientRecord>;
      const id = sanitizeClientId(rec.id);
      if (!id) continue;
      const config = normalizeConfig((rec.config ?? {}) as Record<string, unknown>, { ...DEFAULT_CLIENT_CONFIG });
      clientsMap.set(id, {
        id,
        name: sanitizeText(rec.name, 60) || id,
        kind: sanitizeKind(rec.kind),
        bleMac: sanitizeMac(rec.bleMac),
        bleName: sanitizeText(rec.bleName, 40),
        ip: sanitizeText(rec.ip, 64),
        appVersion: sanitizeText(rec.appVersion, 32),
        lastSeen: Number(rec.lastSeen) || 0,
        lastStatus: sanitizeText(rec.lastStatus, 120),
        config: {
          ...config,
          updatedAt: Number((rec.config as Partial<ClientBoardConfig> | undefined)?.updatedAt) || config.updatedAt,
        },
      });
    }
  } catch {
    // start with empty registry if file is unreadable
  }
}

function persistClients(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${CLIENTS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Array.from(clientsMap.values()), null, 2), 'utf-8');
    fs.renameSync(tmp, CLIENTS_FILE);
  } catch {
    // non-fatal if filesystem is read-only
  }
}

function toPublicView(rec: ClientRecord, nowSec = Math.floor(Date.now() / 1000)): ClientPublicView {
  const secondsAgo = rec.lastSeen > 0 ? Math.max(0, nowSec - rec.lastSeen) : 999999;
  return {
    ...rec,
    online: rec.lastSeen > 0 && secondsAgo <= ONLINE_THRESHOLD_SEC,
    secondsAgo,
  };
}

export function listClients(): ClientPublicView[] {
  ensureLoaded();
  const nowSec = Math.floor(Date.now() / 1000);
  return Array.from(clientsMap.values())
    .map((c) => toPublicView(c, nowSec))
    .sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return b.lastSeen - a.lastSeen;
    });
}

export function getClient(rawId: string): ClientPublicView | null {
  ensureLoaded();
  const id = sanitizeClientId(rawId);
  if (!id) return null;
  const rec = clientsMap.get(id);
  return rec ? toPublicView(rec) : null;
}

export function touchClient(params: {
  id: string;
  name?: string;
  kind?: string;
  bleMac?: string;
  bleName?: string;
  ip?: string;
  appVersion?: string;
  status?: string;
  defaultConfig?: Partial<ClientBoardConfig>;
}): ClientPublicView {
  ensureLoaded();
  const id = sanitizeClientId(params.id);
  if (!id) {
    throw new Error('Nieprawidłowy identyfikator klienta.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const existing = clientsMap.get(id);

  if (existing) {
    if (params.name) existing.name = sanitizeText(params.name, 60) || existing.name;
    if (params.kind) existing.kind = sanitizeKind(params.kind);
    if (params.bleMac !== undefined && String(params.bleMac).trim()) existing.bleMac = sanitizeMac(params.bleMac);
    if (params.bleName !== undefined && String(params.bleName).trim()) existing.bleName = sanitizeText(params.bleName, 40);
    if (params.ip) existing.ip = sanitizeText(params.ip, 64);
    if (params.appVersion) existing.appVersion = sanitizeText(params.appVersion, 32);
    if (params.status !== undefined && String(params.status).trim()) existing.lastStatus = sanitizeText(params.status, 120);
    existing.lastSeen = nowSec;
    persistClients();
    return toPublicView(existing, nowSec);
  }

  const created: ClientRecord = {
    id,
    name: sanitizeText(params.name, 60) || sanitizeText(params.bleName, 40) || id,
    kind: sanitizeKind(params.kind || 'esp32'),
    bleMac: sanitizeMac(params.bleMac),
    bleName: sanitizeText(params.bleName, 40),
    ip: sanitizeText(params.ip, 64),
    appVersion: sanitizeText(params.appVersion, 32),
    lastSeen: nowSec,
    lastStatus: sanitizeText(params.status, 120) || 'Połączono',
    config: params.defaultConfig
      ? normalizeConfig(params.defaultConfig, { ...DEFAULT_CLIENT_CONFIG, updatedAt: nowSec })
      : { ...DEFAULT_CLIENT_CONFIG, updatedAt: nowSec },
  };
  clientsMap.set(id, created);
  persistClients();
  return toPublicView(created, nowSec);
}

export function updateClientConfig(
  rawId: string,
  body: Record<string, unknown>,
): ClientPublicView {
  ensureLoaded();
  const id = sanitizeClientId(rawId);
  if (!id) {
    throw new Error('Nieprawidłowy identyfikator klienta.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  let rec = clientsMap.get(id);
  if (!rec) {
    rec = {
      id,
      name: sanitizeText(body.name, 60) || id,
      kind: sanitizeKind(body.kind || 'esp32'),
      bleMac: sanitizeMac(body.bleMac),
      bleName: sanitizeText(body.bleName, 40),
      ip: '',
      appVersion: '',
      lastSeen: 0,
      lastStatus: 'Utworzono ręcznie',
      config: { ...DEFAULT_CLIENT_CONFIG, updatedAt: nowSec },
    };
    clientsMap.set(id, rec);
  }

  if (body.name !== undefined && sanitizeText(body.name, 60)) {
    rec.name = sanitizeText(body.name, 60);
  }
  if (body.bleMac !== undefined) {
    rec.bleMac = sanitizeMac(body.bleMac);
  }
  if (body.bleName !== undefined) {
    rec.bleName = sanitizeText(body.bleName, 40);
  }
  if (body.kind !== undefined) {
    rec.kind = sanitizeKind(body.kind);
  }

  const rawCfg = body.config && typeof body.config === 'object'
    ? (body.config as Record<string, unknown>)
    : body;
  rec.config = normalizeConfig(rawCfg, rec.config);
  persistClients();
  return toPublicView(rec, nowSec);
}

export function deleteClient(rawId: string): boolean {
  ensureLoaded();
  const id = sanitizeClientId(rawId);
  if (!id) return false;
  const ok = clientsMap.delete(id);
  if (ok) persistClients();
  return ok;
}
