import { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
import type { BleFormat } from '../types';

interface BleApiTabProps {
  city: string;
  stopIds: string[];
  selectedLines: string[];
  maxMin: number;
  limit: number;
  hasStops: boolean;
}

const FORMATS: { id: BleFormat; label: string; desc: string }[] = [
  { id: 'json', label: 'JSON (krotki)', desc: 'Zgodny 1:1 z render_transit_board_frames() w Twoim skrypcie Python.' },
  { id: 'compact', label: 'JSON (krótki)', desc: 'Minimalne klucze l/d/e/r/y — mały pakiet dla ESP32 i BLE.' },
  { id: 'text', label: 'Tekst (linie)', desc: 'Format linia|kierunek|eta|LIVE|opóźnienie bez parsera JSON.' },
  { id: 'csv', label: 'CSV', desc: 'Klasyczna tabela tekstowa z nagłówkiem.' },
];

export function BleApiTab({ city, stopIds, selectedLines, maxMin, limit, hasStops }: BleApiTabProps) {
  const [format, setFormat] = useState<BleFormat>('json');
  const [upper, setUpper] = useState(true);
  const [ascii, setAscii] = useState(false);
  const [maxDest, setMaxDest] = useState(0);
  const [preview, setPreview] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const query = new URLSearchParams({
    city,
    stops: stopIds.join(','),
    maxMin: String(maxMin),
    limit: String(limit),
    format,
  });
  if (selectedLines.length > 0) query.set('lines', selectedLines.join(','));
  if (upper) query.set('upper', '1');
  if (ascii) query.set('ascii', '1');
  if (maxDest > 0) query.set('maxDest', String(maxDest));

  const relativeUrl = `/api/ble?${query.toString()}`;
  const fullUrl = `${origin}${relativeUrl}`;

  const pythonSnippet = `import requests

TABLICA_API = "${origin}/api/ble"

def _fetch_departures(self, city: str, stop_ids: list[str], line_filter: set[str]) -> list:
    params = {
        "city": city,
        "stops": ",".join(stop_ids),
        "lines": ",".join(sorted(line_filter)),
        "maxMin": int(self.mpk_max_min_var.get() or 30),
        "limit": 8,
        "format": "json",
    }
    resp = requests.get(TABLICA_API, params=params, timeout=8)
    resp.raise_for_status()
    data = resp.json()
    # Zwraca gotowe krotki: (linia, kierunek, eta, is_realtime, delay_sec)
    return [tuple(row) for row in data.get("d", [])]`;

  async function loadSample() {
    if (!hasStops) return;
    setLoading(true);
    setError('');
    try {
      const resp = await fetch(relativeUrl, { cache: 'no-store' });
      const text = await resp.text();
      if (!resp.ok) throw new Error(text || `HTTP ${resp.status}`);
      if (format === 'json' || format === 'compact') {
        try {
          setPreview(JSON.stringify(JSON.parse(text), null, 2));
        } catch {
          setPreview(text);
        }
      } else {
        setPreview(text);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd pobierania odpowiedzi z API.');
      setPreview('');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSample();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relativeUrl, hasStops]);

  async function copy(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setCopiedKey(null);
    }
  }

  if (!hasStops) {
    return (
      <div className="rounded-xl bg-white border border-slate-200 p-10 text-center">
        <p className="text-sm text-slate-600">Wybierz miasto i co najmniej jeden przystanek, aby zobaczyć adresy API oraz gotowy kod dla tablicy LED BLE.</p>
      </div>
    );
  }

  const activeFormatMeta = FORMATS.find((f) => f.id === format);

  return (
    <div className="space-y-5">
      <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Proste API dla wyświetlacza LED BLE</h2>
            <p className="text-xs text-slate-500 mt-1">
              Endpoint <code className="font-mono text-slate-700">/api/ble</code> scala odjazdy z wielu przystanków, filtruje linie, przelicza opóźnienia i cachuje zapytania (10 s).
            </p>
          </div>
          <button
            type="button"
            onClick={loadSample}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Odśwież odpowiedź
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
            {FORMATS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFormat(f.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  format === f.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500">{activeFormatMeta?.desc}</span>
        </div>

        <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-slate-100 text-xs text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={upper}
              onChange={(e) => setUpper(e.target.checked)}
              className="accent-amber-600"
            />
            Wielkie litery (dla LED)
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={ascii}
              onChange={(e) => setAscii(e.target.checked)}
              className="accent-amber-600"
            />
            Bez polskich znaków (ASCII dla czcionki 3×5)
          </label>
          <label className="inline-flex items-center gap-2">
            <span>Limit znaków kierunku:</span>
            <input
              type="number"
              min={0}
              max={80}
              value={maxDest}
              onChange={(e) => setMaxDest(Math.max(0, Math.min(80, Number(e.target.value) || 0)))}
              className="w-16 px-2 py-1 rounded-md border border-slate-200 font-mono tabular-nums text-xs"
            />
          </label>
        </div>

        <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
          <code className="text-xs font-mono text-slate-800 truncate flex-1">{fullUrl}</code>
          <button
            type="button"
            onClick={() => copy('url', fullUrl)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md text-slate-700 hover:bg-slate-200/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedKey === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedKey === 'url' ? 'Skopiowano' : 'Kopiuj URL'}
          </button>
        </div>

        <div>
          <div className="text-xs font-medium text-slate-500 mb-1.5">Podgląd odpowiedzi na żywo</div>
          {error ? (
            <div className="rounded-lg bg-red-50 border border-red-200 text-red-700 px-3.5 py-3 text-xs">{error}</div>
          ) : (
            <pre className="rounded-lg bg-[#0d1117] text-slate-100 p-4 text-xs font-mono overflow-x-auto max-h-72 leading-relaxed">
              {loading && !preview ? 'Pobieranie danych…' : preview || '(brak odjazdów w zadanym oknie czasu)'}
            </pre>
          )}
        </div>
      </div>

      <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Integracja ze skryptem Python (tablica LED BLE)</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Zastąp metodę <code className="font-mono text-slate-700">_fetch_departures</code> w pliku <code className="font-mono text-slate-700">mpk_06d47844.py</code> poniższym kodem.
            </p>
          </div>
          <button
            type="button"
            onClick={() => copy('py', pythonSnippet)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedKey === 'py' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedKey === 'py' ? 'Skopiowano kod' : 'Kopiuj Python'}
          </button>
        </div>
        <pre className="rounded-lg bg-[#0d1117] text-slate-100 p-4 text-xs font-mono overflow-x-auto leading-relaxed">
          {pythonSnippet}
        </pre>
      </div>

      <div className="rounded-xl bg-white border border-slate-200 p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">Dostępne endpointy HTTP</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-4 font-medium">Ścieżka</th>
                <th className="py-2 pr-4 font-medium">Opis</th>
                <th className="py-2 font-medium">Główne parametry</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              <tr>
                <td className="py-2.5 pr-4 font-mono whitespace-nowrap">GET /api/cities</td>
                <td className="py-2.5 pr-4">Lista obsługiwanych miast i źródeł danych</td>
                <td className="py-2.5 font-mono text-slate-500">—</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-mono whitespace-nowrap">GET /api/stops</td>
                <td className="py-2.5 pr-4">Wyszukiwarka przystanków wraz z liniami</td>
                <td className="py-2.5 font-mono text-slate-500">city, q, limit</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-mono whitespace-nowrap">GET /api/departures</td>
                <td className="py-2.5 pr-4">Pełny obiekt JSON z metadanymi i kolorami linii</td>
                <td className="py-2.5 font-mono text-slate-500">city, stops, lines, maxMin, limit</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-mono whitespace-nowrap">GET /api/ble</td>
                <td className="py-2.5 pr-4">Lekkie API pod LED BLE / ESP32 / Python</td>
                <td className="py-2.5 font-mono text-slate-500">format=json|compact|text|csv, upper, ascii, maxDest</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-mono whitespace-nowrap">GET /board</td>
                <td className="py-2.5 pr-4">Samodzielna, auto-odświeżana strona HTML</td>
                <td className="py-2.5 font-mono text-slate-500">theme=led|amber|dark|light, title, rowsPerPage, download=1</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
