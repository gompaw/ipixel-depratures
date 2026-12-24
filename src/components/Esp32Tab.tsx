import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import type { CityInfo, StopItem } from '../types';

interface Esp32TabProps {
  authToken: string;
  envPassword: boolean;
  onUnauthorized: () => void;
  city: string;
  stopIds: string[];
  selectedLines: string[];
  maxMin: number;
  pageSec: number;
  hasStops: boolean;
}

type FirmwareLang = 'arduino' | 'micropython';

interface LedColors {
  bgColor: string;
  lineColor: string;
  destColor: string;
  carrierColor: string;
  liveColor: string;
  schedColor: string;
  delayColor: string;
}

interface ClientConfig extends LedColors {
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

interface ConnectedClient {
  id: string;
  name: string;
  kind: 'esp32' | 'python' | 'other';
  bleMac: string;
  bleName: string;
  ip: string;
  lastSeen: number;
  lastStatus: string;
  online: boolean;
  secondsAgo: number;
  config: ClientConfig;
}

const DEFAULT_COLORS: LedColors = {
  bgColor: '#000000',
  lineColor: '#FFAA00',
  destColor: '#FFFFFF',
  carrierColor: '#00D4FF',
  liveColor: '#00FF88',
  schedColor: '#FFCC44',
  delayColor: '#FF5555',
};

const MATRIX_SIZES = [
  { id: '32x16', label: '32×16', w: 32, h: 16 },
  { id: '64x16', label: '64×16', w: 64, h: 16 },
  { id: '96x16', label: '96×16', w: 96, h: 16 },
] as const;

const COLOR_FIELDS: { key: keyof LedColors; label: string }[] = [
  { key: 'lineColor', label: 'Linia / Peron' },
  { key: 'carrierColor', label: 'Przewoźnik' },
  { key: 'destColor', label: 'Kierunek' },
  { key: 'liveColor', label: 'Na żywo' },
  { key: 'schedColor', label: 'Rozkład' },
  { key: 'delayColor', label: 'Opóźnienie' },
  { key: 'bgColor', label: 'Tło' },
];

const BLE_SERVICE_UUID = '0000fa00-0000-1000-8000-00805f9b34fb';
const BLE_WRITE_UUID = '0000fa02-0000-1000-8000-00805f9b34fb';

function escapeQuoted(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, '');
}

function sanitizeMac(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^0-9A-F:]/g, '').slice(0, 17);
}

function sanitizeClientId(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 48);
}

function sanitizeDeviceName(raw: string): string {
  return raw.trim().replace(/[\r\n"]/g, '').slice(0, 32);
}

function buildArduinoSketch(opts: {
  baseUrl: string;
  clientId: string;
  mac: string;
  deviceName: string;
  deviceToken: string;
  fallbackPageSec: number;
}): string {
  const isHttps = opts.baseUrl.toLowerCase().startsWith('https://');
  const safeBase = escapeQuoted(opts.baseUrl.replace(/\/$/, ''));
  const safeId = escapeQuoted(opts.clientId || 'esp32-tablica-1');
  const macLower = escapeQuoted(opts.mac.toLowerCase());
  const safeName = escapeQuoted(opts.deviceName || 'LED_BLE');
  const safeToken = escapeQuoted(opts.deviceToken || 'WKLEJ_TOKEN_MOSTKA');
  const fallbackMs = Math.max(3, opts.fallbackPageSec) * 1000;

  return `// ipixel-depratures -> ESP32 Mostek Zarządzany przez API (${safeName})
// Płytka automatycznie rejestruje się w aplikacji webowej, skąd konfigurujesz
// miasto / pociągi PKP, przystanki, linie, kolory, prędkość scrolla i czas stron.
// Protokół: iPixel Color (PNG 0x0002 / GIF 0x0003, charakterystyka ${BLE_WRITE_UUID})

#include <WiFi.h>
${isHttps ? '#include <WiFiClientSecure.h>\n' : ''}#include <HTTPClient.h>
#include <BLEDevice.h>

const char* WIFI_SSID = "TWOJA_SIEC_WIFI";
const char* WIFI_PASS = "HASLO_WIFI";

const char* SERVER_BASE = "${safeBase}";
const char* BRIDGE_TOKEN = "${safeToken}";
const char* CLIENT_ID   = "${safeId}";
const char* CLIENT_NAME = "${safeName}";
const char* LED_MAC_ADDR = "${macLower}";
const size_t BLE_CHUNK_BYTES = 180;

static BLEUUID serviceUUID("${BLE_SERVICE_UUID}");
static BLEUUID writeCharUUID("${BLE_WRITE_UUID}");

BLEClient* bleClient = nullptr;
BLERemoteCharacteristic* writeChar = nullptr;

int currentPage = 0;
int pageCount = 1;
unsigned long pageIntervalMs = ${fallbackMs}UL;
unsigned long lastUpdateMs = 0;
String lastStatus = "Start";

String urlEncodeSimple(const String& s) {
  String out;
  for (size_t i = 0; i < s.length(); i++) {
    char c = s[i];
    if (isalnum((unsigned char)c) || c == '-' || c == '_' || c == '.' || c == ':') {
      out += c;
    } else if (c == ' ') {
      out += "%20";
    }
  }
  return out;
}

bool connectBle() {
  if (bleClient && bleClient->isConnected() && writeChar) return true;
  if (!bleClient) bleClient = BLEDevice::createClient();
  BLEAddress addr(LED_MAC_ADDR);
  if (!bleClient->connect(addr)) {
    lastStatus = "Blad BLE";
    return false;
  }
  BLERemoteService* service = bleClient->getService(serviceUUID);
  if (!service) { lastStatus = "Brak FA00"; bleClient->disconnect(); return false; }
  writeChar = service->getCharacteristic(writeCharUUID);
  if (!writeChar) { lastStatus = "Brak FA02"; bleClient->disconnect(); return false; }
  return true;
}

bool sendPacketChunks(const uint8_t* data, size_t len) {
  if (!connectBle()) return false;
  for (size_t offset = 0; offset < len; offset += BLE_CHUNK_BYTES) {
    size_t chunkLen = min(BLE_CHUNK_BYTES, len - offset);
    writeChar->writeValue((uint8_t*)(data + offset), chunkLen, false);
    delay(12);
  }
  return true;
}

void fetchAndDisplayPage(int page) {
  if (WiFi.status() != WL_CONNECTED) { WiFi.reconnect(); return; }

  String url = String(SERVER_BASE) + "/api/clients/" + String(CLIENT_ID) +
               "/packet?page=" + String(page) +
               "&kind=esp32&mac=" + urlEncodeSimple(LED_MAC_ADDR) +
               "&bleName=" + urlEncodeSimple(CLIENT_NAME) +
               "&status=" + urlEncodeSimple(lastStatus);

  HTTPClient http;
${isHttps ? `  WiFiClientSecure client;
  // Do szybkiego startu HTTPS. W stałej instalacji użyj client.setCACert(ROOT_CA)
  // albo lokalnego serwera HTTP (ipixel-depratures.py) w sieci domowej.
  client.setInsecure();
  if (!http.begin(client, url)) return;` : `  if (!http.begin(url)) return;`}

  http.addHeader("Authorization", String("Bearer ") + BRIDGE_TOKEN);
  const char* headers[] = { "X-Page-Count", "X-Page-Sec", "X-Format", "X-Frame-Count" };
  http.collectHeaders(headers, 4);
  http.setTimeout(10000);

  int code = http.GET();
  if (code == HTTP_CODE_OK) {
    String pcHdr = http.header("X-Page-Count");
    if (pcHdr.length() > 0) pageCount = max(1, pcHdr.toInt());
    String psHdr = http.header("X-Page-Sec");
    if (psHdr.length() > 0) pageIntervalMs = (unsigned long)max(3, min(60, psHdr.toInt())) * 1000UL;
    String fmtHdr = http.header("X-Format");
    int len = http.getSize();

    if (len > 15 && len < 24576) {
      uint8_t* buffer = (uint8_t*)malloc(len);
      if (buffer) {
        WiFiClient* stream = http.getStreamPtr();
        size_t readTotal = 0;
        unsigned long deadline = millis() + 8000;
        while (readTotal < (size_t)len && millis() < deadline) {
          int avail = stream->available();
          if (avail > 0) readTotal += stream->readBytes(buffer + readTotal, min((size_t)avail, (size_t)len - readTotal));
          else delay(5);
        }
        if (readTotal == (size_t)len && sendPacketChunks(buffer, readTotal)) {
          lastStatus = "OK " + String(page + 1) + "/" + String(pageCount) + " " + fmtHdr;
        }
        free(buffer);
      }
    }
  } else {
    lastStatus = "HTTP " + String(code);
  }
  http.end();
}

void setup() {
  Serial.begin(115200);
  BLEDevice::init("IPIXEL_DEPRATURES_LED");
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) delay(400);
}

void loop() {
  unsigned long now = millis();
  if (lastUpdateMs == 0 || now - lastUpdateMs >= pageIntervalMs) {
    lastUpdateMs = now;
    fetchAndDisplayPage(currentPage);
    currentPage = (currentPage + 1) % max(1, pageCount);
  }
  delay(100);
}
`;
}

function buildMicroPythonScript(opts: {
  baseUrl: string;
  clientId: string;
  mac: string;
  deviceName: string;
  deviceToken: string;
  fallbackPageSec: number;
}): string {
  const safeBase = escapeQuoted(opts.baseUrl.replace(/\/$/, ''));
  const safeId = escapeQuoted(opts.clientId || 'esp32-tablica-1');
  const macClean = opts.mac.replace(/[^0-9a-fA-F]/g, '').toLowerCase() || 'd43e4be80454';
  const safeName = escapeQuoted(opts.deviceName || 'LED_BLE');
  const safeToken = escapeQuoted(opts.deviceToken || 'WKLEJ_TOKEN_MOSTKA');
  const intervalSec = Math.max(3, opts.fallbackPageSec);

  return `# ipixel-depratures -> ESP32 (MicroPython) Mostek Zarządzany przez API (${safeName})
import network, time, urequests, ubluetooth
from micropython import const

WIFI_SSID = "TWOJA_SIEC_WIFI"
WIFI_PASS = "HASLO_WIFI"
SERVER_BASE = "${safeBase}"
BRIDGE_TOKEN = "${safeToken}"
CLIENT_ID = "${safeId}"
CLIENT_NAME = "${safeName}"
LED_MAC = bytes.fromhex("${macClean}")
PAGE_INTERVAL_S = ${intervalSec}
CHUNK_SIZE = 180

_IRQ_CONNECT = const(7)
_IRQ_DISCONNECT = const(8)
_IRQ_SVC = const(9)
_IRQ_SVC_DONE = const(10)
_IRQ_CHAR = const(11)
_IRQ_CHAR_DONE = const(12)
SERVICE_UUID = ubluetooth.UUID(0xFA00)
WRITE_UUID = ubluetooth.UUID(0xFA02)

class IPixelBleClient:
    def __init__(self):
        self.ble = ubluetooth.BLE()
        self.ble.active(True)
        self.ble.irq(self._irq)
        self.conn_handle = None
        self.svc_range = None
        self.write_handle = None
        self.ready = False

    def _irq(self, event, data):
        if event == _IRQ_CONNECT:
            self.conn_handle, _, _ = data
            self.ble.gattc_discover_services(self.conn_handle)
        elif event == _IRQ_DISCONNECT:
            self.conn_handle = self.write_handle = None
            self.ready = False
        elif event == _IRQ_SVC:
            _, s, e, uuid = data
            if uuid == SERVICE_UUID: self.svc_range = (s, e)
        elif event == _IRQ_SVC_DONE and self.svc_range and self.conn_handle is not None:
            self.ble.gattc_discover_characteristics(self.conn_handle, *self.svc_range)
        elif event == _IRQ_CHAR:
            _, _, vh, _, uuid = data
            if uuid == WRITE_UUID: self.write_handle = vh
        elif event == _IRQ_CHAR_DONE:
            self.ready = self.write_handle is not None

    def send_packet(self, payload):
        if not self.ready:
            self.ble.gap_connect(0, LED_MAC)
            t0 = time.time()
            while not self.ready and time.time() - t0 < 10:
                time.sleep_ms(100)
        if not self.ready: return False
        for i in range(0, len(payload), CHUNK_SIZE):
            self.ble.gattc_write(self.conn_handle, self.write_handle, payload[i:i+CHUNK_SIZE], 0)
            time.sleep_ms(15)
        return True

def main():
    wlan = network.WLAN(network.STA_IF)
    wlan.active(True)
    if not wlan.isconnected():
        wlan.connect(WIFI_SSID, WIFI_PASS)
        while not wlan.isconnected(): time.sleep_ms(300)
    led = IPixelBleClient()
    page, page_count, interval_s = 0, 1, PAGE_INTERVAL_S
    while True:
        try:
            r = urequests.get(
                f"{SERVER_BASE}/api/clients/{CLIENT_ID}/packet?page={page}&kind=esp32&bleName={CLIENT_NAME}",
                headers={"Authorization": "Bearer " + BRIDGE_TOKEN},
            )
            if r.status_code == 200:
                if hasattr(r, "headers"):
                    if r.headers.get("X-Page-Count"): page_count = max(1, int(r.headers["X-Page-Count"]))
                    if r.headers.get("X-Page-Sec"): interval_s = max(3, int(r.headers["X-Page-Sec"]))
                led.send_packet(r.content)
            r.close()
        except Exception as e:
            print("Błąd:", e)
        page = (page + 1) % max(1, page_count)
        time.sleep(interval_s)

main()
`;
}

export function Esp32Tab({
  authToken,
  envPassword,
  onUnauthorized,
  city,
  stopIds,
  selectedLines,
  maxMin,
  pageSec,
  hasStops,
}: Esp32TabProps) {
  const [cities, setCities] = useState<CityInfo[]>([]);
  const [clients, setClients] = useState<ConnectedClient[]>([]);
  const [clientsBusy, setClientsBusy] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');

  // Token mostka i zmiana hasła administratora
  const [deviceToken, setDeviceToken] = useState('');
  const [envDeviceToken, setEnvDeviceToken] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [tokenMessage, setTokenMessage] = useState('');
  const [showPwdForm, setShowPwdForm] = useState(false);
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [pwdMessage, setPwdMessage] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);

  // Stan edytora wybranej tablicy (albo nowej)
  const [selectedClientId, setSelectedClientId] = useState('esp32-salon');
  const [boardName, setBoardName] = useState('LED_BLE_4BE80454');
  const [mac, setMac] = useState('D4:3E:4B:E8:04:54');
  const [boardCity, setBoardCity] = useState(city);
  const [boardStopsText, setBoardStopsText] = useState(stopIds.join(','));
  const [boardLinesText, setBoardLinesText] = useState(selectedLines.join(','));
  const [boardMaxMin, setBoardMaxMin] = useState(maxMin);
  const [boardPageSec, setBoardPageSec] = useState(pageSec);
  const [sizeId, setSizeId] = useState<(typeof MATRIX_SIZES)[number]['id']>('64x16');
  const [brightness, setBrightness] = useState(90);
  const [maxPages, setMaxPages] = useState(4);
  const [slot, setSlot] = useState(0);
  const [scroll, setScroll] = useState(true);
  const [frameMs, setFrameMs] = useState(160);
  const [colors, setColors] = useState<LedColors>(DEFAULT_COLORS);
  const [page, setPage] = useState(0);

  // Wyszukiwarka przystanków / stacji PKP w edytorze tablicy
  const [stopQuery, setStopQuery] = useState('');
  const [stopResults, setStopResults] = useState<StopItem[]>([]);
  const [stopSearching, setStopSearching] = useState(false);

  const [firmwareLang, setFirmwareLang] = useState<FirmwareLang>('arduino');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [metaError, setMetaError] = useState('');
  const [meta, setMeta] = useState({
    pageCount: 1,
    pageIndex: 0,
    format: 'png' as 'png' | 'gif',
    frameCount: 1,
    durationMs: 0,
    mediaBytes: 0,
    packetBytes: 0,
  });

  const activeSize = MATRIX_SIZES.find((s) => s.id === sizeId) ?? MATRIX_SIZES[1];
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const safeClientId = sanitizeClientId(selectedClientId) || 'esp32-salon';
  const parsedStops = useMemo(
    () => boardStopsText.replace(/;/g, ',').split(',').map((s) => s.trim()).filter(Boolean),
    [boardStopsText],
  );
  const parsedLines = useMemo(
    () => boardLinesText.replace(/;/g, ',').split(',').map((s) => s.trim()).filter(Boolean),
    [boardLinesText],
  );

  useEffect(() => {
    fetch('/api/cities')
      .then((r) => r.json())
      .then((d: { cities?: CityInfo[] }) => {
        if (Array.isArray(d.cities)) setCities(d.cities);
      })
      .catch(() => {});
  }, []);

  const authHeaders = useMemo(
    () => ({ Authorization: `Bearer ${authToken}` }),
    [authToken],
  );

  const loadDeviceToken = useCallback(async () => {
    try {
      const r = await fetch('/api/auth/device-token', {
        cache: 'no-store',
        headers: authHeaders,
      });
      if (r.status === 401) {
        onUnauthorized();
        return;
      }
      if (!r.ok) return;
      const d = (await r.json()) as { deviceToken?: string; envDeviceToken?: boolean };
      if (typeof d.deviceToken === 'string') setDeviceToken(d.deviceToken);
      setEnvDeviceToken(Boolean(d.envDeviceToken));
    } catch {
      // ignore transient errors
    }
  }, [authHeaders, onUnauthorized]);

  const loadClients = useCallback(async () => {
    try {
      const r = await fetch('/api/clients', { cache: 'no-store', headers: authHeaders });
      if (r.status === 401) {
        onUnauthorized();
        return;
      }
      if (!r.ok) return;
      const d = (await r.json()) as { clients?: ConnectedClient[] };
      if (Array.isArray(d.clients)) setClients(d.clients);
    } catch {
      // ignore transient errors
    }
  }, [authHeaders, onUnauthorized]);

  useEffect(() => {
    loadDeviceToken();
    loadClients();
    const timer = window.setInterval(loadClients, 4000);
    return () => window.clearInterval(timer);
  }, [loadDeviceToken, loadClients]);

  const previewQuery = useMemo(() => {
    const q = new URLSearchParams({
      city: boardCity,
      stops: parsedStops.join(','),
      maxMin: String(boardMaxMin),
      page: String(page),
      w: String(activeSize.w),
      h: String(activeSize.h),
      brightness: String(brightness),
      maxPages: String(maxPages),
      slot: String(slot),
      scroll: scroll ? '1' : '0',
      frameMs: String(frameMs),
      bgColor: colors.bgColor,
      lineColor: colors.lineColor,
      destColor: colors.destColor,
      carrierColor: colors.carrierColor,
      liveColor: colors.liveColor,
      schedColor: colors.schedColor,
      delayColor: colors.delayColor,
    });
    if (parsedLines.length > 0) q.set('lines', parsedLines.join(','));
    return q;
  }, [
    boardCity,
    parsedStops,
    parsedLines,
    boardMaxMin,
    page,
    activeSize.w,
    activeSize.h,
    brightness,
    maxPages,
    slot,
    scroll,
    frameMs,
    colors,
  ]);

  const previewPath = `/api/esp32/preview?${previewQuery.toString()}`;
  const packetPath = `/api/esp32/packet?${previewQuery.toString()}`;
  const previewSrc = `${previewPath}&_t=${refreshTick}`;
  const managedPacketUrl = `${origin}/api/clients/${encodeURIComponent(safeClientId)}/packet`;
  const publicViewPath = `/view/${encodeURIComponent(safeClientId)}`;
  const publicViewUrl = `${origin}${publicViewPath}`;

  const loadPacketMeta = useCallback(async () => {
    if (parsedStops.length === 0) return;
    setLoadingMeta(true);
    setMetaError('');
    try {
      const resp = await fetch(packetPath, { cache: 'no-store' });
      if (!resp.ok) {
        const text = await resp.text();
        throw new Error(text || `HTTP ${resp.status}`);
      }
      const buf = await resp.arrayBuffer();
      const pageCount = Math.max(1, Number(resp.headers.get('X-Page-Count')) || 1);
      const pageIndex = Number(resp.headers.get('X-Page-Index')) || 0;
      const format = resp.headers.get('X-Format') === 'gif' ? 'gif' : 'png';
      const frameCount = Math.max(1, Number(resp.headers.get('X-Frame-Count')) || 1);
      const durationMs = Number(resp.headers.get('X-Duration-Ms')) || 0;
      const mediaBytes = Number(resp.headers.get('X-Media-Bytes')) || Math.max(0, buf.byteLength - 15);
      const packetBytes = Number(resp.headers.get('X-Packet-Bytes')) || buf.byteLength;
      setMeta({ pageCount, pageIndex, format, frameCount, durationMs, mediaBytes, packetBytes });
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : 'Nie udało się pobrać ramki.');
    } finally {
      setLoadingMeta(false);
    }
  }, [parsedStops.length, packetPath]);

  useEffect(() => {
    loadPacketMeta();
  }, [loadPacketMeta, refreshTick]);

  useEffect(() => {
    if (page >= meta.pageCount) setPage(0);
  }, [page, meta.pageCount]);

  function selectClient(cl: ConnectedClient) {
    setSelectedClientId(cl.id);
    setBoardName(cl.name);
    setMac(cl.bleMac || '');
    const c = cl.config;
    setBoardCity(c.city);
    setBoardStopsText(c.stops.join(','));
    setBoardLinesText(c.lines.join(','));
    setBoardMaxMin(c.maxMin);
    setBoardPageSec(c.pageSec);
    setMaxPages(c.maxPages);
    setBrightness(c.brightness);
    setSlot(c.slot);
    setScroll(c.scroll);
    setFrameMs(c.frameMs);
    const matchSize = MATRIX_SIZES.find((s) => s.w === c.width && s.h === c.height);
    if (matchSize) setSizeId(matchSize.id);
    setColors({
      bgColor: c.bgColor,
      lineColor: c.lineColor,
      destColor: c.destColor,
      carrierColor: c.carrierColor || DEFAULT_COLORS.carrierColor,
      liveColor: c.liveColor,
      schedColor: c.schedColor,
      delayColor: c.delayColor,
    });
    setPage(0);
    setSaveMessage(`Edytujesz tablicę „${cl.name}” (${cl.id}).`);
    window.setTimeout(() => setSaveMessage(''), 2500);
  }

  function importFromSidebar() {
    if (!hasStops) return;
    setBoardCity(city);
    setBoardStopsText(stopIds.join(','));
    setBoardLinesText(selectedLines.join(','));
    setBoardMaxMin(maxMin);
    setBoardPageSec(pageSec);
  }

  async function searchStopsForBoard() {
    setStopSearching(true);
    try {
      const q = new URLSearchParams({ city: boardCity, q: stopQuery, limit: '30' });
      const r = await fetch(`/api/stops?${q.toString()}`);
      if (!r.ok) return;
      const d = (await r.json()) as { stops?: StopItem[] };
      setStopResults(Array.isArray(d.stops) ? d.stops : []);
    } finally {
      setStopSearching(false);
    }
  }

  async function saveBoardConfig() {
    if (parsedStops.length === 0) {
      setSaveMessage('Podaj co najmniej jeden przystanek lub stację PKP.');
      return;
    }
    setClientsBusy(true);
    setSaveMessage('');
    try {
      const resp = await fetch(`/api/clients/${encodeURIComponent(safeClientId)}/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          name: boardName.trim() || safeClientId,
          bleMac: mac,
          bleName: boardName.trim() || safeClientId,
          config: {
            city: boardCity,
            stops: parsedStops,
            lines: parsedLines,
            maxMin: boardMaxMin,
            maxPages,
            width: activeSize.w,
            height: activeSize.h,
            brightness,
            slot,
            scroll,
            frameMs,
            pageSec: boardPageSec,
            ...colors,
          },
        }),
      });
      if (resp.status === 401) {
        onUnauthorized();
        return;
      }
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      await loadClients();
      setSaveMessage(`Zapisano ustawienia dla tablicy „${safeClientId}”. Mostek pobierze je przy kolejnej zmianie strony.`);
      window.setTimeout(() => setSaveMessage(''), 4000);
    } catch {
      setSaveMessage('Nie udało się zapisać ustawień tablicy.');
    } finally {
      setClientsBusy(false);
    }
  }

  async function removeClient(id: string) {
    setClientsBusy(true);
    try {
      const resp = await fetch(`/api/clients/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (resp.status === 401) {
        onUnauthorized();
        return;
      }
      await loadClients();
    } finally {
      setClientsBusy(false);
    }
  }

  async function rotateBridgeToken() {
    setTokenBusy(true);
    setTokenMessage('');
    try {
      const resp = await fetch('/api/auth/device-token/rotate', {
        method: 'POST',
        headers: authHeaders,
      });
      if (resp.status === 401) {
        onUnauthorized();
        return;
      }
      const d = (await resp.json().catch(() => ({}))) as { deviceToken?: string; error?: string };
      if (!resp.ok || !d.deviceToken) {
        setTokenMessage(d.error || 'Nie udało się zmienić tokenu.');
        return;
      }
      setDeviceToken(d.deviceToken);
      setShowToken(true);
      setTokenMessage('Wygenerowano nowy token mostka — zaktualizuj go w mostku PC i ESP32.');
    } finally {
      setTokenBusy(false);
    }
  }

  async function submitPasswordChange() {
    setPwdMessage('');
    if (newPwd.length < 8) {
      setPwdMessage('Nowe hasło musi mieć co najmniej 8 znaków.');
      return;
    }
    setPwdBusy(true);
    try {
      const resp = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ currentPassword: currentPwd, newPassword: newPwd }),
      });
      const d = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) {
        setPwdMessage(d.error || `Błąd zmiany hasła (HTTP ${resp.status}).`);
        return;
      }
      setCurrentPwd('');
      setNewPwd('');
      setShowPwdForm(false);
      setPwdMessage('Hasło administratora zostało zmienione.');
      window.setTimeout(() => setPwdMessage(''), 4000);
    } finally {
      setPwdBusy(false);
    }
  }

  const firmwareCode = useMemo(() => {
    const opts = {
      baseUrl: origin,
      clientId: safeClientId,
      mac: sanitizeMac(mac) || 'D4:3E:4B:E8:04:54',
      deviceName: sanitizeDeviceName(boardName) || 'LED_BLE_4BE80454',
      deviceToken: showToken ? deviceToken : '',
      fallbackPageSec: boardPageSec,
    };
    return firmwareLang === 'arduino' ? buildArduinoSketch(opts) : buildMicroPythonScript(opts);
  }, [firmwareLang, origin, safeClientId, mac, boardName, showToken, deviceToken, boardPageSec]);

  async function copy(key: string, value: string) {
    if (!value) return;
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.setAttribute('readonly', '');
        ta.className = 'fixed -top-96 left-0 opacity-0';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, value.length);
        copied = document.execCommand('copy');
        ta.remove();
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } else {
      setCopiedKey(null);
      if (key === 'bridgeToken') {
        setShowToken(true);
        setTokenMessage('Przeglądarka zablokowała schowek — kliknij „Pokaż” i skopiuj token ręcznie (Ctrl+C).');
      }
    }
  }

  function downloadFirmware() {
    const filename = firmwareLang === 'arduino' ? 'ipixel-depratures-esp32.ino' : 'ipixel-depratures-esp32.py';
    const blob = new Blob([firmwareCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <section className="rounded-xl bg-white border border-slate-200 p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-amber-600" />
              Token dostępu dla mostka BLE i ESP32
            </h2>
            <p className="text-xs text-slate-500">
              Wklej ten token w polu <strong>Token mostka</strong> w programie Windows lub w szkicu ESP32 (nagłówek <code className="font-mono">Authorization: Bearer</code>). Nie daje on dostępu do panelu administratora.
            </p>
          </div>
          {!envPassword && (
            <button
              type="button"
              onClick={() => {
                setShowPwdForm((v) => !v);
                setPwdMessage('');
              }}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              {showPwdForm ? 'Anuluj zmianę hasła' : 'Zmień hasło panelu'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <code
            className={`flex-1 min-w-[200px] px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 border border-slate-200 text-slate-900 truncate ${
              showToken ? 'select-all' : ''
            }`}
          >
            {deviceToken ? (showToken ? deviceToken : '•'.repeat(Math.min(28, deviceToken.length))) : 'Ładowanie…'}
          </code>
          <button
            type="button"
            onClick={() => setShowToken((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showToken ? 'Ukryj' : 'Pokaż'}
          </button>
          <button
            type="button"
            onClick={() => copy('bridgeToken', deviceToken)}
            disabled={!deviceToken}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            {copiedKey === 'bridgeToken' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedKey === 'bridgeToken' ? 'Skopiowano' : 'Kopiuj token'}
          </button>
          {!envDeviceToken && (
            <button
              type="button"
              onClick={rotateBridgeToken}
              disabled={tokenBusy}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              Wygeneruj nowy
            </button>
          )}
        </div>

        {(tokenMessage || envDeviceToken) && (
          <p className="text-xs text-slate-600">
            {tokenMessage || 'Token jest ustawiony przez zmienną środowiskową BRIDGE_TOKEN.'}
          </p>
        )}

        {showPwdForm && !envPassword && (
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-end gap-3">
            <label className="space-y-1">
              <span className="block text-xs font-medium text-slate-600">Obecne hasło</span>
              <input
                type="password"
                value={currentPwd}
                onChange={(e) => setCurrentPwd(e.target.value)}
                autoComplete="current-password"
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs font-medium text-slate-600">Nowe hasło (min. 8 znaków)</span>
              <input
                type="password"
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                autoComplete="new-password"
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
              />
            </label>
            <button
              type="button"
              onClick={submitPasswordChange}
              disabled={pwdBusy}
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              {pwdBusy ? 'Zapisuję…' : 'Zapisz hasło'}
            </button>
          </div>
        )}
        {pwdMessage && <p className="text-xs font-medium text-slate-700">{pwdMessage}</p>}
      </section>

      <section className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Zarejestrowane tablice LED (mostek PC i ESP32)</h2>
            <p className="text-xs text-slate-500 mt-1">
              Mostek na Windows (<code className="font-mono">ipixel-depratures-bridge.py</code>) tylko skanuje dostępne tablice BLE i rejestruje je tutaj automatycznie — całą konfigurację każdej tablicy ustawiasz poniżej w aplikacji webowej. W polu URL mostka wpisz adres opublikowanej aplikacji lub własnego serwera (adres podglądu edytora wymaga logowania).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href="/api/download/bridge"
              download="ipixel-depratures-bridge.py"
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Mostek BLE na Windows (.py)
            </a>
            <a
              href="/api/download/python"
              download="ipixel-depratures.py"
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Serwer lokalny (.py)
            </a>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pl-3 pr-2 font-medium">Tablica</th>
                <th className="py-2 px-2 font-medium">Mostek</th>
                <th className="py-2 px-2 font-medium">Status</th>
                <th className="py-2 px-2 font-medium">Przypisany przystanek / PKP</th>
                <th className="py-2 px-2 font-medium">Scroll / Strona</th>
                <th className="py-2 pl-2 pr-3 font-medium text-right">Akcje</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {clients.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-5 px-3 text-center text-slate-500">
                    Brak wykrytych tablic. Uruchom <strong>Mostek BLE na Windows (.py)</strong> lub wgraj program na ESP32 — tablice pojawią się tutaj automatycznie.
                  </td>
                </tr>
              ) : (
                clients.map((cl) => {
                  const selected = cl.id === safeClientId;
                  return (
                    <tr key={cl.id} className={selected ? 'bg-amber-50/70' : 'hover:bg-slate-50'}>
                      <td className="py-2 pl-3 pr-2">
                        <div className="font-medium text-slate-900">{cl.name}</div>
                        <div className="font-mono text-[11px] text-slate-500">{cl.bleMac || cl.id}</div>
                      </td>
                      <td className="py-2 px-2 uppercase font-mono text-[11px] text-slate-600">{cl.kind}</td>
                      <td className={`py-2 px-2 font-medium ${cl.online ? 'text-emerald-700' : 'text-slate-400'}`}>
                        {cl.online ? 'Online' : 'Offline'}
                        {cl.lastStatus && <span className="block font-normal text-[11px] text-slate-500">{cl.lastStatus}</span>}
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] text-slate-700">
                        {cl.config.city} · {cl.config.stops.join(', ')}
                      </td>
                      <td className="py-2 px-2 font-mono tabular-nums text-[11px] text-slate-600 whitespace-nowrap">
                        {cl.config.scroll ? `${cl.config.frameMs} ms` : 'statyczny'} · {cl.config.pageSec} s
                      </td>
                      <td className="py-2 pl-2 pr-3 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => selectClient(cl)}
                          className="text-amber-700 hover:underline font-medium cursor-pointer"
                        >
                          Konfiguruj
                        </button>
                        <button
                          type="button"
                          onClick={() => removeClient(cl.id)}
                          disabled={clientsBusy}
                          className="inline-flex align-middle p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          aria-label={`Usuń ${cl.id}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl bg-white border border-slate-200 p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Konfiguracja tablicy: <span className="font-mono text-amber-700">{boardName || safeClientId}</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Wszystkie ustawienia poniższej sekcji zapisują się indywidualnie dla ID <code className="font-mono">{safeClientId}</code>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={importFromSidebar}
              disabled={!hasStops}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              Skopiuj z panelu bocznego
            </button>
            <button
              type="button"
              onClick={saveBoardConfig}
              disabled={clientsBusy}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              Zapisz ustawienia tablicy
            </button>
          </div>
        </div>

        {saveMessage && <div className="text-xs font-medium text-emerald-700">{saveMessage}</div>}

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
          <span className="font-mono font-medium text-slate-900">Aplikacja webowa</span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="font-mono">/api/clients/{safeClientId}/packet</span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>Mostek PC / ESP32</span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="font-mono text-slate-900">{mac || 'BLE 0000fa02'}</span>
        </div>

        <div className="rounded-xl bg-[#07090d] border border-slate-800 p-5 flex flex-col items-center gap-4">
          <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span className="tabular-nums">
              Podgląd tej tablicy · {activeSize.w}×{activeSize.h} px · Strona {meta.pageIndex + 1}/{meta.pageCount}
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono tabular-nums text-slate-300">
                {meta.format.toUpperCase()} · {meta.frameCount} kl.
                {meta.format === 'gif' && meta.durationMs > 0 ? ` (~${(meta.durationMs / 1000).toFixed(1)} s)` : ''} ·{' '}
                {meta.mediaBytes} B · Pakiet BLE: {meta.packetBytes} B
              </span>
              <a
                href={publicViewPath}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 text-slate-200 hover:bg-slate-800 whitespace-nowrap"
              >
                <ExternalLink className="w-3 h-3" />
                Podgląd bez logowania
              </a>
              <button
                type="button"
                onClick={() => copy('publicViewUrl', publicViewUrl)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'publicViewUrl' ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                {copiedKey === 'publicViewUrl' ? 'Skopiowano' : 'Kopiuj link'}
              </button>
            </div>
          </div>

          <div className="w-full overflow-x-auto flex justify-center py-2">
            {parsedStops.length > 0 ? (
              <img
                src={previewSrc}
                alt="Podgląd klatki lub animacji GIF dla wybranej tablicy"
                width={activeSize.w * 8}
                height={activeSize.h * 8}
                className="border border-slate-800 bg-black [image-rendering:pixelated] max-w-full h-auto"
              />
            ) : (
              <div className="text-xs text-slate-400 py-8">Wybierz przystanek lub stację PKP poniżej, aby zobaczyć podgląd.</div>
            )}
          </div>

          {metaError && (
            <div className="w-full rounded-lg bg-red-950/70 border border-red-900 text-red-200 px-3 py-2 text-xs">
              {metaError}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={meta.pageCount <= 1}
              onClick={() => setPage((p) => (p - 1 + meta.pageCount) % meta.pageCount)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Poprzednia
            </button>
            <button
              type="button"
              onClick={() => setRefreshTick((t) => t + 1)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingMeta ? 'animate-spin' : ''}`} />
              Odśwież
            </button>
            <button
              type="button"
              disabled={meta.pageCount <= 1}
              onClick={() => setPage((p) => (p + 1) % meta.pageCount)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              Następna
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600">ID tablicy</span>
            <input
              type="text"
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(sanitizeClientId(e.target.value))}
              className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600">Nazwa przyjazna</span>
            <input
              type="text"
              value={boardName}
              onChange={(e) => setBoardName(e.target.value)}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600">Adres MAC BLE</span>
            <input
              type="text"
              value={mac}
              onChange={(e) => setMac(sanitizeMac(e.target.value))}
              placeholder="D4:3E:4B:E8:04:54"
              className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600">Miasto lub Pociągi PKP</span>
            <select
              value={boardCity}
              onChange={(e) => setBoardCity(e.target.value)}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white focus:border-amber-500 focus:outline-none"
            >
              {cities.length === 0 ? (
                <>
                  <option value="bielskoBiala">Bielsko-Biała</option>
                  <option value="lodz">Łódź</option>
                  <option value="legnica">Legnica</option>
                  <option value="pkp">Pociągi (PKP · cała Polska)</option>
                </>
              ) : (
                cities.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600">ID przystanków / stacji (po przecinku)</span>
            <input
              type="text"
              value={boardStopsText}
              onChange={(e) => setBoardStopsText(e.target.value)}
              placeholder="np. wroclaw-glowny-1c48j lub id:543"
              className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600">Filtr linii / pociągów (puste = wszystkie)</span>
            <input
              type="text"
              value={boardLinesText}
              onChange={(e) => setBoardLinesText(e.target.value)}
              placeholder="np. IC,KD,D1 lub 2,11"
              className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="space-y-2">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={stopQuery}
                onChange={(e) => setStopQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') searchStopsForBoard();
                }}
                placeholder="Wyszukaj przystanek lub stację PKP dla tej tablicy…"
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={searchStopsForBoard}
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {stopSearching ? 'Szukam…' : 'Szukaj'}
            </button>
          </div>
          {stopResults.length > 0 && (
            <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {stopResults.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 px-3 py-1.5 text-xs hover:bg-slate-50">
                  <div className="min-w-0">
                    <span className="font-medium text-slate-900">{s.name}</span>{' '}
                    <span className="font-mono text-[11px] text-slate-500">{s.id}</span>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setBoardStopsText(s.id)}
                      className="text-amber-700 hover:underline cursor-pointer"
                    >
                      Ustaw
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBoardStopsText((prev) =>
                          prev.split(',').map((x) => x.trim()).includes(s.id)
                            ? prev
                            : prev.trim()
                              ? `${prev.trim()},${s.id}`
                              : s.id,
                        )
                      }
                      className="text-slate-600 hover:underline cursor-pointer"
                    >
                      + Dodaj
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
          <div className="space-y-1">
            <span className="block text-xs font-medium text-slate-600">Matryca</span>
            <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
              {MATRIX_SIZES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSizeId(s.id)}
                  className={`flex-1 py-1 text-[11px] font-mono font-medium rounded-md cursor-pointer ${
                    sizeId === s.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600">Czas zmiany tablic (s)</span>
            <input
              type="number"
              min={3}
              max={60}
              value={boardPageSec}
              onChange={(e) => setBoardPageSec(Math.max(3, Math.min(60, Number(e.target.value) || 6)))}
              className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600">Max minut / Max stron</span>
            <div className="flex gap-1.5">
              <input
                type="number"
                min={0}
                max={240}
                value={boardMaxMin}
                onChange={(e) => setBoardMaxMin(Math.max(0, Math.min(240, Number(e.target.value) || 0)))}
                className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
              />
              <input
                type="number"
                min={1}
                max={8}
                value={maxPages}
                onChange={(e) => setMaxPages(Math.max(1, Math.min(8, Number(e.target.value) || 4)))}
                className="w-14 px-2 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600">
              Jasność: <span className="font-mono tabular-nums">{brightness}%</span> · Slot {slot}
            </span>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={15}
                max={100}
                step={5}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                className="flex-1 accent-amber-600"
              />
              <select
                value={slot}
                onChange={(e) => setSlot(Number(e.target.value) === 1 ? 1 : 0)}
                className="px-1.5 py-1 text-xs font-mono rounded border border-slate-200 bg-white"
              >
                <option value={0}>0</option>
                <option value={1}>1</option>
              </select>
            </div>
          </label>
        </div>

        <div className="space-y-2.5 pt-2 border-t border-slate-100">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Kolory tekstu na tablicy LED</span>
            <button
              type="button"
              onClick={() => setColors(DEFAULT_COLORS)}
              className="text-xs text-amber-700 hover:underline cursor-pointer"
            >
              Przywróć domyślne
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {COLOR_FIELDS.map((f) => (
              <label key={f.key} className="flex items-center gap-2 border border-slate-200 rounded-lg px-2.5 py-1.5 cursor-pointer hover:bg-slate-50">
                <input
                  type="color"
                  value={colors[f.key]}
                  onChange={(e) => setColors((prev) => ({ ...prev, [f.key]: e.target.value.toUpperCase() }))}
                  className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-700 truncate">{f.label}</div>
                  <div className="text-[10px] font-mono text-slate-400">{colors[f.key]}</div>
                </div>
              </label>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 text-xs text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={scroll}
              onChange={(e) => setScroll(e.target.checked)}
              className="accent-amber-600"
            />
            Przewijaj długie kierunki (animowany GIF)
          </label>
          <label className="inline-flex items-center gap-2">
            <span className="text-slate-600">Prędkość przewijania:</span>
            <input
              type="range"
              min={60}
              max={360}
              step={20}
              disabled={!scroll}
              value={frameMs}
              onChange={(e) => setFrameMs(Number(e.target.value))}
              className="w-32 accent-amber-600 disabled:opacity-40"
            />
            <span className="font-mono tabular-nums w-12 text-right">{frameMs} ms</span>
          </label>
        </div>

        <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
          <span className="text-[11px] font-medium text-slate-500 w-28 shrink-0">Endpoint tablicy</span>
          <code className="text-xs font-mono text-slate-800 truncate flex-1">{managedPacketUrl}</code>
          <button
            type="button"
            onClick={() => copy('managed', managedPacketUrl)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md text-slate-700 hover:bg-slate-200/70 cursor-pointer shrink-0"
          >
            {copiedKey === 'managed' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedKey === 'managed' ? 'Skopiowano' : 'Kopiuj'}
          </button>
        </div>
      </section>

      <section className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <h3 className="text-sm font-semibold text-slate-900">Program na ESP32 (alternatywny mostek zamiast PC)</h3>
            <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setFirmwareLang('arduino')}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  firmwareLang === 'arduino' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Arduino C++ (.ino)
              </button>
              <button
                type="button"
                onClick={() => setFirmwareLang('micropython')}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  firmwareLang === 'micropython' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                MicroPython (.py)
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => copy('code', firmwareCode)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {copiedKey === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'code' ? 'Skopiowano kod' : 'Kopiuj kod'}
            </button>
            <button
              type="button"
              onClick={downloadFirmware}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Pobierz {firmwareLang === 'arduino' ? '.ino' : '.py'}
            </button>
          </div>
        </div>

        <pre className="rounded-lg bg-[#0d1117] text-slate-100 p-4 text-xs font-mono overflow-x-auto max-h-[420px] leading-relaxed">
          {firmwareCode}
        </pre>
      </section>
    </div>
  );
}
