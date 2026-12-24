export interface LedViewPageOptions {
  title: string;
  subtitle: string;
  width: number;
  height: number;
  pageSec: number;
  fixedPage: number | null;
  previewBaseUrl: string;
  embed: boolean;
  showGrid: boolean;
  showMeta: boolean;
  bgColor: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function serializeConfig(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/'/g, '\\u0027')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function renderLedViewErrorPage(title: string, message: string): string {
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);
  return `<!doctype html>
<html lang="pl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background: #07090d;
      color: #e2e8f0;
      font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
    }
    .box {
      max-width: 440px;
      width: 100%;
      padding: 28px;
      border-radius: 14px;
      background: #0f131a;
      border: 1px solid #1e293b;
      text-align: center;
    }
    h1 { margin: 0 0 10px; font-size: 1.15rem; font-weight: 700; color: #f8fafc; }
    p { margin: 0; font-size: 0.9rem; line-height: 1.5; color: #94a3b8; }
    code { font-family: 'JetBrains Mono', ui-monospace, monospace; color: #fbbf24; }
  </style>
</head>
<body>
  <div class="box">
    <h1>${safeTitle}</h1>
    <p>${safeMessage}</p>
  </div>
</body>
</html>`;
}

export function renderLedViewPage(opts: LedViewPageOptions): string {
  const safeTitle = escapeHtml(opts.title);
  const safeSubtitle = escapeHtml(opts.subtitle);
  const safeBg = /^#[0-9a-fA-F]{6}$/.test(opts.bgColor) ? opts.bgColor : '#000000';
  const clientCfg = {
    previewBaseUrl: opts.previewBaseUrl,
    pageSec: Math.max(3, Math.min(60, opts.pageSec)),
    fixedPage: opts.fixedPage,
    width: Math.max(16, Math.min(128, opts.width)),
    height: Math.max(8, Math.min(32, opts.height)),
    embed: opts.embed,
    showGrid: opts.showGrid,
    showMeta: opts.showMeta,
  };

  return `<!doctype html>
<html lang="pl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle} — ipixel-depratures</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100%;
      background: #07090d;
      color: #f1f5f9;
      font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
    }
    body {
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: ${opts.embed ? '8px' : '24px'};
      gap: ${opts.embed ? '0' : '20px'};
    }
    .wrap {
      width: 100%;
      max-width: ${opts.embed ? '100%' : '1200px'};
      display: flex;
      flex-direction: column;
      gap: ${opts.embed ? '0' : '18px'};
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      padding: 0 4px;
    }
    .title-group h1 {
      margin: 0;
      font-size: clamp(1.1rem, 2.2vw, 1.5rem);
      font-weight: 700;
      letter-spacing: -0.02em;
      color: #f8fafc;
    }
    .title-group p {
      margin: 3px 0 0;
      font-size: 0.85rem;
      color: #94a3b8;
    }
    .clock {
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: clamp(1.1rem, 2.4vw, 1.65rem);
      font-weight: 600;
      color: #fbbf24;
      font-variant-numeric: tabular-nums;
    }
    .bezel {
      width: 100%;
      background: #0d1118;
      border: 1px solid #1e293b;
      border-radius: ${opts.embed ? '8px' : '16px'};
      padding: ${opts.embed ? '8px' : 'clamp(12px, 2.5vw, 24px)'};
      box-shadow: inset 0 2px 12px rgba(0, 0, 0, 0.7), 0 18px 40px rgba(0, 0, 0, 0.45);
    }
    .matrix-shell {
      position: relative;
      width: 100%;
      background: ${safeBg};
      border-radius: 6px;
      overflow: hidden;
      border: 1px solid #1f2937;
      aspect-ratio: ${clientCfg.width} / ${clientCfg.height};
    }
    .matrix-img {
      display: block;
      width: 100%;
      height: 100%;
      image-rendering: pixelated;
      image-rendering: crisp-edges;
      object-fit: fill;
    }
    .matrix-grid {
      position: absolute;
      inset: 0;
      pointer-events: none;
      background-image:
        linear-gradient(to right, rgba(7, 9, 13, 0.38) 1px, transparent 1px),
        linear-gradient(to bottom, rgba(7, 9, 13, 0.38) 1px, transparent 1px);
      background-size: calc(100% / ${clientCfg.width}) calc(100% / ${clientCfg.height});
    }
    .loading {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 0.85rem;
      color: #64748b;
      background: #05070a;
    }
    footer {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 0 4px;
      font-size: 0.8rem;
      color: #94a3b8;
    }
    .meta-line {
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-variant-numeric: tabular-nums;
      color: #cbd5e1;
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    button, a.btn {
      font: inherit;
      font-size: 0.78rem;
      font-weight: 500;
      padding: 6px 11px;
      border-radius: 7px;
      border: 1px solid #334155;
      background: #0f172a;
      color: #e2e8f0;
      text-decoration: none;
      cursor: pointer;
      transition: background 0.15s, border-color 0.15s;
    }
    button:hover, a.btn:hover {
      background: #1e293b;
      border-color: #475569;
    }
    button:disabled {
      opacity: 0.4;
      cursor: default;
    }
    .err {
      color: #fca5a5;
      font-size: 0.78rem;
      font-family: 'JetBrains Mono', ui-monospace, monospace;
    }
  </style>
</head>
<body>
  <div class="wrap">
    ${opts.embed ? '' : `<header>
      <div class="title-group">
        <h1>${safeTitle}</h1>
        <p>${safeSubtitle}</p>
      </div>
      <div class="clock" id="clock">--:--:--</div>
    </header>`}

    <div class="bezel">
      <div class="matrix-shell" id="matrixShell">
        <div class="loading" id="loadingOverlay">Ładowanie tablicy LED…</div>
        <img class="matrix-img" id="matrixImg" alt="Wizualizacja tablicy LED" style="display:none" />
        ${opts.showGrid ? '<div class="matrix-grid" id="matrixGrid"></div>' : ''}
      </div>
    </div>

    ${opts.embed || !opts.showMeta ? '' : `<footer>
      <div class="meta-line" id="metaLine">Oczekiwanie na dane…</div>
      <div class="err" id="errBox" hidden></div>
      <div class="controls">
        <button type="button" id="prevBtn" disabled>Poprzednia</button>
        <button type="button" id="pauseBtn">Pauza</button>
        <button type="button" id="nextBtn" disabled>Następna</button>
        <button type="button" id="gridBtn">${opts.showGrid ? 'Ukryj siatkę' : 'Pokaż siatkę'}</button>
        <a class="btn" id="embedLink" href="#">Pełny ekran</a>
      </div>
    </footer>`}
  </div>

  <script>
    (function () {
      const cfg = ${serializeConfig(clientCfg)};
      const imgEl = document.getElementById('matrixImg');
      const loadingEl = document.getElementById('loadingOverlay');
      const shellEl = document.getElementById('matrixShell');
      const clockEl = document.getElementById('clock');
      const metaEl = document.getElementById('metaLine');
      const errEl = document.getElementById('errBox');
      const prevBtn = document.getElementById('prevBtn');
      const nextBtn = document.getElementById('nextBtn');
      const pauseBtn = document.getElementById('pauseBtn');
      const gridBtn = document.getElementById('gridBtn');
      const embedLink = document.getElementById('embedLink');

      let currentPage = cfg.fixedPage !== null ? cfg.fixedPage : 0;
      let pageCount = 1;
      let pageSec = cfg.pageSec;
      let paused = false;
      let timerId = null;
      let currentObjectUrl = null;
      let inFlight = false;
      let gridVisible = cfg.showGrid;

      if (embedLink) {
        const u = new URL(window.location.href);
        u.searchParams.set('embed', '1');
        embedLink.href = u.pathname + u.search;
      }

      function updateClock() {
        if (!clockEl) return;
        const now = new Date();
        clockEl.textContent = now.toLocaleTimeString('pl-PL', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
      }
      updateClock();
      setInterval(updateClock, 1000);

      function buildPageUrl(page) {
        const sep = cfg.previewBaseUrl.indexOf('?') === -1 ? '?' : '&';
        return cfg.previewBaseUrl + sep + 'page=' + encodeURIComponent(String(page)) + '&_t=' + Date.now();
      }

      function scheduleNext(delayMs) {
        if (timerId) clearTimeout(timerId);
        if (paused) return;
        timerId = setTimeout(function () {
          if (cfg.fixedPage === null && pageCount > 1) {
            currentPage = (currentPage + 1) % pageCount;
          }
          loadFrame(currentPage);
        }, Math.max(3000, delayMs));
      }

      async function loadFrame(page) {
        if (inFlight) return;
        inFlight = true;
        try {
          const resp = await fetch(buildPageUrl(page), { cache: 'no-store' });
          if (!resp.ok) {
            throw new Error('HTTP ' + resp.status);
          }
          const hdrCount = Number.parseInt(resp.headers.get('X-Page-Count') || '1', 10) || 1;
          const hdrPage = Number.parseInt(resp.headers.get('X-Page-Index') || String(page), 10) || 0;
          const hdrSec = Number.parseInt(resp.headers.get('X-Page-Sec') || '', 10);
          const hdrFmt = (resp.headers.get('X-Format') || 'png').toUpperCase();
          const hdrFrames = Number.parseInt(resp.headers.get('X-Frame-Count') || '1', 10) || 1;
          const hdrDur = Number.parseInt(resp.headers.get('X-Duration-Ms') || '0', 10) || 0;
          const hdrDeps = Number.parseInt(resp.headers.get('X-Departures-Count') || '0', 10) || 0;

          const blob = await resp.blob();
          const nextUrl = URL.createObjectURL(blob);

          await new Promise(function (resolve, reject) {
            const tmp = new Image();
            tmp.onload = resolve;
            tmp.onerror = reject;
            tmp.src = nextUrl;
          });

          const prevUrl = currentObjectUrl;
          currentObjectUrl = nextUrl;
          imgEl.src = nextUrl;
          imgEl.style.display = 'block';
          if (loadingEl) loadingEl.style.display = 'none';
          if (prevUrl) URL.revokeObjectURL(prevUrl);

          if (imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0 && shellEl) {
            shellEl.style.aspectRatio = imgEl.naturalWidth + ' / ' + imgEl.naturalHeight;
            const grid = document.getElementById('matrixGrid');
            if (grid) {
              grid.style.backgroundSize =
                'calc(100% / ' + imgEl.naturalWidth + ') calc(100% / ' + imgEl.naturalHeight + ')';
            }
          }

          pageCount = Math.max(1, hdrCount);
          currentPage = hdrPage;
          if (Number.isFinite(hdrSec) && hdrSec >= 3 && hdrSec <= 60) {
            pageSec = hdrSec;
          }

          if (metaEl) {
            const durTxt = hdrFmt === 'GIF' && hdrDur > 0 ? ' (~' + (hdrDur / 1000).toFixed(1) + ' s)' : '';
            metaEl.textContent =
              'Strona ' + (currentPage + 1) + '/' + pageCount +
              ' · ' + imgEl.naturalWidth + '×' + imgEl.naturalHeight + ' px' +
              ' · ' + hdrFmt + ' (' + hdrFrames + ' kl.' + durTxt + ')' +
              ' · odjazdów: ' + hdrDeps;
          }
          if (prevBtn) prevBtn.disabled = pageCount <= 1 || cfg.fixedPage !== null;
          if (nextBtn) nextBtn.disabled = pageCount <= 1 || cfg.fixedPage !== null;
          if (errEl) {
            errEl.hidden = true;
            errEl.textContent = '';
          }

          const waitMs = hdrFmt === 'GIF' && hdrDur > 0
            ? Math.max(pageSec * 1000, hdrDur + 400)
            : (cfg.fixedPage !== null ? Math.max(10000, pageSec * 1000) : pageSec * 1000);
          scheduleNext(waitMs);
        } catch (err) {
          if (errEl) {
            errEl.hidden = false;
            errEl.textContent = 'Błąd odświeżania: ' + (err && err.message ? err.message : 'brak połączenia');
          }
          if (metaEl && !currentObjectUrl) {
            metaEl.textContent = 'Nie udało się pobrać obrazu tablicy.';
          }
          scheduleNext(8000);
        } finally {
          inFlight = false;
        }
      }

      if (prevBtn) {
        prevBtn.addEventListener('click', function () {
          if (pageCount <= 1) return;
          currentPage = (currentPage - 1 + pageCount) % pageCount;
          loadFrame(currentPage);
        });
      }
      if (nextBtn) {
        nextBtn.addEventListener('click', function () {
          if (pageCount <= 1) return;
          currentPage = (currentPage + 1) % pageCount;
          loadFrame(currentPage);
        });
      }
      if (pauseBtn) {
        pauseBtn.addEventListener('click', function () {
          paused = !paused;
          pauseBtn.textContent = paused ? 'Wznów' : 'Pauza';
          if (paused) {
            if (timerId) clearTimeout(timerId);
          } else {
            loadFrame(currentPage);
          }
        });
      }
      if (gridBtn) {
        gridBtn.addEventListener('click', function () {
          let grid = document.getElementById('matrixGrid');
          if (!grid && shellEl) {
            grid = document.createElement('div');
            grid.id = 'matrixGrid';
            grid.className = 'matrix-grid';
            shellEl.appendChild(grid);
          }
          gridVisible = !gridVisible;
          if (grid) grid.style.display = gridVisible ? 'block' : 'none';
          gridBtn.textContent = gridVisible ? 'Ukryj siatkę' : 'Pokaż siatkę';
        });
      }

      loadFrame(currentPage);
    })();
  </script>
</body>
</html>`;
}
