import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookmarkPlus, Download, LogOut, RefreshCw, Search, Trash2 } from 'lucide-react';
import { LedMatrixPreview } from './components/LedMatrixPreview';
import { HtmlBoardTab } from './components/HtmlBoardTab';
import { BleApiTab } from './components/BleApiTab';
import { Esp32Tab } from './components/Esp32Tab';
import { AuthGate } from './components/AuthGate';
import { getTransitDisplayParts } from './lib/transitDisplay';
import type {
  ActiveTab,
  BoardPreset,
  BoardTheme,
  CityInfo,
  DeparturesResponse,
  StopItem,
} from './types';

const PRESETS_KEY = 'ipixel-depratures_presets_v1';
const LEGACY_PRESETS_KEY = 'tablica_mpk_presets_v1';

const DEFAULT_PRESETS: BoardPreset[] = [
  {
    id: 'legnica-pkp',
    name: 'Legnica · Dworcowa PKP',
    city: 'legnica',
    stopIds: ['dworcowa-pkp01-5zkwi'],
    lines: [],
    maxMin: 45,
    limit: 8,
    title: 'Legnica — Dworcowa PKP',
    theme: 'led',
    refreshSec: 25,
    pageSec: 6,
    rowsPerPage: 0,
    scroll: true,
  },
  {
    id: 'bielsko-dworzec',
    name: 'Bielsko-Biała · 3 Maja Dworzec',
    city: 'bielskoBiala',
    stopIds: ['3-maja-dworzec2-1lmae'],
    lines: [],
    maxMin: 45,
    limit: 8,
    title: 'Bielsko-Biała — 3 Maja Dworzec',
    theme: 'led',
    refreshSec: 25,
    pageSec: 6,
    rowsPerPage: 0,
    scroll: true,
  },
  {
    id: 'lodz-centrum',
    name: 'Łódź · Piotrkowska Centrum (id:543)',
    city: 'lodz',
    stopIds: ['id:543'],
    lines: [],
    maxMin: 60,
    limit: 8,
    title: 'Łódź — Piotrkowska Centrum',
    theme: 'amber',
    refreshSec: 25,
    pageSec: 6,
    rowsPerPage: 0,
    scroll: true,
  },
  {
    id: 'pkp-wroclaw',
    name: 'PKP · Wrocław Główny',
    city: 'pkp',
    stopIds: ['wroclaw-glowny-1c48j'],
    lines: [],
    maxMin: 90,
    limit: 8,
    title: 'PKP — Wrocław Główny',
    theme: 'dark',
    refreshSec: 30,
    pageSec: 7,
    rowsPerPage: 0,
    scroll: true,
  },
];

function loadSavedPresets(): BoardPreset[] {
  try {
    const raw =
      window.localStorage.getItem(PRESETS_KEY) ?? window.localStorage.getItem(LEGACY_PRESETS_KEY);
    if (!raw) return DEFAULT_PRESETS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_PRESETS;
  } catch {
    return DEFAULT_PRESETS;
  }
}

interface DashboardAppProps {
  authToken: string;
  envPassword: boolean;
  onLogout: () => void;
  onUnauthorized: () => void;
}

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [envPassword, setEnvPassword] = useState(false);
  const [authToken, setAuthToken] = useState('');

  const checkAuthStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/auth/status', { cache: 'no-store' });
      const data = (await resp.json()) as { needsSetup?: boolean; envPassword?: boolean };
      setNeedsSetup(Boolean(data.needsSetup));
      setEnvPassword(Boolean(data.envPassword));
    } catch {
      // keep existing state on transient failure
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  async function handleLogout() {
    const tokenToRevoke = authToken;
    setAuthToken('');
    try {
      if (tokenToRevoke) {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenToRevoke}` },
        });
      }
    } catch {
      // ignore network errors on logout
    }
    checkAuthStatus();
  }

  function handleUnauthorized() {
    setAuthToken('');
    checkAuthStatus();
  }

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F4F5F7] text-slate-600 flex items-center justify-center text-sm">
        Ładowanie panelu…
      </div>
    );
  }

  if (!authToken) {
    return (
      <AuthGate
        needsSetup={needsSetup}
        onAuthenticated={(token, isEnv) => {
          setNeedsSetup(false);
          setEnvPassword(isEnv);
          setAuthToken(token);
        }}
      />
    );
  }

  return (
    <DashboardApp
      authToken={authToken}
      envPassword={envPassword}
      onLogout={handleLogout}
      onUnauthorized={handleUnauthorized}
    />
  );
}

function DashboardApp({ authToken, envPassword, onLogout, onUnauthorized }: DashboardAppProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>('config');

  const [cities, setCities] = useState<CityInfo[]>([]);
  const [city, setCity] = useState('bielskoBiala');
  const [stopQuery, setStopQuery] = useState('');
  const [stops, setStops] = useState<StopItem[]>([]);
  const [stopsTotal, setStopsTotal] = useState(0);
  const [stopsLoading, setStopsLoading] = useState(false);
  const [stopsError, setStopsError] = useState('');

  const [selectedStopIds, setSelectedStopIds] = useState<string[]>(['3-maja-dworzec2-1lmae']);
  const [manualStopInput, setManualStopInput] = useState('3-maja-dworzec2-1lmae');
  const [selectedLines, setSelectedLines] = useState<string[]>([]);

  const [maxMin, setMaxMin] = useState(45);
  const [limit, setLimit] = useState(8);
  const [refreshSec, setRefreshSec] = useState(25);
  const [pageSec, setPageSec] = useState(6);
  const [rowsPerPage, setRowsPerPage] = useState(0);
  const [scroll, setScroll] = useState(true);
  const [theme, setTheme] = useState<BoardTheme>('led');
  const [title, setTitle] = useState('Bielsko-Biała — 3 Maja Dworzec');

  const [depData, setDepData] = useState<DeparturesResponse | null>(null);
  const [depsLoading, setDepsLoading] = useState(false);
  const [depsError, setDepsError] = useState('');

  const [presets, setPresets] = useState<BoardPreset[]>(loadSavedPresets);
  const [presetName, setPresetName] = useState('');

  useEffect(() => {
    fetch('/api/cities')
      .then((r) => r.json())
      .then((d: { cities?: CityInfo[] }) => {
        if (Array.isArray(d.cities)) setCities(d.cities);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setStopsLoading(true);
      setStopsError('');
      const params = new URLSearchParams({ city, q: stopQuery, limit: '150' });
      fetch(`/api/stops?${params.toString()}`, { signal: controller.signal })
        .then(async (r) => {
          const json = await r.json();
          if (!r.ok) throw new Error(json.error || `HTTP ${r.status}`);
          return json as { stops: StopItem[]; total: number };
        })
        .then((d) => {
          setStops(d.stops);
          setStopsTotal(d.total);
        })
        .catch((err) => {
          if (err?.name === 'AbortError') return;
          setStops([]);
          setStopsTotal(0);
          setStopsError(err instanceof Error ? err.message : 'Nie udało się wczytać przystanków.');
        })
        .finally(() => setStopsLoading(false));
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [city, stopQuery]);

  const fetchDepartures = useCallback(async () => {
    if (!city || selectedStopIds.length === 0) {
      setDepData(null);
      return;
    }
    setDepsLoading(true);
    setDepsError('');
    try {
      const params = new URLSearchParams({
        city,
        stops: selectedStopIds.join(','),
        maxMin: String(maxMin),
        limit: String(limit),
      });
      if (selectedLines.length > 0) params.set('lines', selectedLines.join(','));
      const resp = await fetch(`/api/departures?${params.toString()}`, { cache: 'no-store' });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || `HTTP ${resp.status}`);
      setDepData(json as DeparturesResponse);
    } catch (err) {
      setDepsError(err instanceof Error ? err.message : 'Błąd pobierania odjazdów.');
    } finally {
      setDepsLoading(false);
    }
  }, [city, selectedStopIds, selectedLines, maxMin, limit]);

  useEffect(() => {
    fetchDepartures();
    const timer = window.setInterval(fetchDepartures, Math.max(10, refreshSec) * 1000);
    return () => window.clearInterval(timer);
  }, [fetchDepartures, refreshSec]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
    } catch {
      // ignore storage errors
    }
  }, [presets]);

  const availableLines = useMemo(() => {
    const set = new Set<string>();
    for (const sid of selectedStopIds) {
      const match = stops.find((s) => s.id === sid);
      if (match) match.lines.forEach((l) => set.add(l));
    }
    if (depData) depData.departures.forEach((d) => set.add(d.line));
    return Array.from(set).sort((a, b) =>
      a.length !== b.length ? a.length - b.length : a.localeCompare(b, 'pl', { numeric: true }),
    );
  }, [selectedStopIds, stops, depData]);

  const activeCityLabel = useMemo(
    () => cities.find((c) => c.id === city)?.label ?? city,
    [cities, city],
  );

  function handleCityChange(nextCity: string) {
    setCity(nextCity);
    setStopQuery('');
    setSelectedLines([]);
    const meta = cities.find((c) => c.id === nextCity);
    if (meta?.defaultStopId) {
      setSelectedStopIds([meta.defaultStopId]);
      setManualStopInput(meta.defaultStopId);
      setTitle(`${meta.label} — Tablica odjazdów`);
    } else {
      setSelectedStopIds([]);
      setManualStopInput('');
      setTitle(`${meta?.label ?? nextCity} — Tablica odjazdów`);
    }
  }

  function toggleStop(id: string) {
    setSelectedStopIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      setManualStopInput(next.join(','));
      return next;
    });
  }

  function applyManualStops() {
    const parsed = manualStopInput
      .replace(/;/g, ',')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    setSelectedStopIds(parsed);
    setSelectedLines([]);
  }

  function toggleLine(line: string) {
    setSelectedLines((prev) => (prev.includes(line) ? prev.filter((l) => l !== line) : [...prev, line]));
  }

  function savePreset() {
    if (selectedStopIds.length === 0) return;
    const label = presetName.trim() || `${activeCityLabel} · ${selectedStopIds[0].slice(0, 18)}`;
    const next: BoardPreset = {
      id: `${Date.now()}`,
      name: label,
      city,
      stopIds: selectedStopIds,
      lines: selectedLines,
      maxMin,
      limit,
      title,
      theme,
      refreshSec,
      pageSec,
      rowsPerPage,
      scroll,
    };
    setPresets((prev) => [next, ...prev]);
    setPresetName('');
  }

  function loadPreset(preset: BoardPreset) {
    setCity(preset.city);
    setSelectedStopIds(preset.stopIds);
    setManualStopInput(preset.stopIds.join(','));
    setSelectedLines(preset.lines);
    setMaxMin(preset.maxMin);
    setLimit(preset.limit);
    setTitle(preset.title);
    setTheme(preset.theme);
    setRefreshSec(preset.refreshSec);
    setPageSec(preset.pageSec);
    setRowsPerPage(preset.rowsPerPage);
    setScroll(preset.scroll);
  }

  function deletePreset(id: string) {
    setPresets((prev) => prev.filter((p) => p.id !== id));
  }

  const boardQuery = new URLSearchParams({
    city,
    stops: selectedStopIds.join(','),
    maxMin: String(maxMin),
    limit: String(limit),
    refresh: String(refreshSec),
    pageSec: String(pageSec),
    rowsPerPage: String(rowsPerPage),
    theme,
    scroll: scroll ? '1' : '0',
    title: title || `${activeCityLabel} — Tablica odjazdów`,
  });
  if (selectedLines.length > 0) boardQuery.set('lines', selectedLines.join(','));

  const boardPath = `/board?${boardQuery.toString()}`;
  const boardDownloadUrl = `/board?${boardQuery.toString()}&download=1`;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const boardFullUrl = `${origin}${boardPath}`;

  const updatedLabel = depData
    ? new Date(depData.updatedAt * 1000).toLocaleTimeString('pl-PL', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '—';

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F5F7] text-[#111827]">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-[1440px] mx-auto px-5 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('config');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            ipixel-depratures
          </a>

          <nav className="flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setActiveTab('config')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                activeTab === 'config'
                  ? 'text-slate-900 border-b-2 border-amber-500'
                  : 'hover:text-slate-900'
              }`}
            >
              Konfigurator
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('html')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                activeTab === 'html'
                  ? 'text-slate-900 border-b-2 border-amber-500'
                  : 'hover:text-slate-900'
              }`}
            >
              Podgląd HTML
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('api')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                activeTab === 'api'
                  ? 'text-slate-900 border-b-2 border-amber-500'
                  : 'hover:text-slate-900'
              }`}
            >
              API BLE
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('esp32')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                activeTab === 'esp32'
                  ? 'text-slate-900 border-b-2 border-amber-500'
                  : 'hover:text-slate-900'
              }`}
            >
              ESP32
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={selectedStopIds.length > 0 ? boardDownloadUrl : undefined}
              download={selectedStopIds.length > 0 ? true : undefined}
              onClick={(e) => {
                if (selectedStopIds.length === 0) e.preventDefault();
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                selectedStopIds.length > 0
                  ? 'bg-slate-900 text-white hover:bg-slate-800'
                  : 'bg-slate-200 text-slate-500 cursor-not-allowed'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              Pobierz HTML
            </a>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              title="Wyloguj z panelu"
            >
              <LogOut className="w-3.5 h-3.5" />
              Wyloguj
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 max-w-[1440px] w-full mx-auto px-5 py-6 grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-6 items-start">
        <aside className="rounded-xl bg-white border border-slate-200 p-4 space-y-5 lg:sticky lg:top-22">
          <div className="space-y-1.5">
            <label htmlFor="city-select" className="block text-xs font-medium text-slate-600">
              Miasto
            </label>
            <select
              id="city-select"
              value={city}
              onChange={(e) => handleCityChange(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white text-slate-900 focus:border-amber-500 focus:outline-none"
            >
              {cities.length === 0 ? (
                <>
                  <option value="legnica">Legnica</option>
                  <option value="lodz">Łódź</option>
                  <option value="bielskoBiala">Bielsko-Biała</option>
                </>
              ) : (
                cities.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="space-y-2">
            <label htmlFor="manual-stops" className="block text-xs font-medium text-slate-600">
              ID przystanków (po przecinku)
            </label>
            <div className="flex gap-1.5">
              <input
                id="manual-stops"
                type="text"
                value={manualStopInput}
                onChange={(e) => setManualStopInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyManualStops();
                }}
                placeholder="np. 0001 lub id:543"
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 bg-white text-slate-900 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={applyManualStops}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Ustaw
              </button>
            </div>
            {city === 'lodz' && (
              <p className="text-[11px] text-slate-500">
                Dla Łodzi możesz użyć slugu z listy lub ręcznie <code className="font-mono">0001</code> (busStopNum) albo <code className="font-mono">id:543</code> (busStopId).
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-600">Przystanki</span>
              <span className="text-slate-400 tabular-nums">
                {stopsLoading ? 'Ładowanie…' : `${selectedStopIds.length} wybrane · ${stopsTotal}`}
              </span>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={stopQuery}
                onChange={(e) => setStopQuery(e.target.value)}
                placeholder="Szukaj po nazwie lub kodzie…"
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>

            {stopsError ? (
              <p className="text-xs text-red-600 py-2">{stopsError}</p>
            ) : (
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {stops.length === 0 && !stopsLoading ? (
                  <div className="p-3 text-xs text-slate-500 text-center">Brak pasujących przystanków.</div>
                ) : (
                  stops.map((s) => {
                    const checked = selectedStopIds.includes(s.id);
                    return (
                      <label
                        key={s.id}
                        className={`flex items-start gap-2.5 px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                          checked ? 'bg-amber-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleStop(s.id)}
                          className="mt-0.5 accent-amber-600 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-slate-900 truncate">
                            {s.name}
                            {s.code && <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-500">{s.code}</span>}
                          </div>
                          {s.lines.length > 0 && (
                            <div className="text-[11px] text-slate-500 truncate mt-0.5">
                              {s.lines.slice(0, 10).join(', ')}
                              {s.lines.length > 10 ? '…' : ''}
                            </div>
                          )}
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <div className="text-xs font-medium text-slate-600">Zapisane tablice</div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') savePreset();
                }}
                placeholder="Nazwa presetu…"
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={savePreset}
                disabled={selectedStopIds.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer shrink-0"
                title="Zapisz bieżącą tablicę"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                Zapisz
              </button>
            </div>
            <ul className="space-y-1">
              {presets.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 text-xs group">
                  <button
                    type="button"
                    onClick={() => loadPreset(p)}
                    className="text-left text-slate-700 hover:text-amber-700 truncate flex-1 py-1 cursor-pointer"
                  >
                    {p.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => deletePreset(p.id)}
                    className="p-1 text-slate-300 hover:text-red-600 transition-colors cursor-pointer"
                    aria-label={`Usuń ${p.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        <main className="space-y-5 min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-balance">
                {title || `${activeCityLabel} — Tablica odjazdów`}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                {activeCityLabel} · {selectedStopIds.length} przyst. ·{' '}
                {selectedLines.length > 0 ? `Linie: ${selectedLines.join(', ')}` : 'Wszystkie linie'} ·{' '}
                Aktualizacja: <span className="font-mono tabular-nums">{updatedLabel}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={fetchDepartures}
              disabled={selectedStopIds.length === 0}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${depsLoading ? 'animate-spin' : ''}`} />
              Odśwież teraz
            </button>
          </div>

          {activeTab === 'config' && (
            <>
              <LedMatrixPreview
                departures={depData?.departures ?? []}
                pageSec={pageSec}
                scroll={scroll}
                loading={depsLoading}
              />

              <section className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600">Max minut</span>
                    <input
                      type="number"
                      min={0}
                      max={240}
                      value={maxMin}
                      onChange={(e) => setMaxMin(Math.max(0, Math.min(240, Number(e.target.value) || 0)))}
                      className="w-full px-3 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600">Limit odjazdów</span>
                    <input
                      type="number"
                      min={1}
                      max={40}
                      value={limit}
                      onChange={(e) => setLimit(Math.max(1, Math.min(40, Number(e.target.value) || 8)))}
                      className="w-full px-3 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600">Odświeżanie (s)</span>
                    <input
                      type="number"
                      min={10}
                      max={300}
                      value={refreshSec}
                      onChange={(e) => setRefreshSec(Math.max(10, Math.min(300, Number(e.target.value) || 25)))}
                      className="w-full px-3 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600">Czas strony (s)</span>
                    <input
                      type="number"
                      min={3}
                      max={60}
                      value={pageSec}
                      onChange={(e) => setPageSec(Math.max(3, Math.min(60, Number(e.target.value) || 6)))}
                      className="w-full px-3 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-slate-200 focus:border-amber-500 focus:outline-none"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                  <div className="space-y-1.5 flex-1 min-w-[240px]">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-600">Filtr linii (brak zaznaczenia = wszystkie)</span>
                      {selectedLines.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedLines([])}
                          className="text-xs text-amber-700 hover:underline cursor-pointer"
                        >
                          Wyczyść
                        </button>
                      )}
                    </div>
                    {availableLines.length === 0 ? (
                      <p className="text-xs text-slate-400">Brak danych o liniach dla bieżącego wyboru.</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {availableLines.map((line) => {
                          const active = selectedLines.includes(line);
                          return (
                            <button
                              key={line}
                              type="button"
                              onClick={() => toggleLine(line)}
                              className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-md border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-slate-900 text-amber-400 border-slate-900'
                                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                              }`}
                            >
                              {line}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 whitespace-nowrap shrink-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={scroll}
                      onChange={(e) => setScroll(e.target.checked)}
                      className="accent-amber-600"
                    />
                    Przewijaj długie kierunki
                  </label>
                </div>
              </section>

              <section className="rounded-xl bg-white border border-slate-200 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
                  <h2 className="text-sm font-semibold text-slate-900">Najbliższe odjazdy</h2>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {depData ? `${depData.count} pozycji` : '—'}
                  </span>
                </div>

                {depsError ? (
                  <div className="p-5 text-sm text-red-700 bg-red-50">{depsError}</div>
                ) : selectedStopIds.length === 0 ? (
                  <div className="p-8 text-sm text-slate-500 text-center">
                    Wybierz co najmniej jeden przystanek w panelu po lewej stronie.
                  </div>
                ) : depsLoading && !depData ? (
                  <div className="divide-y divide-slate-100">
                    {[0, 1, 2, 3].map((i) => (
                      <div key={i} className="px-5 py-3.5 h-12 bg-slate-50/60" />
                    ))}
                  </div>
                ) : (depData?.departures.length ?? 0) === 0 ? (
                  <div className="p-8 text-sm text-slate-500 text-center">
                    Brak odjazdów w oknie do {maxMin} min. Zwiększ limit „Max minut” lub wyczyść filtr linii.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50/70">
                        <tr>
                          <th className="py-2.5 pl-5 pr-3 font-medium w-20">
                            {city === 'pkp' ? 'Peron' : 'Linia'}
                          </th>
                          <th className="py-2.5 px-3 font-medium">Kierunek</th>
                          <th className="py-2.5 px-3 font-medium">Źródło</th>
                          <th className="py-2.5 pl-3 pr-5 font-medium text-right w-24">Odjazd</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {depData!.departures.map((d, idx) => {
                          const parts = getTransitDisplayParts(d);
                          const isDelayed = d.isLive && d.delaySec >= 180;
                          const statusLabel = isDelayed
                            ? `Opóźn. +${Math.round(d.delaySec / 60)} min`
                            : d.isLive
                              ? 'Na żywo'
                              : 'Rozkład';
                          const statusClass = isDelayed
                            ? 'text-red-600'
                            : d.isLive
                              ? 'text-emerald-700'
                              : 'text-amber-700';

                          return (
                            <tr key={`${d.line}-${d.dest}-${d.eta}-${idx}`} className="hover:bg-slate-50 transition-colors">
                              <td className="py-2.5 pl-5 pr-3 font-mono font-bold tabular-nums text-slate-900">
                                {parts.leftLabel}
                              </td>
                              <td className="py-2.5 px-3 text-slate-800 max-w-[360px] truncate">
                                {parts.carrier && (
                                  <span className="font-mono font-semibold text-sky-600 mr-2">
                                    {parts.carrier}
                                  </span>
                                )}
                                {parts.dest}
                              </td>
                              <td className={`py-2.5 px-3 text-xs font-medium whitespace-nowrap ${statusClass}`}>
                                {statusLabel}
                              </td>
                              <td className={`py-2.5 pl-3 pr-5 text-right font-mono font-bold tabular-nums ${statusClass}`}>
                                {d.eta.replace(/m$/i, "'")}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {depData?.errors && depData.errors.length > 0 && (
                  <div className="px-5 py-2.5 border-t border-amber-200 bg-amber-50 text-xs text-amber-800">
                    Częściowe błędy: {depData.errors.join(' · ')}
                  </div>
                )}
              </section>
            </>
          )}

          {activeTab === 'html' && (
            <HtmlBoardTab
              boardPath={boardPath}
              boardFullUrl={boardFullUrl}
              downloadUrl={boardDownloadUrl}
              theme={theme}
              setTheme={setTheme}
              title={title}
              setTitle={setTitle}
              rowsPerPage={rowsPerPage}
              setRowsPerPage={setRowsPerPage}
              hasStops={selectedStopIds.length > 0}
            />
          )}

          {activeTab === 'api' && (
            <BleApiTab
              city={city}
              stopIds={selectedStopIds}
              selectedLines={selectedLines}
              maxMin={maxMin}
              limit={limit}
              hasStops={selectedStopIds.length > 0}
            />
          )}

          {activeTab === 'esp32' && (
            <Esp32Tab
              authToken={authToken}
              envPassword={envPassword}
              onUnauthorized={onUnauthorized}
              city={city}
              stopIds={selectedStopIds}
              selectedLines={selectedLines}
              maxMin={maxMin}
              pageSec={pageSec}
              hasStops={selectedStopIds.length > 0}
            />
          )}
        </main>
      </div>
    </div>
  );
}
