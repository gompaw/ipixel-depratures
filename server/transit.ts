export interface CityInfo {
  id: string;
  label: string;
  source: 'zbiorkom' | 'zbiorkom+lodz';
  defaultStopId?: string;
}

export interface StopItem {
  id: string;
  name: string;
  code: string;
  lines: string[];
  lat?: number;
  lon?: number;
}

export interface DepartureItem {
  line: string;
  dest: string;
  eta: string;
  etaMin: number;
  isLive: boolean;
  delaySec: number;
  stopId: string;
  color: string;
  platform?: string;
  agency?: string;
  isTrain?: boolean;
}

export interface DeparturesResponse {
  city: string;
  cityLabel: string;
  stops: string[];
  lines: string[];
  maxMin: number;
  updatedAt: number;
  updatedIso: string;
  count: number;
  departures: DepartureItem[];
  errors: string[];
}

export const CITIES: CityInfo[] = [
  { id: 'legnica', label: 'Legnica', source: 'zbiorkom', defaultStopId: 'dworcowa-pkp01-5zkwi' },
  { id: 'lodz', label: 'Łódź', source: 'zbiorkom+lodz', defaultStopId: 'piotrkowska-centrum0543-fjh8k' },
  { id: 'bielskoBiala', label: 'Bielsko-Biała', source: 'zbiorkom', defaultStopId: '3-maja-dworzec2-1lmae' },
  { id: 'pkp', label: 'Pociągi (PKP · cała Polska)', source: 'zbiorkom', defaultStopId: 'wroclaw-glowny-1c48j' },
  { id: 'warsaw', label: 'Warszawa', source: 'zbiorkom' },
  { id: 'krakow', label: 'Kraków', source: 'zbiorkom' },
  { id: 'wroclaw', label: 'Wrocław', source: 'zbiorkom' },
  { id: 'poznan', label: 'Poznań', source: 'zbiorkom' },
  { id: 'gdynia', label: 'Gdynia', source: 'zbiorkom' },
  { id: 'tricity', label: 'Trójmiasto', source: 'zbiorkom' },
  { id: 'lublin', label: 'Lublin', source: 'zbiorkom' },
  { id: 'kielce', label: 'Kielce', source: 'zbiorkom' },
  { id: 'bialystok', label: 'Białystok', source: 'zbiorkom' },
  { id: 'bydgoszcz', label: 'Bydgoszcz', source: 'zbiorkom' },
  { id: 'torun', label: 'Toruń', source: 'zbiorkom' },
  { id: 'szczecin', label: 'Szczecin', source: 'zbiorkom' },
  { id: 'rzeszow', label: 'Rzeszów', source: 'zbiorkom' },
  { id: 'olsztyn', label: 'Olsztyn', source: 'zbiorkom' },
  { id: 'opole', label: 'Opole', source: 'zbiorkom' },
  { id: 'radom', label: 'Radom', source: 'zbiorkom' },
  { id: 'czestochowa', label: 'Częstochowa', source: 'zbiorkom' },
  { id: 'gzm', label: 'Metropolia GZM', source: 'zbiorkom' },
  { id: 'elblag', label: 'Elbląg', source: 'zbiorkom' },
  { id: 'gorzow', label: 'Gorzów Wielkopolski', source: 'zbiorkom' },
  { id: 'kalisz', label: 'Kalisz', source: 'zbiorkom' },
  { id: 'konin', label: 'Konin', source: 'zbiorkom' },
  { id: 'koszalin', label: 'Koszalin', source: 'zbiorkom' },
  { id: 'krosno', label: 'Krosno', source: 'zbiorkom' },
  { id: 'kutno', label: 'Kutno', source: 'zbiorkom' },
  { id: 'leszno', label: 'Leszno', source: 'zbiorkom' },
  { id: 'mielec', label: 'Mielec', source: 'zbiorkom' },
  { id: 'oswiecim', label: 'Oświęcim', source: 'zbiorkom' },
  { id: 'pila', label: 'Piła', source: 'zbiorkom' },
  { id: 'plock', label: 'Płock', source: 'zbiorkom' },
  { id: 'przemysl', label: 'Przemyśl', source: 'zbiorkom' },
  { id: 'rybnik', label: 'Rybnik & Jastrzębie-Zdrój', source: 'zbiorkom' },
  { id: 'siedlce', label: 'Siedlce', source: 'zbiorkom' },
  { id: 'suwalki', label: 'Suwałki', source: 'zbiorkom' },
  { id: 'tarnow', label: 'Tarnów', source: 'zbiorkom' },
  { id: 'walbrzych', label: 'Wałbrzych', source: 'zbiorkom' },
  { id: 'zakopane', label: 'Zakopane', source: 'zbiorkom' },
  { id: 'zielonaGora', label: 'Zielona Góra', source: 'zbiorkom' },
  { id: 'zywiec', label: 'Żywiec', source: 'zbiorkom' },
];

const ZBIORKOM_CITY_MAP = new Map<string, CityInfo>(CITIES.map((c) => [c.id.toLowerCase(), c]));

const CITY_ALIASES: Record<string, string> = {
  leg: 'legnica',
  warszawa: 'warsaw',
  wawa: 'warsaw',
  waw: 'warsaw',
  'poznań': 'poznan',
  'wrocław': 'wroclaw',
  'kraków': 'krakow',
  'łódź': 'lodz',
  lodz: 'lodz',
  'bielsko-biała': 'bielskoBiala',
  'bielsko-biala': 'bielskoBiala',
  'bielsko biała': 'bielskoBiala',
  'bielsko biala': 'bielskoBiala',
  bielskobiala: 'bielskoBiala',
  bielsko: 'bielskoBiala',
  pkp: 'pkp',
  'pociągi': 'pkp',
  pociagi: 'pkp',
  kolej: 'pkp',
  train: 'pkp',
  trains: 'pkp',
  intercity: 'pkp',
  polregio: 'pkp',
  kd: 'pkp',
  ic: 'pkp',
  gdansk: 'tricity',
  'gdańsk': 'tricity',
  trojmiasto: 'tricity',
  'trójmiasto': 'tricity',
  'zielona góra': 'zielonaGora',
  'zielona gora': 'zielonaGora',
  'gorzów': 'gorzow',
  'białystok': 'bialystok',
  'toruń': 'torun',
  'rzeszów': 'rzeszow',
  'częstochowa': 'czestochowa',
  'elbląg': 'elblag',
  'płock': 'plock',
  'piła': 'pila',
  'przemyśl': 'przemysl',
  'suwałki': 'suwalki',
  'tarnów': 'tarnow',
  'wałbrzych': 'walbrzych',
  'oświęcim': 'oswiecim',
  'żywiec': 'zywiec',
};

const POLISH_CHAR_MAP: Record<string, string> = {
  ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z',
  Ą: 'A', Ć: 'C', Ę: 'E', Ł: 'L', Ń: 'N', Ó: 'O', Ś: 'S', Ź: 'Z', Ż: 'Z',
};

const SAFE_CITY_RE = /^[a-zA-Z0-9-]{2,40}$/;
const SAFE_STOP_ID_RE = /^[a-zA-Z0-9:_-]{1,120}$/;

const USER_AGENT = 'ipixel-depratures-Web/1.0';
const STOPS_CACHE_TTL_MS = 30 * 60 * 1000;
const DEPS_CACHE_TTL_MS = 10 * 1000;

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const stopsCache = new Map<string, CacheEntry<StopItem[]>>();
const depsCache = new Map<string, CacheEntry<DepartureItem[]>>();

export function stripPolish(text: string): string {
  return text.replace(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, (ch) => POLISH_CHAR_MAP[ch] ?? ch);
}

export function normalizeCity(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const low = trimmed.toLowerCase();
  if (CITY_ALIASES[low]) return CITY_ALIASES[low];
  const known = ZBIORKOM_CITY_MAP.get(low);
  if (known) return known.id;
  return SAFE_CITY_RE.test(trimmed) ? low : '';
}

export function getCityLabel(cityId: string): string {
  const known = ZBIORKOM_CITY_MAP.get(cityId.toLowerCase());
  return known ? known.label : cityId;
}

export function isZbiorkomCity(cityId: string): boolean {
  return ZBIORKOM_CITY_MAP.has(cityId.toLowerCase());
}

export function parseListParam(raw: string | undefined, maxItems = 12): string[] {
  if (!raw) return [];
  return raw
    .replace(/;/g, ',')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, maxItems);
}

export function sanitizeStopIds(ids: string[]): string[] {
  return ids.filter((id) => SAFE_STOP_ID_RE.test(id));
}

export function parseEtaMinutes(eta: string): number {
  const s = (eta || '').trim().toLowerCase();
  if (!s || s === '?' || s === '—' || s === '-') return 10_000;
  if (s.startsWith('<')) return 0;
  const digits = s.replace(/\D+/g, '');
  return digits ? Number.parseInt(digits, 10) : 10_000;
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(String(val ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function etaFromSeconds(secVal: number): string {
  const mins = Math.max(0, Math.floor(secVal / 60));
  return mins === 0 ? '<1m' : `${mins}m`;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function extractXmlAttr(tagAttrs: string, name: string): string {
  const re = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`);
  const m = re.exec(tagAttrs);
  return m ? decodeXmlEntities(m[1]).trim() : '';
}

async function fetchWithTimeout(url: string, accept = 'application/json', timeoutMs = 10_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: accept,
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function loadStops(rawCity: string): Promise<{ city: string; cityLabel: string; stops: StopItem[] }> {
  const city = normalizeCity(rawCity);
  if (!city) {
    throw new Error('Nieprawidłowa nazwa miasta.');
  }
  if (!isZbiorkomCity(city)) {
    throw new Error(`Miasto „${rawCity}” nie udostępnia publicznej listy przystanków. Wpisz ID przystanku ręcznie.`);
  }

  const cached = stopsCache.get(city);
  if (cached && cached.expiresAt > Date.now()) {
    return { city, cityLabel: getCityLabel(city), stops: cached.value };
  }

  const url = `https://api.zbiorkom.live/api6-open/${encodeURIComponent(city)}/stops`;
  const resp = await fetchWithTimeout(url, 'application/json', 15_000);
  if (!resp.ok) {
    throw new Error(`Błąd pobierania listy przystanków (${resp.status}).`);
  }
  const data = (await resp.json()) as { stops?: unknown[] };
  const rawStops = Array.isArray(data?.stops) ? data.stops : [];

  const result: StopItem[] = [];
  for (const s of rawStops) {
    if (!Array.isArray(s) || s.length < 3) continue;
    const id = String(s[0] ?? '').trim();
    const name = String(s[2] ?? '').trim();
    const code = String(s[3] ?? '').trim();
    if (!id || !name) continue;

    const coords = Array.isArray(s[4]) && s[4].length >= 2 ? s[4] : null;
    const lon = coords && typeof coords[0] === 'number' ? coords[0] : undefined;
    const lat = coords && typeof coords[1] === 'number' ? coords[1] : undefined;

    const lineSet = new Set<string>();
    if (Array.isArray(s[8])) {
      for (const ln of s[8]) {
        if (Array.isArray(ln) && ln.length > 0) {
          const val = String(ln[2] ?? ln[0] ?? '').trim();
          if (val) lineSet.add(val);
        } else if (ln && typeof ln === 'object') {
          const obj = ln as { name?: unknown; id?: unknown };
          const val = String(obj.name ?? obj.id ?? '').trim();
          if (val) lineSet.add(val);
        }
      }
    }

    const lines = Array.from(lineSet).sort((a, b) =>
      a.length !== b.length ? a.length - b.length : a.localeCompare(b, 'pl', { numeric: true }),
    );
    result.push({ id, name, code, lines, lat, lon });
  }

  result.sort((a, b) => {
    const cmp = a.name.localeCompare(b.name, 'pl');
    return cmp !== 0 ? cmp : a.code.localeCompare(b.code, 'pl', { numeric: true });
  });

  stopsCache.set(city, { expiresAt: Date.now() + STOPS_CACHE_TTL_MS, value: result });
  return { city, cityLabel: getCityLabel(city), stops: result };
}

async function fetchZbiorkomStop(city: string, stopId: string): Promise<DepartureItem[]> {
  const url = `https://api.zbiorkom.live/api6-open/${encodeURIComponent(city)}/stops/${encodeURIComponent(stopId)}`;
  const resp = await fetchWithTimeout(url, 'application/json', 10_000);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as { departures?: Array<Record<string, unknown>> };
  const nowMs = Date.now();
  const parsed: DepartureItem[] = [];

  for (const dep of Array.isArray(data?.departures) ? data.departures : []) {
    if (dep.isCancelled) continue;
    const trip = (dep.trip && typeof dep.trip === 'object' ? dep.trip : {}) as Record<string, unknown>;
    const route = (trip.route && typeof trip.route === 'object' ? trip.route : {}) as Record<string, unknown>;
    const line = String(route.name ?? route.id ?? '').trim();
    if (!line) continue;

    let dest = String(trip.headsign ?? '').trim();
    if (!dest && trip.destination && typeof trip.destination === 'object') {
      dest = String((trip.destination as Record<string, unknown>).name ?? '').trim();
    }

    const isLive = Boolean(dep.isRealtime);
    // api.zbiorkom.live zwraca opóźnienie w milisekundach!
    const delayMs = Number(dep.delay ?? 0) || 0;
    const delaySec = Math.round(delayMs / 1000);
    const schedMs = Number(dep.scheduledDeparture ?? 0);
    const color = typeof route.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(route.color) ? route.color : '#f59e0b';

    let eta = '?';
    let etaMin = 10_000;
    if (Number.isFinite(schedMs) && schedMs > 0) {
      const etaMs = schedMs + delayMs;
      if (etaMs < nowMs - 60_000) continue;
      etaMin = Math.max(0, Math.floor((etaMs - nowMs) / 60_000));
      eta = etaMin === 0 ? '<1m' : `${etaMin}m`;
    }

    const rawPlatform = dep.platform !== undefined && dep.platform !== null ? String(dep.platform).trim() : '';
    const rawAgency = route.agency !== undefined && route.agency !== null ? String(route.agency).trim() : '';
    const isTrain = city === 'pkp' || Number(route.type) === 2 || rawPlatform.length > 0;

    parsed.push({
      line,
      dest,
      eta,
      etaMin,
      isLive,
      delaySec,
      stopId,
      color,
      ...(rawPlatform ? { platform: rawPlatform } : {}),
      ...(isTrain && rawAgency ? { agency: rawAgency } : {}),
      ...(isTrain ? { isTrain: true } : {}),
    });
  }

  return parsed;
}

async function fetchLodzStop(stopId: string): Promise<DepartureItem[]> {
  const low = stopId.toLowerCase();
  if (!(/^\d+$/.test(stopId) || low.startsWith('num:') || low.startsWith('id:'))) {
    return fetchZbiorkomStop('lodz', stopId);
  }

  const param = low.startsWith('id:')
    ? `busStopId=${encodeURIComponent(stopId.slice(3))}`
    : low.startsWith('num:')
      ? `busStopNum=${encodeURIComponent(stopId.slice(4))}`
      : `busStopNum=${encodeURIComponent(stopId)}`;

  const url = `https://rozklady.lodz.pl/Home/GetTimetableReal?${param}`;
  const resp = await fetchWithTimeout(url, 'application/xml,text/xml,application/json', 10_000);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const text = (await resp.text()).trim();
  const parsed: DepartureItem[] = [];

  if (text.startsWith('<')) {
    const rBlockRe = /<R\b([^>]*)>([\s\S]*?)<\/R>/g;
    let rMatch: RegExpExecArray | null;
    while ((rMatch = rBlockRe.exec(text)) !== null) {
      const rAttrs = rMatch[1];
      const rBody = rMatch[2];
      const line = extractXmlAttr(rAttrs, 'nr');
      if (!line) continue;
      const dest = extractXmlAttr(rAttrs, 'dir');
      const sMatch = /<S\b([^>]*?)\/?>/.exec(rBody);
      if (!sMatch) continue;
      const sAttrs = sMatch[1];

      const secRaw = extractXmlAttr(sAttrs, 's');
      let eta = '?';
      let etaMin = 10_000;
      if (secRaw !== '') {
        const secVal = Number.parseInt(secRaw, 10);
        if (Number.isFinite(secVal)) {
          if (secVal < -60) continue;
          etaMin = Math.max(0, Math.floor(secVal / 60));
          eta = etaFromSeconds(secVal);
        } else {
          eta = extractXmlAttr(sAttrs, 't') || '?';
          etaMin = parseEtaMinutes(eta);
        }
      } else {
        eta = extractXmlAttr(sAttrs, 't') || '?';
        etaMin = parseEtaMinutes(eta);
      }

      const mAttr = extractXmlAttr(sAttrs, 'm');
      const nbAttr = extractXmlAttr(sAttrs, 'nb');
      const isLive = mAttr === '1' || mAttr === '2' || nbAttr !== '';
      const vt = extractXmlAttr(rAttrs, 'vt');
      const color = vt === 'T' ? '#d97706' : '#0284c7';

      parsed.push({ line, dest, eta, etaMin, isLive, delaySec: 0, stopId, color });
    }
    return parsed;
  }

  const data = JSON.parse(text) as unknown;
  const rows = Array.isArray(data)
    ? data
    : Array.isArray((data as Record<string, unknown>)?.departures)
      ? ((data as Record<string, unknown>).departures as Array<Record<string, unknown>>)
      : [];

  for (const r of rows) {
    const rec = r as Record<string, unknown>;
    const line = String(rec.line ?? rec.nr ?? '').trim();
    if (!line) continue;
    const dest = String(rec.direction ?? rec.dir ?? '').trim();
    const sec = rec.seconds ?? rec.s;
    let eta = '?';
    let etaMin = 10_000;
    if (typeof sec === 'number' && Number.isFinite(sec)) {
      if (sec < -60) continue;
      etaMin = Math.max(0, Math.floor(sec / 60));
      eta = etaFromSeconds(sec);
    } else {
      eta = String(rec.time ?? '?').trim();
      etaMin = parseEtaMinutes(eta);
    }
    parsed.push({ line, dest, eta, etaMin, isLive: Boolean(rec.isRealtime), delaySec: 0, stopId, color: '#0284c7' });
  }
  return parsed;
}

async function fetchKiedyPrzyjedzieStop(city: string, stopId: string): Promise<DepartureItem[]> {
  if (!SAFE_CITY_RE.test(city)) {
    throw new Error('Nieprawidłowa nazwa miasta.');
  }
  const url = `https://${encodeURIComponent(city)}.kiedyprzyjedzie.pl/api/departures/${encodeURIComponent(stopId)}`;
  const resp = await fetchWithTimeout(url, 'application/json', 8_000);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as { rows?: Array<Record<string, unknown>> };
  const nowSec = Math.floor(Date.now() / 1000);
  const parsed: DepartureItem[] = [];

  for (const r of Array.isArray(data?.rows) ? data.rows : []) {
    const line = String(r.line_name ?? r.line ?? '').trim();
    if (!line) continue;
    const dest = String(r.direction_name ?? r.direction ?? '').trim();
    const rawTime = r.time;
    const isLive = Boolean(r.realtime || r.isRealtime || r.live);
    const delaySec = Number(r.delay ?? 0) || 0;

    let eta = '?';
    let etaMin = 10_000;
    if (typeof rawTime === 'number' && Number.isFinite(rawTime)) {
      etaMin = rawTime > 1_000_000_000 ? Math.max(0, Math.floor((rawTime - nowSec) / 60)) : Math.max(0, Math.floor(rawTime / 60));
      eta = etaMin === 0 ? '<1m' : `${etaMin}m`;
    } else {
      eta = String(rawTime ?? '').trim() || '?';
      etaMin = parseEtaMinutes(eta);
    }
    parsed.push({ line, dest, eta, etaMin, isLive, delaySec, stopId, color: '#f59e0b' });
  }
  return parsed;
}

async function fetchSingleStopCached(city: string, stopId: string): Promise<DepartureItem[]> {
  const key = `${city}:${stopId}`;
  const cached = depsCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  let rows: DepartureItem[];
  if (city === 'lodz') {
    rows = await fetchLodzStop(stopId);
  } else if (isZbiorkomCity(city)) {
    rows = await fetchZbiorkomStop(city, stopId);
  } else {
    rows = await fetchKiedyPrzyjedzieStop(city, stopId);
  }

  depsCache.set(key, { expiresAt: Date.now() + DEPS_CACHE_TTL_MS, value: rows });
  return rows;
}

export async function getDepartures(options: {
  city: string;
  stops: string[];
  lines?: string[];
  maxMin?: number;
  limit?: number;
}): Promise<DeparturesResponse> {
  const city = normalizeCity(options.city);
  if (!city) {
    throw new Error('Nieprawidłowa nazwa miasta.');
  }

  const stopIds = sanitizeStopIds(options.stops);
  if (stopIds.length === 0) {
    throw new Error('Podaj co najmniej jeden poprawny identyfikator przystanku.');
  }

  const lineFilter = new Set((options.lines ?? []).map((l) => l.trim()).filter(Boolean));
  const maxMin = clampInt(options.maxMin, 60, 0, 240);
  const limit = clampInt(options.limit, 12, 1, 40);

  const merged: DepartureItem[] = [];
  const errors: string[] = [];

  const settled = await Promise.allSettled(stopIds.map((sid) => fetchSingleStopCached(city, sid)));
  settled.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      merged.push(...res.value);
    } else {
      const msg = res.reason instanceof Error ? res.reason.message : String(res.reason);
      errors.push(`${stopIds[idx]}: ${msg}`);
    }
  });

  const filtered = merged.filter((row) => {
    if (lineFilter.size > 0 && !lineFilter.has(row.line)) return false;
    if (maxMin > 0 && row.etaMin > maxMin) return false;
    return true;
  });

  filtered.sort((a, b) => a.etaMin - b.etaMin || a.line.localeCompare(b.line, 'pl', { numeric: true }));

  const seen = new Set<string>();
  const unique: DepartureItem[] = [];
  for (const row of filtered) {
    const key = `${row.line}|${row.dest}|${row.eta}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(row);
    if (unique.length >= limit) break;
  }

  if (errors.length > 0 && unique.length === 0 && merged.length === 0) {
    throw new Error(errors.slice(0, 3).join('; '));
  }

  const now = new Date();
  return {
    city,
    cityLabel: getCityLabel(city),
    stops: stopIds,
    lines: Array.from(lineFilter),
    maxMin,
    updatedAt: Math.floor(now.getTime() / 1000),
    updatedIso: now.toISOString(),
    count: unique.length,
    departures: unique,
    errors,
  };
}
