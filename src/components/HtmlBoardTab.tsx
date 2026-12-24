import { useState } from 'react';
import { Check, Copy, Download, RefreshCw } from 'lucide-react';
import type { BoardTheme } from '../types';

interface HtmlBoardTabProps {
  boardPath: string;
  boardFullUrl: string;
  downloadUrl: string;
  theme: BoardTheme;
  setTheme: (theme: BoardTheme) => void;
  title: string;
  setTitle: (title: string) => void;
  rowsPerPage: number;
  setRowsPerPage: (n: number) => void;
  hasStops: boolean;
}

const THEMES: { id: BoardTheme; label: string }[] = [
  { id: 'led', label: 'LED Czarny' },
  { id: 'amber', label: 'Bursztynowy' },
  { id: 'dark', label: 'Dworzec Ciemny' },
  { id: 'light', label: 'Jasny' },
];

export function HtmlBoardTab({
  boardPath,
  boardFullUrl,
  downloadUrl,
  theme,
  setTheme,
  title,
  setTitle,
  rowsPerPage,
  setRowsPerPage,
  hasStops,
}: HtmlBoardTabProps) {
  const [copied, setCopied] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(boardFullUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  if (!hasStops) {
    return (
      <div className="rounded-xl bg-white border border-slate-200 p-10 text-center">
        <p className="text-sm text-slate-600">Wybierz co najmniej jeden przystanek w panelu po lewej stronie, aby wygenerować tablicę HTML.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Samodzielna strona HTML tablicy odjazdów</h2>
            <p className="text-xs text-slate-500 mt-1">
              Gotowy plik do otwarcia na monitorze, tablecie, Raspberry Pi lub osadzenia w iframe — odświeża się automatycznie z API.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={copyUrl}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Skopiowano link' : 'Kopiuj link'}
            </button>
            <a
              href={downloadUrl}
              download
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Pobierz plik HTML
            </a>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-100">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-600">Tytuł tablicy</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="np. Dworzec PKP — Kierunek Centrum"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </label>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-600">Motyw strony</span>
            <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTheme(t.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    theme === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-600">Wierszy na stronę (0 = wszystkie)</span>
            <input
              type="number"
              min={0}
              max={20}
              value={rowsPerPage}
              onChange={(e) => setRowsPerPage(Math.max(0, Math.min(20, Number(e.target.value) || 0)))}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 bg-white text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
          <code className="text-xs font-mono text-slate-700 truncate flex-1">{boardFullUrl}</code>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="p-1.5 text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
            title="Przeładuj podgląd"
            aria-label="Przeładuj podgląd"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
        <iframe
          key={`${boardPath}-${reloadKey}`}
          src={boardPath}
          title="Podgląd wygenerowanej tablicy HTML"
          className="w-full h-[520px] border-0 bg-[#07080a]"
        />
      </div>
    </div>
  );
}
