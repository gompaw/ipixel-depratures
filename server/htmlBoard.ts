export type BoardTheme = 'led' | 'amber' | 'dark' | 'light';

export interface HtmlBoardConfig {
  title: string;
  city: string;
  cityLabel: string;
  stops: string[];
  lines: string[];
  maxMin: number;
  limit: number;
  refreshSec: number;
  pageSec: number;
  rowsPerPage: number;
  theme: BoardTheme;
  scroll: boolean;
  apiBaseUrl: string;
}

const VALID_THEMES = new Set<BoardTheme>(['led', 'amber', 'dark', 'light']);

export function normalizeTheme(raw: unknown): BoardTheme {
  const s = String(raw ?? 'led').trim().toLowerCase() as BoardTheme;
  return VALID_THEMES.has(s) ? s : 'led';
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

const THEME_STYLES: Record<BoardTheme, {
  bg: string;
  panel: string;
  rowAlt: string;
  border: string;
  text: string;
  muted: string;
  lineBg: string;
  lineText: string;
  carrier: string;
  live: string;
  sched: string;
  delay: string;
  dotActive: string;
  dotIdle: string;
}> = {
  led: {
    bg: '#07080a',
    panel: '#0b0d10',
    rowAlt: '#10141a',
    border: '#1f252e',
    text: '#f8fafc',
    muted: '#94a3b8',
    lineBg: '#1c1506',
    lineText: '#ffaa00',
    carrier: '#00d4ff',
    live: '#00ff88',
    sched: '#ffcc44',
    delay: '#ff5555',
    dotActive: '#00e5ff',
    dotIdle: '#334155',
  },
  amber: {
    bg: '#090704',
    panel: '#100c06',
    rowAlt: '#171108',
    border: '#2e220f',
    text: '#ffbe3d',
    muted: '#b48a42',
    lineBg: '#261a07',
    lineText: '#ffd166',
    carrier: '#7dd3fc',
    live: '#ffb703',
    sched: '#d9992b',
    delay: '#ff595e',
    dotActive: '#ffd166',
    dotIdle: '#4a3514',
  },
  dark: {
    bg: '#0f172a',
    panel: '#1e293b',
    rowAlt: '#182234',
    border: '#334155',
    text: '#f1f5f9',
    muted: '#94a3b8',
    lineBg: '#0f172a',
    lineText: '#f59e0b',
    carrier: '#38bdf8',
    live: '#34d399',
    sched: '#fbbf24',
    delay: '#f87171',
    dotActive: '#38bdf8',
    dotIdle: '#475569',
  },
  light: {
    bg: '#f4f5f7',
    panel: '#ffffff',
    rowAlt: '#f8fafc',
    border: '#e2e8f0',
    text: '#0f172a',
    muted: '#64748b',
    lineBg: '#0f172a',
    lineText: '#fbbf24',
    carrier: '#0284c7',
    live: '#047857',
    sched: '#b45309',
    delay: '#dc2626',
    dotActive: '#0f172a',
    dotIdle: '#cbd5e1',
  },
};

export function renderStandaloneHtmlBoard(cfg: HtmlBoardConfig): string {
  const t = THEME_STYLES[cfg.theme];
  const params = new URLSearchParams({
    city: cfg.city,
    stops: cfg.stops.join(','),
    maxMin: String(cfg.maxMin),
    limit: String(cfg.limit),
    format: 'json',
  });
  if (cfg.lines.length > 0) params.set('lines', cfg.lines.join(','));
  const endpoint = `${cfg.apiBaseUrl.replace(/\/$/, '')}/api/ble?${params.toString()}`;

  const clientConfig = {
    endpoint,
    refreshMs: cfg.refreshSec * 1000,
    pageMs: cfg.pageSec * 1000,
    rowsPerPage: cfg.rowsPerPage,
    scroll: cfg.scroll,
  };

  const titleSafe = escapeHtml(cfg.title || `${cfg.cityLabel} — Odjazdy`);
  const subtitleParts = [
    cfg.cityLabel,
    `${cfg.stops.length} przyst.`,
    cfg.lines.length > 0 ? `Linie: ${cfg.lines.join(', ')}` : 'Wszystkie linie',
    cfg.maxMin > 0 ? `do ${cfg.maxMin} min` : 'bez limitu czasu',
  ];
  const subtitleSafe = escapeHtml(subtitleParts.join(' · '));

  return `<!doctype html>
<html lang="pl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${titleSafe}</title>
  <style>
    :root {
      --bg: ${t.bg};
      --panel: ${t.panel};
      --row-alt: ${t.rowAlt};
      --border: ${t.border};
      --text: ${t.text};
      --muted: ${t.muted};
      --line-bg: ${t.lineBg};
      --line-text: ${t.lineText};
      --carrier: ${t.carrier};
      --live: ${t.live};
      --sched: ${t.sched};
      --delay: ${t.delay};
      --dot-active: ${t.dotActive};
      --dot-idle: ${t.dotIdle};
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100%;
      background: var(--bg);
      color: var(--text);
      font-family: "JetBrains Mono", "Consolas", ui-monospace, SFMono-Regular, monospace;
    }
    .wrap {
      max-width: 1280px;
      margin: 0 auto;
      padding: 20px clamp(16px, 3vw, 36px) 28px;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    header {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 20px;
      border-bottom: 1px solid var(--border);
      padding-bottom: 14px;
      flex-wrap: wrap;
    }
    h1 {
      margin: 0;
      font-family: "Plus Jakarta Sans", system-ui, -apple-system, sans-serif;
      font-size: clamp(1.35rem, 2.8vw, 2.25rem);
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.15;
    }
    .meta {
      margin-top: 6px;
      font-size: 0.82rem;
      color: var(--muted);
      font-family: "Plus Jakarta Sans", system-ui, sans-serif;
    }
    .clock {
      font-size: clamp(1.5rem, 3vw, 2.4rem);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.04em;
      color: var(--line-text);
      line-height: 1;
    }
    .board {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      overflow: hidden;
      flex: 1;
      display: flex;
      flex-direction: column;
    }
    .thead, .row {
      display: grid;
      grid-template-columns: clamp(68px, 11vw, 108px) 1fr clamp(100px, 15vw, 160px) clamp(90px, 13vw, 130px);
      align-items: center;
      gap: 12px;
      padding: 12px 18px;
    }
    .thead {
      font-size: 0.72rem;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--muted);
      border-bottom: 1px solid var(--border);
      font-family: "Plus Jakarta Sans", system-ui, sans-serif;
      font-weight: 600;
    }
    .thead .right, .eta, .status { text-align: right; }
    .rows {
      display: flex;
      flex-direction: column;
    }
    .row {
      padding: clamp(12px, 2vw, 20px) 18px;
      border-bottom: 1px solid var(--border);
      font-size: clamp(1rem, 2.2vw, 1.55rem);
      min-height: 62px;
    }
    .row:nth-child(even) { background: var(--row-alt); }
    .row:last-child { border-bottom: none; }
    .line {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 56px;
      padding: 6px 10px;
      border-radius: 6px;
      background: var(--line-bg);
      color: var(--line-text);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      border: 1px solid var(--border);
    }
    .dest {
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .carrier {
      color: var(--carrier);
      margin-right: 0.45em;
      font-weight: 700;
    }
    .status {
      font-size: 0.78rem;
      font-family: "Plus Jakarta Sans", system-ui, sans-serif;
      font-weight: 600;
      letter-spacing: 0.02em;
    }
    .eta {
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      font-size: clamp(1.15rem, 2.5vw, 1.8rem);
    }
    .is-live { color: var(--live); }
    .is-sched { color: var(--sched); }
    .is-delay { color: var(--delay); }
    .empty {
      padding: 48px 20px;
      text-align: center;
      color: var(--muted);
      font-family: "Plus Jakarta Sans", system-ui, sans-serif;
      font-size: 1rem;
    }
    footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      color: var(--muted);
      font-size: 0.76rem;
      font-family: "Plus Jakarta Sans", system-ui, sans-serif;
      flex-wrap: wrap;
    }
    .dots {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      background: var(--dot-idle);
    }
    .dot.active { background: var(--dot-active); }
    @media (max-width: 640px) {
      .thead, .row {
        grid-template-columns: 62px 1fr 84px;
        gap: 10px;
        padding: 12px 12px;
      }
      .col-status, .status { display: none; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>${titleSafe}</h1>
        <div class="meta">${subtitleSafe}</div>
      </div>
      <div class="clock" id="clock">--:--:--</div>
    </header>

    <main class="board">
      <div class="thead">
        <div id="col-left">${cfg.city === 'pkp' ? 'Peron' : 'Linia'}</div>
        <div>Kierunek</div>
        <div class="right col-status">Źródło</div>
        <div class="right">Odjazd</div>
      </div>
      <div class="rows" id="rows">
        <div class="empty">Ładowanie odjazdów…</div>
      </div>
    </main>

    <footer>
      <div id="updated">Oczekiwanie na dane…</div>
      <div class="dots" id="dots"></div>
      <div>Na żywo / Rozkład / Opóźnienie ≥ 3 min</div>
    </footer>
  </div>

  <script>
    const CFG = ${safeJsonForScript(clientConfig)};
    let allRows = [];
    let pageIdx = 0;

    function updateClock() {
      const now = new Date();
      const h = String(now.getHours()).padStart(2, '0');
      const m = String(now.getMinutes()).padStart(2, '0');
      const s = String(now.getSeconds()).padStart(2, '0');
      document.getElementById('clock').textContent = h + ':' + m + ':' + s;
    }

    function statusMeta(isLive, delaySec) {
      if (isLive && delaySec >= 180) {
        return { label: 'Opóźn. +' + Math.round(delaySec / 60) + 'm', cls: 'is-delay' };
      }
      if (isLive) return { label: 'Na żywo', cls: 'is-live' };
      return { label: 'Rozkład', cls: 'is-sched' };
    }

    function render() {
      const rowsEl = document.getElementById('rows');
      const dotsEl = document.getElementById('dots');
      rowsEl.textContent = '';
      dotsEl.textContent = '';

      if (!allRows.length) {
        const empty = document.createElement('div');
        empty.className = 'empty';
        empty.textContent = 'Brak nadchodzących odjazdów dla wybranych filtrów.';
        rowsEl.appendChild(empty);
        return;
      }

      const perPage = CFG.rowsPerPage > 0 ? CFG.rowsPerPage : allRows.length;
      const pageCount = Math.max(1, Math.ceil(allRows.length / perPage));
      const activePage = pageIdx % pageCount;
      const slice = allRows.slice(activePage * perPage, activePage * perPage + perPage);

      for (const item of slice) {
        const line = String(item[0] ?? '');
        const dest = String(item[1] ?? '');
        const eta = String(item[2] ?? '').replace(/m$/i, "'");
        const isLive = Boolean(item[3]);
        const delaySec = Number(item[4] ?? 0);
        const platform = String(item[5] ?? '').trim();
        const agency = String(item[6] ?? '').trim().toUpperCase();
        const isTrain = Boolean(platform || agency);
        const st = statusMeta(isLive, delaySec);

        const icCats = ['TLK', 'EIP', 'EIC', 'EC', 'EN', 'IC'];
        const lineUp = line.toUpperCase();
        const carrier = isTrain
          ? (agency === 'IC' && icCats.indexOf(lineUp) >= 0 ? lineUp : (agency === 'SKMT' ? 'SKM' : (agency === 'LKA' ? 'ŁKA' : (agency || lineUp))))
          : '';
        const leftText = isTrain ? (platform ? 'P' + platform : 'P-') : line;

        const row = document.createElement('div');
        row.className = 'row';

        const lineEl = document.createElement('div');
        const badge = document.createElement('span');
        badge.className = 'line';
        badge.textContent = leftText;
        lineEl.appendChild(badge);

        const destEl = document.createElement('div');
        destEl.className = 'dest';
        if (carrier) {
          const carSpan = document.createElement('span');
          carSpan.className = 'carrier';
          carSpan.textContent = carrier;
          destEl.appendChild(carSpan);
        }
        destEl.appendChild(document.createTextNode(dest));

        const statusEl = document.createElement('div');
        statusEl.className = 'status ' + st.cls;
        statusEl.textContent = st.label;

        const etaEl = document.createElement('div');
        etaEl.className = 'eta ' + st.cls;
        etaEl.textContent = eta;

        row.appendChild(lineEl);
        row.appendChild(destEl);
        row.appendChild(statusEl);
        row.appendChild(etaEl);
        rowsEl.appendChild(row);
      }

      if (pageCount > 1) {
        for (let i = 0; i < pageCount; i++) {
          const d = document.createElement('span');
          d.className = 'dot' + (i === activePage ? ' active' : '');
          dotsEl.appendChild(d);
        }
      }
    }

    async function load() {
      const updatedEl = document.getElementById('updated');
      try {
        const res = await fetch(CFG.endpoint, { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        allRows = Array.isArray(data.d) ? data.d : [];
        const t = new Date();
        updatedEl.textContent = 'Aktualizacja: ' +
          String(t.getHours()).padStart(2, '0') + ':' +
          String(t.getMinutes()).padStart(2, '0') + ':' +
          String(t.getSeconds()).padStart(2, '0') +
          ' · Odjazdów: ' + allRows.length;
        render();
      } catch (err) {
        updatedEl.textContent = 'Błąd połączenia z API: ' + (err && err.message ? err.message : String(err));
      }
    }

    updateClock();
    setInterval(updateClock, 1000);
    load();
    setInterval(load, Math.max(10000, CFG.refreshMs));
    if (CFG.rowsPerPage > 0) {
      setInterval(() => {
        pageIdx += 1;
        render();
      }, Math.max(3000, CFG.pageMs));
    }
  </script>
</body>
</html>`;
}
