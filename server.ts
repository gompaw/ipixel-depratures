import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
  CITIES,
  getCityLabel,
  getDepartures,
  loadStops,
  normalizeCity,
  parseListParam,
  stripPolish,
} from './server/transit.ts';
import { normalizeTheme, renderStandaloneHtmlBoard } from './server/htmlBoard.ts';
import { renderLedViewErrorPage, renderLedViewPage } from './server/ledView.ts';
import {
  buildIPixelMediaPacket,
  normalizeHexColor,
  renderDepartureLedMedia,
  renderDepartureLedPng,
  type LedColorScheme,
  type RenderedLedMedia,
} from './server/ledFrame.ts';
import {
  deleteClient,
  getClient,
  listClients,
  sanitizeClientId,
  touchClient,
  updateClientConfig,
} from './server/clients.ts';
import {
  changeAdminPassword,
  checkLoginRateLimit,
  clearAllSessionsExcept,
  clearLoginFailures,
  createSession,
  extractBearerToken,
  getDeviceToken,
  isEnvDeviceTokenConfigured,
  isEnvPasswordConfigured,
  isSetupRequired,
  recordLoginFailure,
  revokeSession,
  rotateDeviceToken,
  setupFirstAdminPassword,
  verifyAdminPassword,
  verifyDeviceToken,
  verifySession,
} from './server/auth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env.PORT || '3000', 10);
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));

function csvCell(val: string | number): string {
  const s = String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function getBaseUrl(req: express.Request): string {
  const envUrl = (process.env.APP_URL || '').trim();
  if (envUrl && /^https?:\/\//i.test(envUrl)) return envUrl.replace(/\/$/, '');
  const proto = req.protocol === 'https' || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
  const host = req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function allowReadOnlyCors(_req: express.Request, res: express.Response, next: express.NextFunction) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'X-Page-Count, X-Page-Index, X-Departures-Count, X-Png-Bytes, X-Media-Bytes, X-Packet-Bytes, X-Format, X-Frame-Count, X-Duration-Ms, X-Overflow-Px, X-Config-Version, X-Page-Sec, X-Frame-Ms',
  );
  res.setHeader('Cache-Control', 'no-store');
  next();
}

function noStorePrivate(_req: express.Request, res: express.Response, next: express.NextFunction) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}

function getAuthTokenFromReq(req: express.Request): string {
  return extractBearerToken(req.get('authorization'), req.get('x-bridge-token'));
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const token = getAuthTokenFromReq(req);
  if (!verifySession(token)) {
    res.status(401).json({ error: 'Wymagane zalogowanie do panelu.' });
    return;
  }
  next();
}

function requireDeviceOrAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const token = getAuthTokenFromReq(req);
  if (verifySession(token) || verifyDeviceToken(token)) {
    next();
    return;
  }
  res.status(401).json({ error: 'Wymagany poprawny token mostka lub sesja administratora.' });
}

app.options('/api/*', (req, res, next) => {
  if (req.path.startsWith('/api/auth') || req.path.startsWith('/api/clients')) {
    res.status(204).end();
    return;
  }
  allowReadOnlyCors(req, res, () => res.status(204).end());
});

app.get('/api/cities', allowReadOnlyCors, (_req, res) => {
  res.json({ cities: CITIES });
});

app.get('/api/stops', allowReadOnlyCors, async (req, res) => {
  const cityRaw = String(req.query.city ?? '').trim();
  const q = String(req.query.q ?? '').trim().toLowerCase();
  const limit = Math.max(10, Math.min(500, Number.parseInt(String(req.query.limit ?? '200'), 10) || 200));

  if (!cityRaw) {
    res.status(400).json({ error: 'Parametr "city" jest wymagany.' });
    return;
  }

  try {
    const { city, cityLabel, stops } = await loadStops(cityRaw);
    const filtered = q
      ? stops.filter((s) => `${s.name} ${s.code} ${s.id}`.toLowerCase().includes(q))
      : stops;
    res.json({
      city,
      cityLabel,
      total: stops.length,
      matched: filtered.length,
      stops: filtered.slice(0, limit),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Nie udało się pobrać listy przystanków.';
    res.status(502).json({ error: msg });
  }
});

app.get('/api/departures', allowReadOnlyCors, async (req, res) => {
  const city = String(req.query.city ?? '').trim();
  const stops = parseListParam(String(req.query.stops ?? ''), 12);
  const lines = parseListParam(String(req.query.lines ?? ''), 30);
  const maxMin = Number.parseInt(String(req.query.maxMin ?? '60'), 10);
  const limit = Number.parseInt(String(req.query.limit ?? '12'), 10);

  if (!city || stops.length === 0) {
    res.status(400).json({ error: 'Parametry "city" i "stops" są wymagane.' });
    return;
  }

  try {
    const data = await getDepartures({ city, stops, lines, maxMin, limit });
    res.json(data);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Nie udało się pobrać odjazdów.';
    res.status(502).json({ error: msg });
  }
});

// Uproszczone API zoptymalizowane pod tablicę LED BLE / ESP32 / Python
app.get('/api/ble', allowReadOnlyCors, async (req, res) => {
  const city = String(req.query.city ?? '').trim();
  const stops = parseListParam(String(req.query.stops ?? ''), 12);
  const lines = parseListParam(String(req.query.lines ?? ''), 30);
  const maxMin = Number.parseInt(String(req.query.maxMin ?? '30'), 10);
  const limit = Number.parseInt(String(req.query.limit ?? '8'), 10);
  const format = String(req.query.format ?? 'json').trim().toLowerCase();
  const upper = req.query.upper === '1' || req.query.upper === 'true';
  const ascii = req.query.ascii === '1' || req.query.ascii === 'true';
  const maxDest = Math.max(0, Math.min(80, Number.parseInt(String(req.query.maxDest ?? '0'), 10) || 0));

  if (!city || stops.length === 0) {
    res.status(400).json({ error: 'Parametry "city" i "stops" są wymagane.' });
    return;
  }

  try {
    const data = await getDepartures({ city, stops, lines, maxMin, limit });
    const rows = data.departures.map((r) => {
      let dest = r.dest;
      if (ascii) dest = stripPolish(dest);
      if (upper) dest = dest.toUpperCase();
      if (maxDest > 0 && dest.length > maxDest) dest = dest.slice(0, maxDest).trim();
      return {
        line: r.line,
        dest,
        eta: r.eta,
        live: r.isLive ? 1 : 0,
        delay: r.delaySec,
        platform: r.platform ?? '',
        agency: r.agency ?? '',
      };
    });

    if (format === 'text') {
      const body = rows
        .map((r) => {
          const safeDest = r.dest.replace(/[|\r\n]/g, ' ');
          const etaShort = r.eta.replace(/m$/i, "'");
          return `${r.line}|${safeDest}|${etaShort}|${r.live ? 'LIVE' : 'SCHED'}|${r.delay}|${r.platform}|${r.agency}`;
        })
        .join('\n');
      res.type('text/plain; charset=utf-8').send(body);
      return;
    }

    if (format === 'csv') {
      const header = 'line,dest,eta,live,delay_sec,platform,agency';
      const linesCsv = rows.map((r) =>
        [csvCell(r.line), csvCell(r.dest), csvCell(r.eta), r.live, r.delay, csvCell(r.platform), csvCell(r.agency)].join(','),
      );
      res.type('text/csv; charset=utf-8').send([header, ...linesCsv].join('\n'));
      return;
    }

    if (format === 'compact') {
      res.json({
        t: data.updatedAt,
        d: rows.map((r) => ({
          l: r.line,
          d: r.dest,
          e: r.eta,
          r: r.live,
          y: r.delay,
          ...(r.platform ? { p: r.platform } : {}),
          ...(r.agency ? { a: r.agency } : {}),
        })),
      });
      return;
    }

    // Domyślny format json — zgodny z krotką [linia, kierunek, eta, live, delay_sec] (+ opcjonalnie [peron, przewoźnik])
    res.json({
      t: data.updatedAt,
      c: data.city,
      d: rows.map((r) =>
        r.platform || r.agency
          ? [r.line, r.dest, r.eta, r.live, r.delay, r.platform, r.agency]
          : [r.line, r.dest, r.eta, r.live, r.delay],
      ),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Nie udało się pobrać odjazdów.';
    res.status(502).json({ error: msg });
  }
});

function parseColorsFromQuery(query: express.Request['query']): Partial<LedColorScheme> {
  return {
    bgColor: query.bgColor !== undefined ? normalizeHexColor(query.bgColor, '#000000') : undefined,
    lineColor: query.lineColor !== undefined ? normalizeHexColor(query.lineColor, '#FFAA00') : undefined,
    destColor: query.destColor !== undefined ? normalizeHexColor(query.destColor, '#FFFFFF') : undefined,
    carrierColor: query.carrierColor !== undefined ? normalizeHexColor(query.carrierColor, '#00D4FF') : undefined,
    liveColor: query.liveColor !== undefined ? normalizeHexColor(query.liveColor, '#00FF88') : undefined,
    schedColor: query.schedColor !== undefined ? normalizeHexColor(query.schedColor, '#FFCC44') : undefined,
    delayColor: query.delayColor !== undefined ? normalizeHexColor(query.delayColor, '#FF5555') : undefined,
  };
}

// Wspólny helper dla endpointów ESP32 (render PNG lub animowanego GIF + ramka BLE iPixel Color)
async function buildEsp32OptionsFromQuery(query: express.Request['query']) {
  const city = String(query.city ?? '').trim();
  const stops = parseListParam(String(query.stops ?? ''), 12);
  const lines = parseListParam(String(query.lines ?? ''), 30);
  const maxMin = Math.max(0, Math.min(240, Number.parseInt(String(query.maxMin ?? '30'), 10) || 30));
  const page = Number.parseInt(String(query.page ?? '0'), 10) || 0;
  const width = Math.max(16, Math.min(128, Number.parseInt(String(query.w ?? '64'), 10) || 64));
  const height = Math.max(8, Math.min(32, Number.parseInt(String(query.h ?? '16'), 10) || 16));
  const brightness = Math.max(5, Math.min(100, Number.parseInt(String(query.brightness ?? '100'), 10) || 100));
  const maxPages = Math.max(1, Math.min(8, Number.parseInt(String(query.maxPages ?? '4'), 10) || 4));
  const scroll = query.scroll !== '0' && query.scroll !== 'false';
  const frameMs = Math.max(60, Math.min(500, Number.parseInt(String(query.frameMs ?? '160'), 10) || 160));
  const maxFrames = Math.max(4, Math.min(60, Number.parseInt(String(query.maxFrames ?? '36'), 10) || 36));
  const offset = Math.max(0, Number.parseInt(String(query.offset ?? '0'), 10) || 0);
  const colors = parseColorsFromQuery(query);

  if (!city || stops.length === 0) {
    return { error: 'Parametry "city" i "stops" są wymagane.' as const };
  }

  const data = await getDepartures({ city, stops, lines, maxMin, limit: maxPages * 2 });
  return {
    options: {
      departures: data.departures,
      width,
      height,
      page,
      brightness,
      maxPages,
      scroll,
      frameMs,
      maxFrames,
      offset,
      colors,
    },
  };
}

function setMediaHeaders(res: express.Response, media: RenderedLedMedia) {
  res.setHeader('X-Page-Count', String(media.pageCount));
  res.setHeader('X-Page-Index', String(media.page));
  res.setHeader('X-Departures-Count', String(media.departuresCount));
  res.setHeader('X-Format', media.format);
  res.setHeader('X-Frame-Count', String(media.frameCount));
  res.setHeader('X-Duration-Ms', String(media.durationMs));
  res.setHeader('X-Media-Bytes', String(media.data.length));
  res.setHeader('X-Overflow-Px', String(media.maxOverflow));
  if (media.format === 'png') {
    res.setHeader('X-Png-Bytes', String(media.data.length));
  }
}

// Gotowa klatka PNG (np. 64x16 RGB) — opcjonalnie ?offset=N przesuwa kierunek
app.get('/api/esp32/png', allowReadOnlyCors, async (req, res) => {
  try {
    const result = await buildEsp32OptionsFromQuery(req.query);
    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    const frame = renderDepartureLedPng(result.options);
    res.setHeader('X-Page-Count', String(frame.pageCount));
    res.setHeader('X-Page-Index', String(frame.page));
    res.setHeader('X-Departures-Count', String(frame.departuresCount));
    res.setHeader('X-Format', 'png');
    res.setHeader('X-Frame-Count', '1');
    res.setHeader('X-Png-Bytes', String(frame.png.length));
    res.setHeader('X-Media-Bytes', String(frame.png.length));
    res.setHeader('X-Overflow-Px', String(frame.maxOverflow));
    res.type('image/png').send(frame.png);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Nie udało się wygenerować klatki PNG.';
    res.status(502).json({ error: msg });
  }
});

// Animowany GIF89a z przewijaniem długich kierunków
app.get('/api/esp32/gif', allowReadOnlyCors, async (req, res) => {
  try {
    const result = await buildEsp32OptionsFromQuery(req.query);
    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    const media = renderDepartureLedMedia(result.options, 'gif');
    setMediaHeaders(res, media);
    res.type(media.mimeType).send(media.data);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Nie udało się wygenerować animacji GIF.';
    res.status(502).json({ error: msg });
  }
});

// Podgląd dokładnego medium, które trafi na ESP32 (GIF przy przewijaniu lub PNG dla krótkich nazw)
app.get('/api/esp32/preview', allowReadOnlyCors, async (req, res) => {
  try {
    const result = await buildEsp32OptionsFromQuery(req.query);
    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    const media = renderDepartureLedMedia(result.options);
    setMediaHeaders(res, media);
    res.type(media.mimeType).send(media.data);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Nie udało się wygenerować podglądu.';
    res.status(502).json({ error: msg });
  }
});

// Gotowy pakiet binarny BLE dla protokołu iPixel Color (GIF 0x0003 przy przewijaniu, PNG 0x0002 gdy statyczny)
app.get('/api/esp32/packet', allowReadOnlyCors, async (req, res) => {
  const slot = Math.max(0, Math.min(1, Number.parseInt(String(req.query.slot ?? '0'), 10) || 0));
  const format = String(req.query.format ?? 'bin').trim().toLowerCase();
  const forcePng = req.query.mode === 'png' || (req.query.offset !== undefined && req.query.offset !== '');

  try {
    const result = await buildEsp32OptionsFromQuery(req.query);
    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    const media = renderDepartureLedMedia(result.options, forcePng ? 'png' : undefined);
    const packet = buildIPixelMediaPacket(media, slot);

    setMediaHeaders(res, media);
    res.setHeader('X-Packet-Bytes', String(packet.length));

    if (format === 'hex') {
      res.type('text/plain; charset=utf-8').send(packet.toString('hex'));
      return;
    }
    res.type('application/octet-stream').send(packet);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Nie udało się zbudować pakietu BLE.';
    res.status(502).json({ error: msg });
  }
});

// ==============================================================================
// AUTORYZACJA PANELU I TOKEN MOSTKA (ESP32 / PYTHON)
// ==============================================================================
function clientIp(req: express.Request): string {
  const fwd = req.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.ip || req.socket.remoteAddress || '';
}

app.get('/api/auth/status', noStorePrivate, (req, res) => {
  const token = getAuthTokenFromReq(req);
  res.json({
    needsSetup: isSetupRequired(),
    authenticated: verifySession(token),
    envPassword: isEnvPasswordConfigured(),
    envDeviceToken: isEnvDeviceTokenConfigured(),
  });
});

app.post('/api/auth/setup', noStorePrivate, (req, res) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const password = typeof body.password === 'string' ? body.password : '';
  const result = setupFirstAdminPassword(password);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  const session = createSession();
  res.json({
    ok: true,
    token: session.token,
    expiresAt: session.expiresAt,
    envPassword: isEnvPasswordConfigured(),
    envDeviceToken: isEnvDeviceTokenConfigured(),
  });
});

app.post('/api/auth/login', noStorePrivate, (req, res) => {
  if (isSetupRequired()) {
    res.status(409).json({ error: 'Najpierw ustaw hasło administratora.', needsSetup: true });
    return;
  }
  const ip = clientIp(req);
  const limit = checkLoginRateLimit(ip);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    res.status(429).json({ error: `Zbyt wiele prób logowania. Spróbuj ponownie za ${limit.retryAfterSec} s.` });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const password = typeof body.password === 'string' ? body.password : '';
  if (!verifyAdminPassword(password)) {
    recordLoginFailure(ip);
    res.status(401).json({ error: 'Nieprawidłowe hasło.' });
    return;
  }
  clearLoginFailures(ip);
  const session = createSession();
  res.json({
    ok: true,
    token: session.token,
    expiresAt: session.expiresAt,
    envPassword: isEnvPasswordConfigured(),
    envDeviceToken: isEnvDeviceTokenConfigured(),
  });
});

app.post('/api/auth/logout', noStorePrivate, (req, res) => {
  revokeSession(getAuthTokenFromReq(req));
  res.json({ ok: true });
});

app.post('/api/auth/password', noStorePrivate, requireAdmin, (req, res) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  const result = changeAdminPassword(currentPassword, newPassword);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  clearAllSessionsExcept(getAuthTokenFromReq(req));
  res.json({ ok: true });
});

app.get('/api/auth/device-token', noStorePrivate, requireAdmin, (_req, res) => {
  res.json({
    deviceToken: getDeviceToken(),
    envDeviceToken: isEnvDeviceTokenConfigured(),
  });
});

app.post('/api/auth/device-token/rotate', noStorePrivate, requireAdmin, (_req, res) => {
  const result = rotateDeviceToken();
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({
    ok: true,
    deviceToken: result.deviceToken,
    envDeviceToken: isEnvDeviceTokenConfigured(),
  });
});

// ==============================================================================
// REJESTR KLIENTÓW (ESP32 + MOSTKI WINDOWS PYTHON) I ZDALNA KONFIGURACJA
// ==============================================================================
app.get('/api/clients', noStorePrivate, requireAdmin, (_req, res) => {
  res.json({ clients: listClients(), serverTime: Math.floor(Date.now() / 1000) });
});

app.post('/api/clients/heartbeat', noStorePrivate, requireDeviceOrAdmin, (req, res) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const id = sanitizeClientId(body.id);
  if (!id) {
    res.status(400).json({ error: 'Pole "id" jest wymagane (litery, cyfry, _, -, .).' });
    return;
  }
  try {
    const client = touchClient({
      id,
      name: body.name !== undefined ? String(body.name) : undefined,
      kind: body.kind !== undefined ? String(body.kind) : undefined,
      bleMac: body.bleMac !== undefined ? String(body.bleMac) : undefined,
      bleName: body.bleName !== undefined ? String(body.bleName) : undefined,
      ip: clientIp(req),
      appVersion: body.appVersion !== undefined ? String(body.appVersion) : undefined,
      status: body.status !== undefined ? String(body.status) : undefined,
    });
    const base = getBaseUrl(req);
    res.json({
      ok: true,
      client,
      config: client.config,
      configVersion: client.config.updatedAt,
      packetUrl: `${base}/api/clients/${encodeURIComponent(client.id)}/packet`,
      previewUrl: `${base}/api/clients/${encodeURIComponent(client.id)}/preview`,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Błąd rejestracji klienta.' });
  }
});

app.get('/api/clients/:id', noStorePrivate, requireAdmin, (req, res) => {
  const client = getClient(req.params.id);
  if (!client) {
    res.status(404).json({ error: 'Nie znaleziono klienta.' });
    return;
  }
  res.json(client);
});

app.get('/api/clients/:id/config', noStorePrivate, requireDeviceOrAdmin, (req, res) => {
  const id = sanitizeClientId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Nieprawidłowy identyfikator klienta.' });
    return;
  }
  const ping = req.query.ping === '1' || req.query.ping === 'true';
  const client = ping
    ? touchClient({
        id,
        name: req.query.name ? String(req.query.name) : undefined,
        kind: req.query.kind ? String(req.query.kind) : 'esp32',
        bleMac: req.query.mac ? String(req.query.mac) : undefined,
        bleName: req.query.bleName ? String(req.query.bleName) : undefined,
        ip: clientIp(req),
        appVersion: req.query.ver ? String(req.query.ver) : undefined,
        status: req.query.status ? String(req.query.status) : undefined,
      })
    : getClient(id);

  if (!client) {
    res.status(404).json({ error: 'Nie znaleziono klienta.' });
    return;
  }
  res.setHeader('X-Config-Version', String(client.config.updatedAt));
  res.setHeader('X-Page-Sec', String(client.config.pageSec));
  res.setHeader('X-Frame-Ms', String(client.config.frameMs));
  res.json({
    id: client.id,
    name: client.name,
    bleMac: client.bleMac,
    bleName: client.bleName,
    configVersion: client.config.updatedAt,
    config: client.config,
  });
});

function handleSaveClientConfig(req: express.Request, res: express.Response) {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  try {
    const client = updateClientConfig(req.params.id, body);
    res.json({ ok: true, client, config: client.config, configVersion: client.config.updatedAt });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Nie udało się zapisać konfiguracji.' });
  }
}

app.put('/api/clients/:id/config', noStorePrivate, requireAdmin, handleSaveClientConfig);
app.post('/api/clients/:id/config', noStorePrivate, requireAdmin, handleSaveClientConfig);

app.delete('/api/clients/:id', noStorePrivate, requireAdmin, (req, res) => {
  const ok = deleteClient(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Nie znaleziono klienta.' });
    return;
  }
  res.json({ ok: true });
});

app.get('/api/clients/:id/preview', noStorePrivate, requireAdmin, async (req, res) => {
  const client = getClient(req.params.id);
  if (!client) {
    res.status(404).json({ error: 'Nie znaleziono klienta.' });
    return;
  }
  const c = client.config;
  const page = Number.parseInt(String(req.query.page ?? '0'), 10) || 0;
  try {
    const data = await getDepartures({
      city: c.city,
      stops: c.stops,
      lines: c.lines,
      maxMin: c.maxMin,
      limit: c.maxPages * 2,
    });
    const media = renderDepartureLedMedia({
      departures: data.departures,
      width: c.width,
      height: c.height,
      page,
      brightness: c.brightness,
      maxPages: c.maxPages,
      scroll: c.scroll,
      frameMs: c.frameMs,
      colors: c,
    });
    setMediaHeaders(res, media);
    res.setHeader('X-Config-Version', String(c.updatedAt));
    res.setHeader('X-Page-Sec', String(c.pageSec));
    res.setHeader('X-Frame-Ms', String(c.frameMs));
    res.type(media.mimeType).send(media.data);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Nie udało się wygenerować podglądu klienta.';
    res.status(502).json({ error: msg });
  }
});

app.get('/api/clients/:id/packet', noStorePrivate, requireDeviceOrAdmin, async (req, res) => {
  const id = sanitizeClientId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Nieprawidłowy identyfikator klienta.' });
    return;
  }
  const client = touchClient({
    id,
    kind: req.query.kind ? String(req.query.kind) : undefined,
    bleMac: req.query.mac ? String(req.query.mac) : undefined,
    bleName: req.query.bleName ? String(req.query.bleName) : undefined,
    ip: clientIp(req),
    status: req.query.status ? String(req.query.status) : undefined,
  });
  const c = client.config;
  const page = Number.parseInt(String(req.query.page ?? '0'), 10) || 0;
  const format = String(req.query.format ?? 'bin').trim().toLowerCase();
  const forcePng = req.query.mode === 'png';

  try {
    const data = await getDepartures({
      city: c.city,
      stops: c.stops,
      lines: c.lines,
      maxMin: c.maxMin,
      limit: c.maxPages * 2,
    });
    const media = renderDepartureLedMedia(
      {
        departures: data.departures,
        width: c.width,
        height: c.height,
        page,
        brightness: c.brightness,
        maxPages: c.maxPages,
        scroll: c.scroll,
        frameMs: c.frameMs,
        colors: c,
      },
      forcePng ? 'png' : undefined,
    );
    const packet = buildIPixelMediaPacket(media, c.slot);

    setMediaHeaders(res, media);
    res.setHeader('X-Packet-Bytes', String(packet.length));
    res.setHeader('X-Config-Version', String(c.updatedAt));
    res.setHeader('X-Page-Sec', String(c.pageSec));
    res.setHeader('X-Frame-Ms', String(c.frameMs));

    if (format === 'hex') {
      res.type('text/plain; charset=utf-8').send(packet.toString('hex'));
      return;
    }
    res.type('application/octet-stream').send(packet);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Nie udało się zbudować pakietu klienta.';
    res.status(502).json({ error: msg });
  }
});

// Pobieranie samodzielnego serwera w czystym Pythonie (bez pip install)
app.get('/api/download/python', (_req, res) => {
  const pyPath = path.join(__dirname, 'python', 'ipixel-depratures.py');
  if (!fs.existsSync(pyPath)) {
    res.status(404).type('text/plain; charset=utf-8').send('Plik python/ipixel-depratures.py nie istnieje.');
    return;
  }
  res.setHeader('Content-Disposition', 'attachment; filename="ipixel-depratures.py"');
  res.setHeader('Cache-Control', 'no-store');
  res.type('text/x-python; charset=utf-8').sendFile(pyPath);
});

// Pobieranie aplikacji desktopowej Windows (Tkinter + automatyczne wykrywanie i rejestracja tablic BLE)
app.get('/api/download/bridge', (req, res) => {
  const pyPath = path.join(__dirname, 'python', 'ipixel-depratures-bridge.py');
  if (!fs.existsSync(pyPath)) {
    res.status(404).type('text/plain; charset=utf-8').send('Plik python/ipixel-depratures-bridge.py nie istnieje.');
    return;
  }
  let code = fs.readFileSync(pyPath, 'utf-8');
  const rawHost = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  const safeHost = /^[a-zA-Z0-9.:-]+$/.test(rawHost) ? rawHost : '';
  const proto = req.protocol === 'https' || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
  if (safeHost && !safeHost.startsWith('ais-dev-')) {
    const dynamicUrl = `${proto}://${safeHost}`;
    code = code.replace(/^DEFAULT_API_URL\s*=\s*"[^"]*"/m, `DEFAULT_API_URL = "${dynamicUrl}"`);
  }
  res.setHeader('Content-Disposition', 'attachment; filename="ipixel-depratures-bridge.py"');
  res.setHeader('Cache-Control', 'no-store');
  res.type('text/x-python; charset=utf-8').send(code);
});

// Generator samodzielnej strony HTML z tablicą odjazdów
app.get('/board', (req, res) => {
  const city = normalizeCity(String(req.query.city ?? 'legnica'));
  const stops = parseListParam(String(req.query.stops ?? ''), 12);
  const lines = parseListParam(String(req.query.lines ?? ''), 30);
  const maxMin = Math.max(0, Math.min(240, Number.parseInt(String(req.query.maxMin ?? '30'), 10) || 30));
  const limit = Math.max(1, Math.min(40, Number.parseInt(String(req.query.limit ?? '8'), 10) || 8));
  const refreshSec = Math.max(10, Math.min(300, Number.parseInt(String(req.query.refresh ?? '25'), 10) || 25));
  const pageSec = Math.max(3, Math.min(60, Number.parseInt(String(req.query.pageSec ?? '6'), 10) || 6));
  const rowsPerPage = Math.max(0, Math.min(20, Number.parseInt(String(req.query.rowsPerPage ?? '0'), 10) || 0));
  const theme = normalizeTheme(req.query.theme);
  const scroll = req.query.scroll !== '0';
  const title = String(req.query.title ?? '').trim().slice(0, 80);
  const download = req.query.download === '1' || req.query.download === 'true';

  if (!city || stops.length === 0) {
    res.status(400).type('text/plain; charset=utf-8').send('Podaj parametry ?city=...&stops=...');
    return;
  }

  const cityLabel = getCityLabel(city);
  const html = renderStandaloneHtmlBoard({
    title: title || `${cityLabel} — Tablica odjazdów`,
    city,
    cityLabel,
    stops,
    lines,
    maxMin,
    limit,
    refreshSec,
    pageSec,
    rowsPerPage,
    theme,
    scroll,
    apiBaseUrl: getBaseUrl(req),
  });

  if (download) {
    const safeSlug = `${city}-${stops[0]}`.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 60);
    res.setHeader('Content-Disposition', `attachment; filename="tablica-${safeSlug}.html"`);
  }
  res.setHeader('Cache-Control', 'no-store');
  res.type('text/html; charset=utf-8').send(html);
});

// Publiczny obraz klatki / animacji GIF dla zarejestrowanej tablicy (bez logowania, bez ujawniania IP/MAC/tokenu)
app.get('/api/view/:id/preview', allowReadOnlyCors, async (req, res) => {
  const id = sanitizeClientId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Nieprawidłowy identyfikator tablicy.' });
    return;
  }
  const client = getClient(id);
  if (!client) {
    res.status(404).json({ error: 'Nie znaleziono tablicy.' });
    return;
  }
  const c = client.config;
  const page = Math.max(0, Number.parseInt(String(req.query.page ?? '0'), 10) || 0);
  const forcePng = req.query.mode === 'png';
  try {
    const data = await getDepartures({
      city: c.city,
      stops: c.stops,
      lines: c.lines,
      maxMin: c.maxMin,
      limit: c.maxPages * 2,
    });
    const media = renderDepartureLedMedia(
      {
        departures: data.departures,
        width: c.width,
        height: c.height,
        page,
        brightness: c.brightness,
        maxPages: c.maxPages,
        scroll: c.scroll,
        frameMs: c.frameMs,
        colors: c,
      },
      forcePng ? 'png' : undefined,
    );
    setMediaHeaders(res, media);
    res.setHeader('X-Config-Version', String(c.updatedAt));
    res.setHeader('X-Page-Sec', String(c.pageSec));
    res.setHeader('X-Frame-Ms', String(c.frameMs));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(media.mimeType).send(media.data);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Nie udało się wygenerować podglądu tablicy.';
    res.status(502).json({ error: msg });
  }
});

// Publiczna wizualizacja LED konkretnej zarejestrowanej tablicy (bez logowania)
app.get('/view/:id', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const id = sanitizeClientId(req.params.id);
  if (!id) {
    res
      .status(400)
      .type('text/html; charset=utf-8')
      .send(renderLedViewErrorPage('Nieprawidłowy adres', 'Podany identyfikator tablicy jest nieprawidłowy.'));
    return;
  }
  const client = getClient(id);
  if (!client) {
    res
      .status(404)
      .type('text/html; charset=utf-8')
      .send(renderLedViewErrorPage('Nie znaleziono tablicy', 'Ta tablica nie istnieje lub została usunięta z panelu.'));
    return;
  }
  const c = client.config;
  const fixedPage =
    req.query.page !== undefined && req.query.page !== ''
      ? Math.max(0, Number.parseInt(String(req.query.page), 10) || 0)
      : null;
  const embed = req.query.embed === '1' || req.query.embed === 'true';
  const showGrid = req.query.grid !== '0' && req.query.grid !== 'false';
  const showMeta = req.query.meta !== '0' && req.query.meta !== 'false';

  const html = renderLedViewPage({
    title: client.name || client.id,
    subtitle: `${getCityLabel(c.city)} · ${c.width}×${c.height} px`,
    width: c.width,
    height: c.height,
    pageSec: c.pageSec,
    fixedPage,
    previewBaseUrl: `/api/view/${encodeURIComponent(client.id)}/preview`,
    embed,
    showGrid,
    showMeta,
    bgColor: c.bgColor,
  });
  res.type('text/html; charset=utf-8').send(html);
});

// Publiczna wizualizacja LED na podstawie parametrów URL (bez logowania)
app.get('/view', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const city = normalizeCity(String(req.query.city ?? 'pkp'));
  const stops = parseListParam(String(req.query.stops ?? ''), 12);
  if (!city || stops.length === 0) {
    res
      .status(400)
      .type('text/html; charset=utf-8')
      .send(
        renderLedViewErrorPage(
          'Brak parametrów tablicy',
          'Użyj adresu /view/<ID_TABLICY> albo podaj parametry ?city=...&stops=...',
        ),
      );
    return;
  }

  const params = new URLSearchParams();
  params.set('city', city);
  params.set('stops', stops.join(','));
  const passKeys = [
    'lines',
    'maxMin',
    'w',
    'h',
    'brightness',
    'maxPages',
    'scroll',
    'frameMs',
    'bgColor',
    'lineColor',
    'destColor',
    'carrierColor',
    'liveColor',
    'schedColor',
    'delayColor',
  ];
  for (const key of passKeys) {
    const val = req.query[key];
    if (typeof val === 'string' && val.trim() !== '') {
      params.set(key, val.trim());
    }
  }

  const width = Math.max(16, Math.min(128, Number.parseInt(String(req.query.w ?? '64'), 10) || 64));
  const height = Math.max(8, Math.min(32, Number.parseInt(String(req.query.h ?? '16'), 10) || 16));
  const pageSec = Math.max(3, Math.min(60, Number.parseInt(String(req.query.pageSec ?? '6'), 10) || 6));
  const fixedPage =
    req.query.page !== undefined && req.query.page !== ''
      ? Math.max(0, Number.parseInt(String(req.query.page), 10) || 0)
      : null;
  const embed = req.query.embed === '1' || req.query.embed === 'true';
  const showGrid = req.query.grid !== '0' && req.query.grid !== 'false';
  const showMeta = req.query.meta !== '0' && req.query.meta !== 'false';
  const title = String(req.query.title ?? '').trim().slice(0, 80) || `${getCityLabel(city)} — Tablica LED`;
  const bgColor = normalizeHexColor(req.query.bgColor, '#000000');

  const html = renderLedViewPage({
    title,
    subtitle: `${getCityLabel(city)} · ${width}×${height} px`,
    width,
    height,
    pageSec,
    fixedPage,
    previewBaseUrl: `/api/esp32/preview?${params.toString()}`,
    embed,
    showGrid,
    showMeta,
    bgColor,
  });
  res.type('text/html; charset=utf-8').send(html);
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist', 'index.html'));

  if (isProd) {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ipixel-depratures server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
