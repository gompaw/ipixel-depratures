import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import type { DepartureItem } from '../types';
import { draw4x6Clipped, measure4x6 } from '../lib/font4x6';
import { getTransitDisplayParts } from '../lib/transitDisplay';

interface LedMatrixPreviewProps {
  departures: DepartureItem[];
  pageSec: number;
  scroll: boolean;
  loading: boolean;
}

const LINE_RGB: [number, number, number] = [255, 170, 0];
const CARRIER_RGB: [number, number, number] = [0, 212, 255];
const DEST_RGB: [number, number, number] = [255, 255, 255];
const LIVE_RGB: [number, number, number] = [0, 255, 136];
const SCHED_RGB: [number, number, number] = [255, 204, 68];
const DELAY_RGB: [number, number, number] = [255, 85, 85];
const DOT_ACTIVE_RGB: [number, number, number] = [0, 229, 255];
const DOT_IDLE_RGB: [number, number, number] = [51, 85, 102];

const MATRIX_W = 64;
const MATRIX_H = 16;

function etaColor(dep: DepartureItem): [number, number, number] {
  if (dep.isLive && dep.delaySec >= 180) return DELAY_RGB;
  return dep.isLive ? LIVE_RGB : SCHED_RGB;
}

function formatLedEta(eta: string): string {
  const s = (eta || '').trim();
  if (/m$/i.test(s)) return `${s.slice(0, -1)}'`;
  return s.slice(0, 5);
}

export function LedMatrixPreview({ departures, pageSec, scroll, loading }: LedMatrixPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pageIdx, setPageIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [scrollOffset, setScrollOffset] = useState(0);

  const pages = useMemo(() => {
    const capped = departures.slice(0, 8);
    if (capped.length === 0) return [];
    const chunks: DepartureItem[][] = [];
    for (let i = 0; i < capped.length; i += 2) {
      chunks.push(capped.slice(i, i + 2));
    }
    return chunks;
  }, [departures]);

  const pageCount = Math.max(1, pages.length);
  const safePageIdx = pageIdx % pageCount;
  const activeRows = pages[safePageIdx] ?? [];

  const maxOverflow = useMemo(() => {
    let max = 0;
    for (const row of activeRows) {
      const parts = getTransitDisplayParts(row);
      const lineStr = parts.leftLabel;
      const carrier = parts.carrier.toUpperCase();
      const destClean = parts.dest.toUpperCase();
      const etaStr = formatLedEta(row.eta);
      const lw = measure4x6(lineStr);
      const ew = measure4x6(etaStr);
      const etaX = Math.max(lw + 2, MATRIX_W - ew);
      const destX = lw + 2;
      const maxDestW = Math.max(0, etaX - destX - 1);
      const relW = (carrier ? measure4x6(carrier) + (destClean ? 2 : 0) : 0) + (destClean ? measure4x6(destClean) : 0);
      if (maxDestW > 0) max = Math.max(max, Math.max(0, relW - maxDestW));
    }
    return max;
  }, [activeRows]);

  useEffect(() => {
    setScrollOffset(0);
  }, [safePageIdx, departures]);

  useEffect(() => {
    if (paused || pageCount <= 1) return;
    const timer = window.setInterval(() => {
      setPageIdx((prev) => (prev + 1) % pageCount);
    }, Math.max(3, pageSec) * 1000);
    return () => window.clearInterval(timer);
  }, [paused, pageCount, pageSec]);

  useEffect(() => {
    if (!scroll || maxOverflow <= 2 || paused) {
      setScrollOffset(0);
      return;
    }
    const holdTicks = 6;
    const totalTicks = holdTicks + maxOverflow + holdTicks;
    let tick = 0;
    const timer = window.setInterval(() => {
      tick = (tick + 1) % totalTicks;
      if (tick < holdTicks) {
        setScrollOffset(0);
      } else if (tick < holdTicks + maxOverflow) {
        setScrollOffset(tick - holdTicks);
      } else {
        setScrollOffset(maxOverflow);
      }
    }, 150);
    return () => window.clearInterval(timer);
  }, [scroll, maxOverflow, paused, safePageIdx]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || 640;
    const cssH = Math.round(cssW * (MATRIX_H / MATRIX_W));
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const buffer = new Uint8ClampedArray(MATRIX_W * MATRIX_H * 3);

    if (activeRows.length === 0) {
      const msg = loading ? 'ŁADOWANIE' : 'BRAK';
      draw4x6Clipped(buffer, MATRIX_W, MATRIX_H, 0, 1, '--', LINE_RGB);
      draw4x6Clipped(buffer, MATRIX_W, MATRIX_H, 12, 1, msg, DEST_RGB);
    } else {
      const yPositions = [1, 8];
      activeRows.forEach((row, idx) => {
        const y = yPositions[idx] ?? 8;
        const parts = getTransitDisplayParts(row);
        const lineStr = parts.leftLabel;
        const carrier = parts.carrier.toUpperCase();
        const destClean = parts.dest.toUpperCase();
        const etaStr = formatLedEta(row.eta);
        const lw = measure4x6(lineStr);
        const ew = measure4x6(etaStr);
        const etaX = Math.max(lw + 2, MATRIX_W - ew);
        const destX = lw + 2;
        const maxDestW = Math.max(0, etaX - destX - 1);
        const relW = (carrier ? measure4x6(carrier) + (destClean ? 2 : 0) : 0) + (destClean ? measure4x6(destClean) : 0);
        const overflow = Math.max(0, relW - maxDestW);
        const rowOff = scroll && overflow > 2 ? Math.min(scrollOffset, overflow) : 0;

        draw4x6Clipped(buffer, MATRIX_W, MATRIX_H, 0, y, lineStr, LINE_RGB);
        draw4x6Clipped(buffer, MATRIX_W, MATRIX_H, etaX, y, etaStr, etaColor(row));
        if ((carrier || destClean) && maxDestW > 0) {
          const clipRight = destX + maxDestW;
          let cursorX = destX - rowOff;
          if (carrier) {
            draw4x6Clipped(buffer, MATRIX_W, MATRIX_H, cursorX, y, carrier, CARRIER_RGB, destX, clipRight);
            cursorX += measure4x6(carrier) + 2;
          }
          if (destClean) {
            draw4x6Clipped(buffer, MATRIX_W, MATRIX_H, cursorX, y, destClean, DEST_RGB, destX, clipRight);
          }
        }
      });

      if (pageCount > 1) {
        const n = Math.min(pageCount, 32);
        const totalW = n * 2 - 1;
        const startX = Math.max(0, Math.floor((MATRIX_W - totalW) / 2));
        for (let i = 0; i < n; i++) {
          const px = startX + i * 2;
          const py = MATRIX_H - 1;
          const rgb = i === safePageIdx % n ? DOT_ACTIVE_RGB : DOT_IDLE_RGB;
          const idx = (py * MATRIX_W + px) * 3;
          buffer[idx] = rgb[0];
          buffer[idx + 1] = rgb[1];
          buffer[idx + 2] = rgb[2];
        }
      }
    }

    ctx.fillStyle = '#090b0f';
    ctx.fillRect(0, 0, cssW, cssH);

    const cell = Math.min(cssW / MATRIX_W, cssH / MATRIX_H);
    const offsetX = (cssW - MATRIX_W * cell) / 2;
    const offsetY = (cssH - MATRIX_H * cell) / 2;
    const radius = Math.max(1.2, cell * 0.36);
    const dim = Math.max(0.15, Math.min(1, brightness / 100));

    for (let y = 0; y < MATRIX_H; y++) {
      for (let x = 0; x < MATRIX_W; x++) {
        const idx = (y * MATRIX_W + x) * 3;
        const r = buffer[idx];
        const g = buffer[idx + 1];
        const b = buffer[idx + 2];

        const cx = offsetX + (x + 0.5) * cell;
        const cy = offsetY + (y + 0.5) * cell;

        if (r < 10 && g < 10 && b < 10) {
          ctx.fillStyle = '#1b1f27';
        } else {
          ctx.fillStyle = `rgb(${Math.round(r * dim)}, ${Math.round(g * dim)}, ${Math.round(b * dim)})`;
        }
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, [activeRows, brightness, loading, pageCount, safePageIdx, scroll, scrollOffset]);

  return (
    <section className="rounded-xl bg-[#0b0e13] border border-[#1f2633] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="text-sm font-medium text-slate-200">
          Podgląd matrycy LED 64×16
          <span className="ml-2 text-xs font-normal text-slate-400">
            Strona {safePageIdx + 1}/{pageCount} · czcionka 4×6
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-300">
          <label className="flex items-center gap-2 whitespace-nowrap">
            <span className="text-slate-400">Jasność</span>
            <input
              type="range"
              min={15}
              max={100}
              value={brightness}
              onChange={(e) => setBrightness(Number(e.target.value))}
              className="w-20 accent-amber-400"
            />
            <span className="font-mono tabular-nums w-9 text-right">{brightness}%</span>
          </label>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPageIdx((prev) => (prev - 1 + pageCount) % pageCount)}
              disabled={pageCount <= 1}
              className="p-1.5 rounded-md bg-slate-800/80 text-slate-200 hover:bg-slate-700 disabled:opacity-40 transition-colors cursor-pointer"
              aria-label="Poprzednia strona"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="p-1.5 rounded-md bg-slate-800/80 text-slate-200 hover:bg-slate-700 transition-colors cursor-pointer"
              aria-label={paused ? 'Wznów rotację' : 'Wstrzymaj rotację'}
            >
              {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setPageIdx((prev) => (prev + 1) % pageCount)}
              disabled={pageCount <= 1}
              className="p-1.5 rounded-md bg-slate-800/80 text-slate-200 hover:bg-slate-700 disabled:opacity-40 transition-colors cursor-pointer"
              aria-label="Następna strona"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div className="rounded-lg bg-[#050608] border border-slate-800 p-2 sm:p-3 overflow-hidden">
        <canvas ref={canvasRef} className="w-full block aspect-[4/1]" />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
        <span className="text-[#00FF88]">Zielony: na żywo</span>
        <span aria-hidden="true">·</span>
        <span className="text-[#FFCC44]">Bursztynowy: rozkład</span>
        <span aria-hidden="true">·</span>
        <span className="text-[#FF5555]">Czerwony: opóźnienie ≥ 3 min</span>
        <span aria-hidden="true">·</span>
        <span className="text-[#00D4FF]">Cyjan: przewoźnik PKP</span>
      </div>
    </section>
  );
}
