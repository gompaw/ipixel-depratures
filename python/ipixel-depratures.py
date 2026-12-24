#!/usr/bin/env python3
"""
ipixel-depratures — samodzielny serwer HTTP w czystym Pythonie (bez pip install!).

Uruchomienie:
    python3 ipixel-depratures.py                  # http://0.0.0.0:8080
    python3 ipixel-depratures.py --port 5000      # własny port

Obsługuje:
  - 42 miasta Polski (api.zbiorkom.live + rozklady.lodz.pl num:/id: + fallback kiedyprzyjedzie.pl)
  - Prosty panel webowy pod GET /
  - Samodzielną, auto-odświeżaną tablicę HTML pod GET /board (4 motywy + download=1)
  - Uproszczone API BLE pod GET /api/ble (json | compact | text | csv)
  - Klatki PNG, animowany GIF89a z przewijaniem oraz gotowe pakiety binarne iPixel Color BLE
    pod GET /api/esp32/png, /api/esp32/gif, /api/esp32/preview, /api/esp32/packet
"""

from __future__ import annotations

import argparse
import csv
import html
import io
import json
import re
import struct
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

# ==============================================================================
# KONFIGURACJA MIAST I CACHE
# ==============================================================================

CITIES: list[dict[str, str]] = [
    {"id": "legnica", "label": "Legnica", "source": "zbiorkom", "defaultStopId": "dworcowa-pkp01-5zkwi"},
    {"id": "lodz", "label": "Łódź", "source": "zbiorkom+lodz", "defaultStopId": "piotrkowska-centrum0543-fjh8k"},
    {"id": "bielskoBiala", "label": "Bielsko-Biała", "source": "zbiorkom", "defaultStopId": "3-maja-dworzec2-1lmae"},
    {"id": "pkp", "label": "Pociągi (PKP · cała Polska)", "source": "zbiorkom", "defaultStopId": "wroclaw-glowny-1c48j"},
    {"id": "warsaw", "label": "Warszawa", "source": "zbiorkom"},
    {"id": "krakow", "label": "Kraków", "source": "zbiorkom"},
    {"id": "wroclaw", "label": "Wrocław", "source": "zbiorkom"},
    {"id": "poznan", "label": "Poznań", "source": "zbiorkom"},
    {"id": "gdynia", "label": "Gdynia", "source": "zbiorkom"},
    {"id": "tricity", "label": "Trójmiasto", "source": "zbiorkom"},
    {"id": "lublin", "label": "Lublin", "source": "zbiorkom"},
    {"id": "kielce", "label": "Kielce", "source": "zbiorkom"},
    {"id": "bialystok", "label": "Białystok", "source": "zbiorkom"},
    {"id": "bydgoszcz", "label": "Bydgoszcz", "source": "zbiorkom"},
    {"id": "torun", "label": "Toruń", "source": "zbiorkom"},
    {"id": "szczecin", "label": "Szczecin", "source": "zbiorkom"},
    {"id": "rzeszow", "label": "Rzeszów", "source": "zbiorkom"},
    {"id": "olsztyn", "label": "Olsztyn", "source": "zbiorkom"},
    {"id": "opole", "label": "Opole", "source": "zbiorkom"},
    {"id": "radom", "label": "Radom", "source": "zbiorkom"},
    {"id": "czestochowa", "label": "Częstochowa", "source": "zbiorkom"},
    {"id": "gzm", "label": "Metropolia GZM", "source": "zbiorkom"},
    {"id": "elblag", "label": "Elbląg", "source": "zbiorkom"},
    {"id": "gorzow", "label": "Gorzów Wielkopolski", "source": "zbiorkom"},
    {"id": "kalisz", "label": "Kalisz", "source": "zbiorkom"},
    {"id": "konin", "label": "Konin", "source": "zbiorkom"},
    {"id": "koszalin", "label": "Koszalin", "source": "zbiorkom"},
    {"id": "krosno", "label": "Krosno", "source": "zbiorkom"},
    {"id": "kutno", "label": "Kutno", "source": "zbiorkom"},
    {"id": "leszno", "label": "Leszno", "source": "zbiorkom"},
    {"id": "mielec", "label": "Mielec", "source": "zbiorkom"},
    {"id": "oswiecim", "label": "Oświęcim", "source": "zbiorkom"},
    {"id": "pila", "label": "Piła", "source": "zbiorkom"},
    {"id": "plock", "label": "Płock", "source": "zbiorkom"},
    {"id": "przemysl", "label": "Przemyśl", "source": "zbiorkom"},
    {"id": "rybnik", "label": "Rybnik & Jastrzębie-Zdrój", "source": "zbiorkom"},
    {"id": "siedlce", "label": "Siedlce", "source": "zbiorkom"},
    {"id": "suwalki", "label": "Suwałki", "source": "zbiorkom"},
    {"id": "tarnow", "label": "Tarnów", "source": "zbiorkom"},
    {"id": "walbrzych", "label": "Wałbrzych", "source": "zbiorkom"},
    {"id": "zakopane", "label": "Zakopane", "source": "zbiorkom"},
    {"id": "zielonaGora", "label": "Zielona Góra", "source": "zbiorkom"},
    {"id": "zywiec", "label": "Żywiec", "source": "zbiorkom"},
]

ZBIORKOM_CITY_MAP: dict[str, dict[str, str]] = {c["id"].lower(): c for c in CITIES}

CITY_ALIASES: dict[str, str] = {
    "leg": "legnica",
    "warszawa": "warsaw",
    "wawa": "warsaw",
    "waw": "warsaw",
    "poznań": "poznan",
    "wrocław": "wroclaw",
    "kraków": "krakow",
    "łódź": "lodz",
    "lodz": "lodz",
    "bielsko-biała": "bielskoBiala",
    "bielsko-biala": "bielskoBiala",
    "bielsko biała": "bielskoBiala",
    "bielsko biala": "bielskoBiala",
    "bielskobiala": "bielskoBiala",
    "bielsko": "bielskoBiala",
    "pkp": "pkp",
    "pociągi": "pkp",
    "pociagi": "pkp",
    "kolej": "pkp",
    "train": "pkp",
    "trains": "pkp",
    "gdansk": "tricity",
    "gdańsk": "tricity",
    "trojmiasto": "tricity",
    "trójmiasto": "tricity",
    "zielona góra": "zielonaGora",
    "zielona gora": "zielonaGora",
    "gorzów": "gorzow",
    "białystok": "bialystok",
    "toruń": "torun",
    "rzeszów": "rzeszow",
    "częstochowa": "czestochowa",
    "elbląg": "elblag",
    "płock": "plock",
    "piła": "pila",
    "przemyśl": "przemysl",
    "suwałki": "suwalki",
    "tarnów": "tarnow",
    "wałbrzych": "walbrzych",
    "oświęcim": "oswiecim",
    "żywiec": "zywiec",
}

POLISH_TRANS = str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ", "acelnoszzACELNOSZZ")
POLISH_UPPER_MAP = {
    "Ą": "A", "Ć": "C", "Ę": "E", "Ł": "L", "Ń": "N",
    "Ó": "O", "Ś": "S", "Ź": "Z", "Ż": "Z",
}

SAFE_CITY_RE = re.compile(r"^[a-zA-Z0-9-]{2,40}$")
SAFE_STOP_ID_RE = re.compile(r"^[a-zA-Z0-9:_-]{1,120}$")
HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

USER_AGENT = "ipixel-depratures-Python/1.0"
STOPS_CACHE_TTL_S = 30 * 60
DEPS_CACHE_TTL_S = 10

_cache_lock = threading.Lock()
_stops_cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}
_deps_cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}


# ==============================================================================
# CZCIONKA BITMAPOWA 4×6 Z POLSKIMI ZNAKAMI
# ==============================================================================

FONT_4X6: dict[str, list[str]] = {
    "A": ["0110", "1001", "1111", "1001", "1001", "0000"],
    "Ą": ["0110", "1001", "1111", "1001", "1001", "0010"],
    "B": ["1110", "1001", "1110", "1001", "1110", "0000"],
    "C": ["0111", "1000", "1000", "1000", "0111", "0000"],
    "Ć": ["0010", "0111", "1000", "1000", "0111", "0000"],
    "D": ["1110", "1001", "1001", "1001", "1110", "0000"],
    "E": ["1111", "1000", "1110", "1000", "1111", "0000"],
    "Ę": ["1111", "1000", "1110", "1000", "1111", "0010"],
    "F": ["1111", "1000", "1110", "1000", "1000", "0000"],
    "G": ["0111", "1000", "1011", "1001", "0111", "0000"],
    "H": ["1001", "1001", "1111", "1001", "1001", "0000"],
    "I": ["111", "010", "010", "010", "111", "000"],
    "J": ["0011", "0001", "0001", "1001", "0110", "0000"],
    "K": ["1001", "1010", "1100", "1010", "1001", "0000"],
    "L": ["1000", "1000", "1000", "1000", "1111", "0000"],
    "Ł": ["0100", "0110", "1100", "0100", "0111", "0000"],
    "M": ["10001", "11011", "10101", "10001", "10001", "00000"],
    "N": ["1001", "1101", "1011", "1001", "1001", "0000"],
    "Ń": ["0010", "1001", "1101", "1011", "1001", "0000"],
    "O": ["0110", "1001", "1001", "1001", "0110", "0000"],
    "Ó": ["0010", "0110", "1001", "1001", "0110", "0000"],
    "P": ["1110", "1001", "1110", "1000", "1000", "0000"],
    "Q": ["0110", "1001", "1001", "1011", "0111", "0000"],
    "R": ["1110", "1001", "1110", "1010", "1001", "0000"],
    "S": ["0111", "1000", "0110", "0001", "1110", "0000"],
    "Ś": ["0010", "0111", "1000", "0110", "1110", "0000"],
    "T": ["111", "010", "010", "010", "010", "000"],
    "U": ["1001", "1001", "1001", "1001", "0110", "0000"],
    "V": ["1001", "1001", "1001", "0110", "0110", "0000"],
    "W": ["10001", "10001", "10101", "11011", "10001", "00000"],
    "X": ["1001", "0110", "0110", "0110", "1001", "0000"],
    "Y": ["101", "101", "010", "010", "010", "000"],
    "Z": ["1111", "0010", "0100", "1000", "1111", "0000"],
    "Ź": ["0010", "1111", "0010", "0100", "1111", "0000"],
    "Ż": ["0100", "1111", "0010", "0100", "1111", "0000"],
    "0": ["0110", "1001", "1001", "1001", "0110", "0000"],
    "1": ["010", "110", "010", "010", "111", "000"],
    "2": ["1110", "0001", "0110", "1000", "1111", "0000"],
    "3": ["1110", "0001", "0110", "0001", "1110", "0000"],
    "4": ["1001", "1001", "1111", "0001", "0001", "0000"],
    "5": ["1111", "1000", "1110", "0001", "1110", "0000"],
    "6": ["0111", "1000", "1110", "1001", "0110", "0000"],
    "7": ["1111", "0001", "0010", "0100", "0100", "0000"],
    "8": ["0110", "1001", "0110", "1001", "0110", "0000"],
    "9": ["0110", "1001", "0111", "0001", "1110", "0000"],
    ":": ["0", "1", "0", "1", "0", "0"],
    ".": ["0", "0", "0", "0", "1", "0"],
    ",": ["00", "00", "00", "01", "10", "00"],
    "!": ["1", "1", "1", "0", "1", "0"],
    "?": ["1110", "0001", "0110", "0000", "0100", "0000"],
    "-": ["000", "000", "111", "000", "000", "000"],
    "+": ["000", "010", "111", "010", "000", "000"],
    "/": ["001", "001", "010", "100", "100", "000"],
    "%": ["101", "001", "010", "100", "101", "000"],
    "'": ["1", "1", "0", "0", "0", "0"],
    '"': ["101", "101", "000", "000", "000", "000"],
    "<": ["001", "010", "100", "010", "001", "000"],
    " ": ["00", "00", "00", "00", "00", "00"],
}

# Paleta 8 kolorów (indeksy 0..7) pod 3-bitową tabelę kolorów GIF89a
PALETTE: list[tuple[int, int, int]] = [
    (0, 0, 0),       # 0: tło
    (255, 170, 0),   # 1: linia
    (255, 255, 255), # 2: kierunek
    (0, 255, 136),   # 3: na żywo
    (255, 204, 68),  # 4: rozkład
    (255, 85, 85),   # 5: opóźnienie >= 3 min
    (0, 229, 255),   # 6: aktywna kropka
    (51, 85, 102),   # 7: nieaktywna kropka
]
IDX_BG, IDX_LINE, IDX_DEST, IDX_LIVE, IDX_SCHED, IDX_DELAY, IDX_DOT_ACTIVE, IDX_DOT_IDLE = range(8)


def _get_glyph(ch: str) -> list[str]:
    if ch in FONT_4X6:
        return FONT_4X6[ch]
    fallback = POLISH_UPPER_MAP.get(ch, "")
    return FONT_4X6.get(fallback, FONT_4X6[" "])


def measure_4x6(text: str, spacing: int = 1) -> int:
    upper = text.upper()
    if not upper:
        return 0
    return sum(len(_get_glyph(ch)[0]) for ch in upper) + spacing * (len(upper) - 1)


def draw_4x6_indexed(
    buf: bytearray,
    width: int,
    height: int,
    start_x: int,
    start_y: int,
    text: str,
    color_idx: int,
    clip_left: int = 0,
    clip_right: int | None = None,
    spacing: int = 1,
) -> None:
    if clip_right is None:
        clip_right = width
    cur_x = start_x
    for ch in text.upper():
        glyph = _get_glyph(ch)
        gw = len(glyph[0])
        for gy, row in enumerate(glyph):
            py = start_y + gy
            if py < 0 or py >= height:
                continue
            for gx in range(gw):
                if row[gx] != "1":
                    continue
                px = cur_x + gx
                if px < clip_left or px >= clip_right or px < 0 or px >= width:
                    continue
                buf[py * width + px] = color_idx
        cur_x += gw + spacing


# ==============================================================================
# POMOCNICZE FUNKCJE DANYCH ROZKŁADOWYCH
# ==============================================================================

def strip_polish(text: str) -> str:
    return text.translate(POLISH_TRANS)


def normalize_city(raw: str) -> str:
    trimmed = (raw or "").strip()
    if not trimmed:
        return ""
    low = trimmed.lower()
    if low in CITY_ALIASES:
        return CITY_ALIASES[low]
    if low in ZBIORKOM_CITY_MAP:
        return ZBIORKOM_CITY_MAP[low]["id"]
    return low if SAFE_CITY_RE.match(trimmed) else ""


def get_city_label(city_id: str) -> str:
    info = ZBIORKOM_CITY_MAP.get(city_id.lower())
    return info["label"] if info else city_id


def is_zbiorkom_city(city_id: str) -> bool:
    return city_id.lower() in ZBIORKOM_CITY_MAP


def parse_list_param(raw: str | None, max_items: int = 12) -> list[str]:
    if not raw:
        return []
    parts = [x.strip() for x in raw.replace(";", ",").split(",") if x.strip()]
    return parts[:max_items]


def clamp_int(val: Any, fallback: int, min_v: int, max_v: int) -> int:
    try:
        n = int(str(val).strip())
    except (TypeError, ValueError):
        return fallback
    return max(min_v, min(max_v, n))


def parse_eta_minutes(eta: str) -> int:
    s = (eta or "").strip().lower()
    if not s or s in ("?", "—", "-"):
        return 10_000
    if s.startswith("<"):
        return 0
    digits = "".join(ch for ch in s if ch.isdigit())
    return int(digits) if digits else 10_000


def eta_from_seconds(sec_val: int) -> str:
    mins = max(0, sec_val // 60)
    return "<1m" if mins == 0 else f"{mins}m"


def _http_get_text(url: str, accept: str = "application/json", timeout: float = 10.0) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": accept})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def _extract_xml_attr(attrs: str, name: str) -> str:
    m = re.search(rf'\b{name}\s*=\s*"([^"]*)"', attrs)
    return html.unescape(m.group(1)).strip() if m else ""


def load_stops(raw_city: str) -> tuple[str, str, list[dict[str, Any]]]:
    city = normalize_city(raw_city)
    if not city:
        raise ValueError("Nieprawidłowa nazwa miasta.")
    if not is_zbiorkom_city(city):
        raise ValueError(f'Miasto „{raw_city}” nie udostępnia publicznej listy przystanków.')

    now = time.time()
    with _cache_lock:
        cached = _stops_cache.get(city)
        if cached and cached[0] > now:
            return city, get_city_label(city), cached[1]

    url = f"https://api.zbiorkom.live/api6-open/{urllib.parse.quote(city)}/stops"
    data = json.loads(_http_get_text(url, "application/json", 15.0))
    raw_stops = data.get("stops") if isinstance(data, dict) else []
    result: list[dict[str, Any]] = []

    for s in raw_stops or []:
        if not isinstance(s, list) or len(s) < 3:
            continue
        sid = str(s[0] or "").strip()
        name = str(s[2] or "").strip()
        code = str(s[3] or "").strip() if len(s) > 3 else ""
        if not sid or not name:
            continue
        coords = s[4] if len(s) > 4 and isinstance(s[4], list) and len(s[4]) >= 2 else None
        lon = coords[0] if coords and isinstance(coords[0], (int, float)) else None
        lat = coords[1] if coords and isinstance(coords[1], (int, float)) else None
        line_set: set[str] = set()
        if len(s) > 8 and isinstance(s[8], list):
            for ln in s[8]:
                if isinstance(ln, list) and ln:
                    val = str(ln[2] if len(ln) > 2 else ln[0]).strip()
                    if val:
                        line_set.add(val)
                elif isinstance(ln, dict):
                    val = str(ln.get("name") or ln.get("id") or "").strip()
                    if val:
                        line_set.add(val)
        lines = sorted(line_set, key=lambda x: (len(x), x.lower()))
        item: dict[str, Any] = {"id": sid, "name": name, "code": code, "lines": lines}
        if lat is not None and lon is not None:
            item["lat"] = lat
            item["lon"] = lon
        result.append(item)

    result.sort(key=lambda x: (x["name"].lower(), x["code"].lower()))
    with _cache_lock:
        _stops_cache[city] = (now + STOPS_CACHE_TTL_S, result)
    return city, get_city_label(city), result


def _fetch_zbiorkom_stop(city: str, stop_id: str) -> list[dict[str, Any]]:
    url = f"https://api.zbiorkom.live/api6-open/{urllib.parse.quote(city)}/stops/{urllib.parse.quote(stop_id)}"
    data = json.loads(_http_get_text(url, "application/json", 10.0))
    now_ms = time.time() * 1000.0
    parsed: list[dict[str, Any]] = []

    for dep in (data.get("departures") or []) if isinstance(data, dict) else []:
        if not isinstance(dep, dict) or dep.get("isCancelled"):
            continue
        trip = dep.get("trip") if isinstance(dep.get("trip"), dict) else {}
        route = trip.get("route") if isinstance(trip.get("route"), dict) else {}
        line = str(route.get("name") or route.get("id") or "").strip()
        if not line:
            continue
        dest = str(trip.get("headsign") or "").strip()
        if not dest and isinstance(trip.get("destination"), dict):
            dest = str(trip["destination"].get("name") or "").strip()

        is_live = bool(dep.get("isRealtime"))
        # api.zbiorkom.live zwraca delay w milisekundach!
        delay_ms = float(dep.get("delay") or 0)
        delay_sec = round(delay_ms / 1000.0)
        sched_ms = float(dep.get("scheduledDeparture") or 0)
        raw_color = str(route.get("color") or "")
        color = raw_color if HEX_COLOR_RE.match(raw_color) else "#f59e0b"

        eta = "?"
        eta_min = 10_000
        if sched_ms > 0:
            eta_ms = sched_ms + delay_ms
            if eta_ms < now_ms - 60_000:
                continue
            eta_min = max(0, int((eta_ms - now_ms) // 60_000))
            eta = "<1m" if eta_min == 0 else f"{eta_min}m"

        parsed.append({
            "line": line, "dest": dest, "eta": eta, "etaMin": eta_min,
            "isLive": is_live, "delaySec": delay_sec, "stopId": stop_id, "color": color,
        })
    return parsed


def _fetch_lodz_stop(stop_id: str) -> list[dict[str, Any]]:
    low = stop_id.lower()
    if not (stop_id.isdigit() or low.startswith("num:") or low.startswith("id:")):
        return _fetch_zbiorkom_stop("lodz", stop_id)

    if low.startswith("id:"):
        param = f"busStopId={urllib.parse.quote(stop_id[3:])}"
    elif low.startswith("num:"):
        param = f"busStopNum={urllib.parse.quote(stop_id[4:])}"
    else:
        param = f"busStopNum={urllib.parse.quote(stop_id)}"

    url = f"https://rozklady.lodz.pl/Home/GetTimetableReal?{param}"
    text = _http_get_text(url, "application/xml,text/xml,application/json", 10.0).strip()
    parsed: list[dict[str, Any]] = []

    if text.startswith("<"):
        for r_match in re.finditer(r"<R\b([^>]*)>([\s\S]*?)</R>", text):
            r_attrs, r_body = r_match.group(1), r_match.group(2)
            line = _extract_xml_attr(r_attrs, "nr")
            if not line:
                continue
            dest = _extract_xml_attr(r_attrs, "dir")
            s_match = re.search(r"<S\b([^>]*?)/?>", r_body)
            if not s_match:
                continue
            s_attrs = s_match.group(1)
            sec_raw = _extract_xml_attr(s_attrs, "s")
            eta, eta_min = "?", 10_000
            if sec_raw != "":
                try:
                    sec_val = int(sec_raw)
                    if sec_val < -60:
                        continue
                    eta_min = max(0, sec_val // 60)
                    eta = eta_from_seconds(sec_val)
                except ValueError:
                    eta = _extract_xml_attr(s_attrs, "t") or "?"
                    eta_min = parse_eta_minutes(eta)
            else:
                eta = _extract_xml_attr(s_attrs, "t") or "?"
                eta_min = parse_eta_minutes(eta)

            m_attr = _extract_xml_attr(s_attrs, "m")
            nb_attr = _extract_xml_attr(s_attrs, "nb")
            is_live = m_attr in ("1", "2") or bool(nb_attr)
            vt = _extract_xml_attr(r_attrs, "vt")
            color = "#d97706" if vt == "T" else "#0284c7"
            parsed.append({
                "line": line, "dest": dest, "eta": eta, "etaMin": eta_min,
                "isLive": is_live, "delaySec": 0, "stopId": stop_id, "color": color,
            })
        return parsed

    data = json.loads(text)
    rows = data if isinstance(data, list) else (data.get("departures") if isinstance(data, dict) else [])
    for r in rows or []:
        if not isinstance(r, dict):
            continue
        line = str(r.get("line") or r.get("nr") or "").strip()
        if not line:
            continue
        dest = str(r.get("direction") or r.get("dir") or "").strip()
        sec = r.get("seconds", r.get("s"))
        if isinstance(sec, (int, float)):
            if sec < -60:
                continue
            eta_min = max(0, int(sec) // 60)
            eta = eta_from_seconds(int(sec))
        else:
            eta = str(r.get("time") or "?").strip()
            eta_min = parse_eta_minutes(eta)
        parsed.append({
            "line": line, "dest": dest, "eta": eta, "etaMin": eta_min,
            "isLive": bool(r.get("isRealtime")), "delaySec": 0, "stopId": stop_id, "color": "#0284c7",
        })
    return parsed


def _fetch_kiedyprzyjedzie_stop(city: str, stop_id: str) -> list[dict[str, Any]]:
    if not SAFE_CITY_RE.match(city):
        raise ValueError("Nieprawidłowa nazwa miasta.")
    url = f"https://{urllib.parse.quote(city)}.kiedyprzyjedzie.pl/api/departures/{urllib.parse.quote(stop_id)}"
    data = json.loads(_http_get_text(url, "application/json", 8.0))
    now_sec = int(time.time())
    parsed: list[dict[str, Any]] = []

    for r in (data.get("rows") or []) if isinstance(data, dict) else []:
        if not isinstance(r, dict):
            continue
        line = str(r.get("line_name") or r.get("line") or "").strip()
        if not line:
            continue
        dest = str(r.get("direction_name") or r.get("direction") or "").strip()
        raw_time = r.get("time")
        is_live = bool(r.get("realtime") or r.get("isRealtime") or r.get("live"))
        delay_sec = int(r.get("delay") or 0)
        if isinstance(raw_time, (int, float)):
            eta_min = max(0, int((raw_time - now_sec) // 60)) if raw_time > 1_000_000_000 else max(0, int(raw_time // 60))
            eta = "<1m" if eta_min == 0 else f"{eta_min}m"
        else:
            eta = str(raw_time or "").strip() or "?"
            eta_min = parse_eta_minutes(eta)
        parsed.append({
            "line": line, "dest": dest, "eta": eta, "etaMin": eta_min,
            "isLive": is_live, "delaySec": delay_sec, "stopId": stop_id, "color": "#f59e0b",
        })
    return parsed


def _fetch_single_stop_cached(city: str, stop_id: str) -> list[dict[str, Any]]:
    key = f"{city}:{stop_id}"
    now = time.time()
    with _cache_lock:
        cached = _deps_cache.get(key)
        if cached and cached[0] > now:
            return cached[1]

    if city == "lodz":
        rows = _fetch_lodz_stop(stop_id)
    elif is_zbiorkom_city(city):
        rows = _fetch_zbiorkom_stop(city, stop_id)
    else:
        rows = _fetch_kiedyprzyjedzie_stop(city, stop_id)

    with _cache_lock:
        _deps_cache[key] = (now + DEPS_CACHE_TTL_S, rows)
    return rows


def get_departures(
    city_raw: str,
    stops: list[str],
    lines: list[str] | None = None,
    max_min: int = 60,
    limit: int = 12,
) -> dict[str, Any]:
    city = normalize_city(city_raw)
    if not city:
        raise ValueError("Nieprawidłowa nazwa miasta.")
    stop_ids = [s for s in stops if SAFE_STOP_ID_RE.match(s)]
    if not stop_ids:
        raise ValueError("Podaj co najmniej jeden poprawny identyfikator przystanku.")

    line_filter = {l.strip() for l in (lines or []) if l.strip()}
    max_min = clamp_int(max_min, 60, 0, 240)
    limit = clamp_int(limit, 12, 1, 40)

    merged: list[dict[str, Any]] = []
    errors: list[str] = []
    for sid in stop_ids:
        try:
            merged.extend(_fetch_single_stop_cached(city, sid))
        except Exception as exc:
            errors.append(f"{sid}: {exc}")

    filtered = [
        row for row in merged
        if (not line_filter or row["line"] in line_filter)
        and (max_min == 0 or row["etaMin"] <= max_min)
    ]
    filtered.sort(key=lambda r: (r["etaMin"], len(r["line"]), r["line"].lower()))

    seen: set[str] = set()
    unique: list[dict[str, Any]] = []
    for row in filtered:
        key = f'{row["line"]}|{row["dest"]}|{row["eta"]}'
        if key in seen:
            continue
        seen.add(key)
        unique.append(row)
        if len(unique) >= limit:
            break

    if errors and not unique and not merged:
        raise RuntimeError("; ".join(errors[:3]))

    now = datetime.now(timezone.utc)
    return {
        "city": city,
        "cityLabel": get_city_label(city),
        "stops": stop_ids,
        "lines": sorted(line_filter),
        "maxMin": max_min,
        "updatedAt": int(now.timestamp()),
        "updatedIso": now.isoformat().replace("+00:00", "Z"),
        "count": len(unique),
        "departures": unique,
        "errors": errors,
    }


# ==============================================================================
# GENERATOR PNG, ANIMOWANEGO GIF89a (LZW) I PAKIETÓW BLE iPIXEL COLOR
# ==============================================================================

def _scaled_palette(brightness: float) -> list[tuple[int, int, int]]:
    return [
        (round(r * brightness), round(g * brightness), round(b * brightness))
        for r, g, b in PALETTE
    ]


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def encode_rgb_png(indexed: bytearray, width: int, height: int, palette: list[tuple[int, int, int]]) -> bytes:
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    raw = bytearray()
    for y in range(height):
        raw.append(0)  # filter None
        row_start = y * width
        for x in range(width):
            r, g, b = palette[indexed[row_start + x]]
            raw.extend((r, g, b))
    idat = zlib.compress(bytes(raw), level=6)
    return b"\x89PNG\r\n\x1a\n" + _png_chunk(b"IHDR", ihdr) + _png_chunk(b"IDAT", idat) + _png_chunk(b"IEND", b"")


def _lzw_encode_gif(indices: bytearray, min_code_size: int = 3) -> bytes:
    clear_code = 1 << min_code_size
    eoi_code = clear_code + 1
    out_bytes = bytearray()
    bit_buf = 0
    bit_count = 0

    def emit(code: int, width: int) -> None:
        nonlocal bit_buf, bit_count
        bit_buf |= code << bit_count
        bit_count += width
        while bit_count >= 8:
            out_bytes.append(bit_buf & 0xFF)
            bit_buf >>= 8
            bit_count -= 8

    code_size = min_code_size + 1
    next_code = eoi_code + 1
    table: dict[int, int] = {}

    emit(clear_code, code_size)
    if indices:
        prefix = indices[0]
        for k in indices[1:]:
            key = (prefix << 8) | k
            hit = table.get(key)
            if hit is not None:
                prefix = hit
            else:
                emit(prefix, code_size)
                if next_code < 4096:
                    table[key] = next_code
                    if next_code == (1 << code_size) and code_size < 12:
                        code_size += 1
                    next_code += 1
                else:
                    emit(clear_code, code_size)
                    table.clear()
                    code_size = min_code_size + 1
                    next_code = eoi_code + 1
                prefix = k
        emit(prefix, code_size)
    emit(eoi_code, code_size)
    if bit_count > 0:
        out_bytes.append(bit_buf & 0xFF)

    blocks = bytearray()
    for i in range(0, len(out_bytes), 255):
        chunk = out_bytes[i : i + 255]
        blocks.append(len(chunk))
        blocks.extend(chunk)
    blocks.append(0)
    return bytes(blocks)


def encode_indexed_gif(
    frames: list[bytearray],
    width: int,
    height: int,
    palette: list[tuple[int, int, int]],
    frame_ms: int,
) -> bytes:
    delay_cs = max(2, min(6000, round(frame_ms / 10)))
    parts: list[bytes] = [
        b"GIF89a",
        struct.pack("<HHBBB", width, height, 0b10100010, 0, 0),
        b"".join(bytes(c) for c in palette[:8]),
    ]
    if len(frames) > 1:
        parts.append(b"\x21\xff\x0bNETSCAPE2.0\x03\x01\x00\x00\x00")
    for frame in frames:
        parts.append(struct.pack("<BBBBHBB", 0x21, 0xF9, 0x04, 0x04, delay_cs, 0, 0))
        parts.append(struct.pack("<BHHHHB", 0x2C, 0, 0, width, height, 0))
        parts.append(b"\x03" + _lzw_encode_gif(frame, 3))
    parts.append(b"\x3b")
    return b"".join(parts)


def _format_led_eta(eta: str) -> str:
    s = (eta or "").strip()
    if s.lower().endswith("m"):
        return s[:-1] + "'"
    return s[:5]


def _eta_idx(dep: dict[str, Any]) -> int:
    if dep["isLive"] and dep["delaySec"] >= 180:
        return IDX_DELAY
    return IDX_LIVE if dep["isLive"] else IDX_SCHED


def _compute_scroll_offsets(max_overflow: int, max_frames: int) -> list[int]:
    step = 1
    while (max_overflow // step) + 12 > max_frames and step < 6:
        step += 1
    offsets = list(range(0, max_overflow + 1, step)) or [0]
    if offsets[-1] != max_overflow:
        offsets.append(max_overflow)
    hold = max(4, len(offsets) // 5)
    seq = [offsets[0]] * hold + offsets + [offsets[-1]] * hold
    return seq[: max(2, max_frames)]


def _paint_led_frame(
    layouts: list[dict[str, Any]],
    width: int,
    height: int,
    page: int,
    page_count: int,
    offset: int,
) -> bytearray:
    buf = bytearray(width * height)
    if not layouts:
        draw_4x6_indexed(buf, width, height, 0, 1 if height >= 16 else 0, "--", IDX_LINE)
        draw_4x6_indexed(buf, width, height, 12, 1 if height >= 16 else 0, "BRAK", IDX_DEST)
        return buf

    for row in layouts:
        draw_4x6_indexed(buf, width, height, 0, row["y"], row["line"], IDX_LINE)
        draw_4x6_indexed(buf, width, height, row["eta_x"], row["y"], row["eta"], row["eta_idx"])
        if row["dest"] and row["max_dest_w"] > 0:
            row_off = max(0, min(offset, row["overflow"])) if row["overflow"] > 0 else 0
            draw_4x6_indexed(
                buf, width, height, row["dest_x"] - row_off, row["y"],
                row["dest"], IDX_DEST, row["dest_x"], row["dest_x"] + row["max_dest_w"],
            )

    if page_count > 1:
        n = min(page_count, max(1, (width + 1) // 2))
        start_x = max(0, (width - (n * 2 - 1)) // 2)
        py = height - 1
        for i in range(n):
            px = start_x + i * 2
            if 0 <= px < width:
                buf[py * width + px] = IDX_DOT_ACTIVE if i == page % n else IDX_DOT_IDLE
    return buf


def render_departure_led_media(
    departures: list[dict[str, Any]],
    width: int = 64,
    height: int = 16,
    page: int = 0,
    brightness: int = 100,
    max_pages: int = 4,
    scroll: bool = True,
    frame_ms: int = 160,
    max_frames: int = 36,
    offset: int = 0,
    force_format: str | None = None,
) -> dict[str, Any]:
    width = clamp_int(width, 64, 16, 128)
    height = clamp_int(height, 16, 8, 32)
    b = max(0.05, min(1.0, clamp_int(brightness, 100, 5, 100) / 100.0))
    max_pages = clamp_int(max_pages, 4, 1, 8)
    frame_ms = clamp_int(frame_ms, 160, 60, 500)
    max_frames = clamp_int(max_frames, 36, 4, 60)

    capped = departures[: max_pages * 2]
    page_count = max(1, (len(capped) + 1) // 2)
    active_page = page % page_count
    rows = capped[active_page * 2 : active_page * 2 + 2]

    y_positions = [1, 8] if height >= 16 else [0, max(6, height // 2)]
    layouts: list[dict[str, Any]] = []
    max_overflow = 0
    for idx, dep in enumerate(rows):
        line_str = dep["line"][:3]
        eta_str = _format_led_eta(dep["eta"])
        lw = measure_4x6(line_str)
        ew = measure_4x6(eta_str)
        eta_x = max(lw + 2, width - ew)
        dest_x = lw + 2
        max_dest_w = max(0, eta_x - dest_x - 1)
        dest = (dep["dest"] or "").strip().upper()
        dw = measure_4x6(dest) if dest else 0
        overflow = max(0, dw - max_dest_w) if max_dest_w > 0 else 0
        max_overflow = max(max_overflow, overflow)
        layouts.append({
            "y": y_positions[min(idx, len(y_positions) - 1)],
            "line": line_str, "eta": eta_str, "eta_idx": _eta_idx(dep),
            "dest": dest, "eta_x": eta_x, "dest_x": dest_x,
            "max_dest_w": max_dest_w, "overflow": overflow,
        })

    palette = _scaled_palette(b)
    wants_scroll = scroll and max_overflow > 2
    use_gif = force_format == "gif" or (force_format != "png" and wants_scroll)

    if not use_gif:
        frame = _paint_led_frame(layouts, width, height, active_page, page_count, max(0, offset))
        data = encode_rgb_png(frame, width, height, palette)
        return {
            "data": data, "format": "png", "mime": "image/png",
            "frameCount": 1, "frameMs": 0, "durationMs": 0,
            "page": active_page, "pageCount": page_count,
            "departuresCount": len(capped), "overflowPx": max_overflow,
        }

    offsets = _compute_scroll_offsets(max_overflow, max_frames) if wants_scroll else [0]
    frames = [_paint_led_frame(layouts, width, height, active_page, page_count, ox) for ox in offsets]
    data = encode_indexed_gif(frames, width, height, palette, frame_ms)
    while len(data) > 11800 and len(frames) > 4:
        frames = [f for i, f in enumerate(frames) if i % 2 == 0 or i == len(frames) - 1]
        data = encode_indexed_gif(frames, width, height, palette, frame_ms)

    return {
        "data": data, "format": "gif", "mime": "image/gif",
        "frameCount": len(frames), "frameMs": frame_ms,
        "durationMs": len(frames) * frame_ms,
        "page": active_page, "pageCount": page_count,
        "departuresCount": len(capped), "overflowPx": max_overflow,
    }


def build_ipixel_packet(media_bytes: bytes, fmt: str, buffer_slot: int = 0) -> bytes:
    """Pakuje PNG (0x0002) lub GIF (0x0003) w ramkę binarną protokołu iPixel Color BLE."""
    total_len = 15 + len(media_bytes)
    opcode = 0x0003 if fmt == "gif" else 0x0002
    type_byte = 0x02 if fmt == "gif" else 0x00
    checksum = zlib.crc32(media_bytes) & 0xFFFFFFFF
    header = struct.pack(
        "<HHBIIBB",
        total_len, opcode, 0x00, len(media_bytes), checksum, type_byte, buffer_slot & 0xFF,
    )
    return header + media_bytes


# ==============================================================================
# GENERATOR SAMODZIELNEJ STRONY HTML (/board)
# ==============================================================================

THEME_STYLES: dict[str, dict[str, str]] = {
    "led": {
        "bg": "#07080a", "panel": "#0b0d10", "rowAlt": "#10141a", "border": "#1f252e",
        "text": "#f8fafc", "muted": "#94a3b8", "lineBg": "#1c1506", "lineText": "#ffaa00",
        "live": "#00ff88", "sched": "#ffcc44", "delay": "#ff5555", "dotActive": "#00e5ff", "dotIdle": "#334155",
    },
    "amber": {
        "bg": "#090704", "panel": "#100c06", "rowAlt": "#171108", "border": "#2e220f",
        "text": "#ffbe3d", "muted": "#b48a42", "lineBg": "#261a07", "lineText": "#ffd166",
        "live": "#ffb703", "sched": "#d9992b", "delay": "#ff595e", "dotActive": "#ffd166", "dotIdle": "#4a3514",
    },
    "dark": {
        "bg": "#0f172a", "panel": "#1e293b", "rowAlt": "#182234", "border": "#334155",
        "text": "#f1f5f9", "muted": "#94a3b8", "lineBg": "#0f172a", "lineText": "#f59e0b",
        "live": "#34d399", "sched": "#fbbf24", "delay": "#f87171", "dotActive": "#38bdf8", "dotIdle": "#475569",
    },
    "light": {
        "bg": "#f4f5f7", "panel": "#ffffff", "rowAlt": "#f8fafc", "border": "#e2e8f0",
        "text": "#0f172a", "muted": "#64748b", "lineBg": "#0f172a", "lineText": "#fbbf24",
        "live": "#047857", "sched": "#b45309", "delay": "#dc2626", "dotActive": "#0f172a", "dotIdle": "#cbd5e1",
    },
}


def render_standalone_html_board(
    title: str,
    city: str,
    city_label: str,
    stops: list[str],
    lines: list[str],
    max_min: int,
    limit: int,
    refresh_sec: int,
    page_sec: int,
    rows_per_page: int,
    theme: str,
    api_base_url: str,
) -> str:
    t = THEME_STYLES.get(theme, THEME_STYLES["led"])
    params = {"city": city, "stops": ",".join(stops), "maxMin": str(max_min), "limit": str(limit), "format": "json"}
    if lines:
        params["lines"] = ",".join(lines)
    endpoint = f"{api_base_url.rstrip('/')}/api/ble?{urllib.parse.urlencode(params)}"
    cfg_json = json.dumps({
        "endpoint": endpoint,
        "refreshMs": refresh_sec * 1000,
        "pageMs": page_sec * 1000,
        "rowsPerPage": rows_per_page,
    }).replace("<", "\\u003c")

    subtitle = " · ".join([
        city_label,
        f"{len(stops)} przyst.",
        f"Linie: {', '.join(lines)}" if lines else "Wszystkie linie",
        f"do {max_min} min" if max_min > 0 else "bez limitu czasu",
    ])

    return f"""<!doctype html>
<html lang="pl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{html.escape(title)}</title>
  <style>
    :root {{
      --bg:{t['bg']}; --panel:{t['panel']}; --row-alt:{t['rowAlt']}; --border:{t['border']};
      --text:{t['text']}; --muted:{t['muted']}; --line-bg:{t['lineBg']}; --line-text:{t['lineText']};
      --live:{t['live']}; --sched:{t['sched']}; --delay:{t['delay']};
      --dot-active:{t['dotActive']}; --dot-idle:{t['dotIdle']};
    }}
    * {{ box-sizing: border-box; }}
    html, body {{ margin: 0; padding: 0; min-height: 100%; background: var(--bg); color: var(--text); font-family: ui-monospace, Consolas, monospace; }}
    .wrap {{ max-width: 1280px; margin: 0 auto; padding: 20px clamp(16px, 3vw, 36px) 28px; min-height: 100vh; display: flex; flex-direction: column; gap: 16px; }}
    header {{ display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; border-bottom: 1px solid var(--border); padding-bottom: 14px; flex-wrap: wrap; }}
    h1 {{ margin: 0; font-family: system-ui, sans-serif; font-size: clamp(1.35rem, 2.8vw, 2.25rem); }}
    .meta {{ margin-top: 6px; font-size: 0.82rem; color: var(--muted); font-family: system-ui, sans-serif; }}
    .clock {{ font-size: clamp(1.5rem, 3vw, 2.4rem); font-weight: 700; font-variant-numeric: tabular-nums; color: var(--line-text); }}
    .board {{ background: var(--panel); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; flex: 1; display: flex; flex-direction: column; }}
    .thead, .row {{ display: grid; grid-template-columns: clamp(68px, 11vw, 108px) 1fr clamp(100px, 15vw, 160px) clamp(90px, 13vw, 130px); align-items: center; gap: 12px; padding: 12px 18px; }}
    .thead {{ font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); border-bottom: 1px solid var(--border); font-family: system-ui, sans-serif; font-weight: 600; }}
    .right, .eta, .status {{ text-align: right; }}
    .row {{ padding: clamp(12px, 2vw, 20px) 18px; border-bottom: 1px solid var(--border); font-size: clamp(1rem, 2.2vw, 1.55rem); min-height: 62px; }}
    .row:nth-child(even) {{ background: var(--row-alt); }}
    .line {{ display: inline-flex; justify-content: center; min-width: 56px; padding: 6px 10px; border-radius: 6px; background: var(--line-bg); color: var(--line-text); font-weight: 700; border: 1px solid var(--border); }}
    .dest {{ font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }}
    .status {{ font-size: 0.78rem; font-family: system-ui, sans-serif; font-weight: 600; }}
    .eta {{ font-weight: 700; font-variant-numeric: tabular-nums; font-size: clamp(1.15rem, 2.5vw, 1.8rem); }}
    .is-live {{ color: var(--live); }} .is-sched {{ color: var(--sched); }} .is-delay {{ color: var(--delay); }}
    .empty {{ padding: 48px 20px; text-align: center; color: var(--muted); font-family: system-ui, sans-serif; }}
    footer {{ display: flex; align-items: center; justify-content: space-between; gap: 12px; color: var(--muted); font-size: 0.76rem; font-family: system-ui, sans-serif; flex-wrap: wrap; }}
    .dots {{ display: inline-flex; gap: 6px; }}
    .dot {{ width: 8px; height: 8px; border-radius: 999px; background: var(--dot-idle); }}
    .dot.active {{ background: var(--dot-active); }}
    @media (max-width: 640px) {{ .thead, .row {{ grid-template-columns: 62px 1fr 84px; }} .col-status, .status {{ display: none; }} }}
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div><h1>{html.escape(title)}</h1><div class="meta">{html.escape(subtitle)}</div></div>
      <div class="clock" id="clock">--:--:--</div>
    </header>
    <main class="board">
      <div class="thead"><div>Linia</div><div>Kierunek</div><div class="right col-status">Źródło</div><div class="right">Odjazd</div></div>
      <div id="rows"><div class="empty">Ładowanie odjazdów…</div></div>
    </main>
    <footer><div id="updated">Oczekiwanie na dane…</div><div class="dots" id="dots"></div><div>Na żywo / Rozkład / Opóźnienie ≥ 3 min</div></footer>
  </div>
  <script>
    const CFG = {cfg_json};
    let allRows = [], pageIdx = 0;
    function updateClock() {{
      const n = new Date();
      document.getElementById('clock').textContent =
        [n.getHours(), n.getMinutes(), n.getSeconds()].map(v => String(v).padStart(2, '0')).join(':');
    }}
    function render() {{
      const rowsEl = document.getElementById('rows'), dotsEl = document.getElementById('dots');
      rowsEl.textContent = ''; dotsEl.textContent = '';
      if (!allRows.length) {{
        const e = document.createElement('div'); e.className = 'empty';
        e.textContent = 'Brak nadchodzących odjazdów.'; rowsEl.appendChild(e); return;
      }}
      const perPage = CFG.rowsPerPage > 0 ? CFG.rowsPerPage : allRows.length;
      const pageCount = Math.max(1, Math.ceil(allRows.length / perPage));
      const active = pageIdx % pageCount;
      for (const item of allRows.slice(active * perPage, active * perPage + perPage)) {{
        const live = Boolean(item[3]), delay = Number(item[4] || 0);
        const cls = (live && delay >= 180) ? 'is-delay' : (live ? 'is-live' : 'is-sched');
        const label = (live && delay >= 180) ? ('Opóźn. +' + Math.round(delay / 60) + 'm') : (live ? 'Na żywo' : 'Rozkład');
        const r = document.createElement('div'); r.className = 'row';
        const l = document.createElement('div'); const b = document.createElement('span'); b.className = 'line'; b.textContent = String(item[0] || ''); l.appendChild(b);
        const d = document.createElement('div'); d.className = 'dest'; d.textContent = String(item[1] || '');
        const s = document.createElement('div'); s.className = 'status ' + cls; s.textContent = label;
        const e = document.createElement('div'); e.className = 'eta ' + cls; e.textContent = String(item[2] || '').replace(/m$/i, "'");
        r.append(l, d, s, e); rowsEl.appendChild(r);
      }}
      if (pageCount > 1) for (let i = 0; i < pageCount; i++) {{
        const dot = document.createElement('span'); dot.className = 'dot' + (i === active ? ' active' : ''); dotsEl.appendChild(dot);
      }}
    }}
    async function load() {{
      const el = document.getElementById('updated');
      try {{
        const res = await fetch(CFG.endpoint, {{ cache: 'no-store' }});
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        allRows = Array.isArray(data.d) ? data.d : [];
        const t = new Date();
        el.textContent = 'Aktualizacja: ' + [t.getHours(), t.getMinutes(), t.getSeconds()].map(v => String(v).padStart(2, '0')).join(':') + ' · Odjazdów: ' + allRows.length;
        render();
      }} catch (err) {{ el.textContent = 'Błąd API: ' + (err.message || err); }}
    }}
    updateClock(); setInterval(updateClock, 1000); load(); setInterval(load, Math.max(10000, CFG.refreshMs));
    if (CFG.rowsPerPage > 0) setInterval(() => {{ pageIdx++; render(); }}, Math.max(3000, CFG.pageMs));
  </script>
</body>
</html>"""


def render_index_html() -> str:
    options = "\n".join(
        f'<option value="{html.escape(c["id"])}">{html.escape(c["label"])}</option>'
        for c in CITIES
    )
    return f"""<!doctype html>
<html lang="pl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>ipixel-depratures (Python)</title>
  <style>
    body {{ font-family: system-ui, sans-serif; background: #f4f5f7; color: #111827; margin: 0; padding: 24px; }}
    .wrap {{ max-width: 900px; margin: 0 auto; display: grid; gap: 16px; }}
    .card {{ background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; }}
    h1 {{ margin: 0 0 6px; font-size: 1.4rem; }}
    .grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }}
    label {{ display: flex; flex-direction: column; gap: 4px; font-size: 0.8rem; color: #475569; }}
    input, select {{ padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font-family: inherit; }}
    .actions {{ display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }}
    a.btn, button {{ padding: 8px 14px; border-radius: 8px; border: 1px solid #0f172a; background: #0f172a; color: #fff; text-decoration: none; font-size: 0.85rem; cursor: pointer; }}
    a.sec {{ background: #fff; color: #0f172a; border-color: #cbd5e1; }}
    .preview {{ background: #07090d; border-radius: 10px; padding: 16px; display: flex; flex-direction: column; align-items: center; gap: 8px; }}
    img {{ image-rendering: pixelated; max-width: 100%; height: auto; border: 1px solid #1e293b; }}
    code {{ font-family: ui-monospace, Consolas, monospace; font-size: 0.82rem; color: #cbd5e1; word-break: break-all; }}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>ipixel-depratures — lokalny serwer Python</h1>
      <p style="margin:0;color:#64748b;font-size:0.88rem">Ten plik wystawia te same endpointy HTML, API BLE i pakiety PNG/GIF dla ESP32 po lokalnym HTTP.</p>
      <div class="grid" style="margin-top:14px">
        <label>Miasto<select id="city">{options}</select></label>
        <label>Przystanki (ID po przecinku)<input id="stops" value="id:543" /></label>
        <label>Linie (opcjonalnie)<input id="lines" placeholder="np. 2,11" /></label>
        <label>Max minut<input id="maxMin" type="number" value="60" min="0" max="240" /></label>
        <label>Szerokość LED<select id="w"><option value="32">32</option><option value="64" selected>64</option><option value="96">96</option></select></label>
        <label>Przewijanie GIF<select id="scroll"><option value="1" selected>Tak (GIF 0x0003)</option><option value="0">Nie (PNG 0x0002)</option></select></label>
      </div>
      <div class="actions">
        <button type="button" onclick="refresh()">Odśwież podgląd</button>
        <a class="btn sec" id="lnkBoard" target="_blank">Otwórz tablicę HTML</a>
        <a class="btn sec" id="lnkBle" target="_blank">API BLE (JSON)</a>
        <a class="btn sec" id="lnkPkt" target="_blank">Pakiet ESP32 (HEX)</a>
      </div>
    </div>
    <div class="preview">
      <img id="img" width="512" height="128" alt="Podgląd LED" />
      <code id="url"></code>
    </div>
  </div>
  <script>
    document.getElementById('city').value = 'lodz';
    function params() {{
      const p = new URLSearchParams({{
        city: document.getElementById('city').value,
        stops: document.getElementById('stops').value.trim(),
        maxMin: document.getElementById('maxMin').value || '60',
        w: document.getElementById('w').value,
        h: '16',
        scroll: document.getElementById('scroll').value,
      }});
      const l = document.getElementById('lines').value.trim();
      if (l) p.set('lines', l);
      return p;
    }}
    function refresh() {{
      const p = params();
      const prevUrl = '/api/esp32/preview?' + p.toString() + '&_t=' + Date.now();
      document.getElementById('img').src = prevUrl;
      const pktUrl = location.origin + '/api/esp32/packet?' + p.toString();
      document.getElementById('url').textContent = pktUrl;
      document.getElementById('lnkBoard').href = '/board?' + p.toString();
      document.getElementById('lnkBle').href = '/api/ble?' + p.toString();
      document.getElementById('lnkPkt').href = '/api/esp32/packet?' + p.toString() + '&format=hex';
    }}
    refresh();
  </script>
</body>
</html>"""


# ==============================================================================
# SERWER HTTP
# ==============================================================================

class TablicaHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args: Any) -> None:
        pass

    def _cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header(
            "Access-Control-Expose-Headers",
            "X-Page-Count, X-Page-Index, X-Departures-Count, X-Png-Bytes, X-Media-Bytes, "
            "X-Packet-Bytes, X-Format, X-Frame-Count, X-Duration-Ms, X-Overflow-Px",
        )
        self.send_header("Cache-Control", "no-store")

    def _send_bytes(
        self,
        status: int,
        content_type: str,
        body: bytes,
        extra_headers: dict[str, str] | None = None,
    ) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self._cors_headers()
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _send_json(self, status: int, payload: Any) -> None:
        self._send_bytes(
            status,
            "application/json; charset=utf-8",
            json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        )

    def _q(self, query: dict[str, list[str]], key: str, default: str = "") -> str:
        vals = query.get(key)
        return vals[0] if vals else default

    def _base_url(self) -> str:
        host = self.headers.get("Host") or f"localhost:{self.server.server_port}"
        return f"http://{host}"

    def _media_headers(self, media: dict[str, Any]) -> dict[str, str]:
        headers = {
            "X-Page-Count": str(media["pageCount"]),
            "X-Page-Index": str(media["page"]),
            "X-Departures-Count": str(media["departuresCount"]),
            "X-Format": str(media["format"]),
            "X-Frame-Count": str(media["frameCount"]),
            "X-Duration-Ms": str(media["durationMs"]),
            "X-Media-Bytes": str(len(media["data"])),
            "X-Overflow-Px": str(media["overflowPx"]),
        }
        if media["format"] == "png":
            headers["X-Png-Bytes"] = str(len(media["data"]))
        return headers

    def _build_esp32_media(
        self, query: dict[str, list[str]], force_format: str | None = None
    ) -> dict[str, Any]:
        city = self._q(query, "city").strip()
        stops = parse_list_param(self._q(query, "stops"), 12)
        if not city or not stops:
            raise ValueError('Parametry "city" i "stops" są wymagane.')
        lines = parse_list_param(self._q(query, "lines"), 30)
        max_min = clamp_int(self._q(query, "maxMin", "30"), 30, 0, 240)
        page = clamp_int(self._q(query, "page", "0"), 0, 0, 100)
        width = clamp_int(self._q(query, "w", "64"), 64, 16, 128)
        height = clamp_int(self._q(query, "h", "16"), 16, 8, 32)
        brightness = clamp_int(self._q(query, "brightness", "100"), 100, 5, 100)
        max_pages = clamp_int(self._q(query, "maxPages", "4"), 4, 1, 8)
        scroll = self._q(query, "scroll", "1").lower() not in ("0", "false")
        frame_ms = clamp_int(self._q(query, "frameMs", "160"), 160, 60, 500)
        max_frames = clamp_int(self._q(query, "maxFrames", "36"), 36, 4, 60)
        offset = clamp_int(self._q(query, "offset", "0"), 0, 0, 1000)

        data = get_departures(city, stops, lines, max_min, max_pages * 2)
        return render_departure_led_media(
            data["departures"], width, height, page, brightness, max_pages,
            scroll, frame_ms, max_frames, offset, force_format,
        )

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._cors_headers()
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)

        if path == "/":
            self._send_bytes(200, "text/html; charset=utf-8", render_index_html().encode("utf-8"))
            return

        if path == "/api/cities":
            self._send_json(200, {"cities": CITIES})
            return

        if path == "/api/stops":
            city_raw = self._q(query, "city").strip()
            if not city_raw:
                self._send_json(400, {"error": 'Parametr "city" jest wymagany.'})
                return
            q = self._q(query, "q").strip().lower()
            limit = clamp_int(self._q(query, "limit", "200"), 200, 10, 500)
            try:
                city, city_label, stops = load_stops(city_raw)
                filtered = [
                    s for s in stops if q in f'{s["name"]} {s["code"]} {s["id"]}'.lower()
                ] if q else stops
                self._send_json(200, {
                    "city": city, "cityLabel": city_label,
                    "total": len(stops), "matched": len(filtered),
                    "stops": filtered[:limit],
                })
            except Exception as exc:
                self._send_json(502, {"error": str(exc)})
            return

        if path == "/api/departures":
            city = self._q(query, "city").strip()
            stops = parse_list_param(self._q(query, "stops"), 12)
            if not city or not stops:
                self._send_json(400, {"error": 'Parametry "city" i "stops" są wymagane.'})
                return
            try:
                data = get_departures(
                    city, stops,
                    parse_list_param(self._q(query, "lines"), 30),
                    clamp_int(self._q(query, "maxMin", "60"), 60, 0, 240),
                    clamp_int(self._q(query, "limit", "12"), 12, 1, 40),
                )
                self._send_json(200, data)
            except Exception as exc:
                self._send_json(502, {"error": str(exc)})
            return

        if path == "/api/ble":
            city = self._q(query, "city").strip()
            stops = parse_list_param(self._q(query, "stops"), 12)
            if not city or not stops:
                self._send_json(400, {"error": 'Parametry "city" i "stops" są wymagane.'})
                return
            fmt = self._q(query, "format", "json").strip().lower()
            upper = self._q(query, "upper") in ("1", "true")
            ascii_only = self._q(query, "ascii") in ("1", "true")
            max_dest = clamp_int(self._q(query, "maxDest", "0"), 0, 0, 80)
            try:
                data = get_departures(
                    city, stops,
                    parse_list_param(self._q(query, "lines"), 30),
                    clamp_int(self._q(query, "maxMin", "30"), 30, 0, 240),
                    clamp_int(self._q(query, "limit", "8"), 8, 1, 40),
                )
                rows = []
                for r in data["departures"]:
                    dest = r["dest"]
                    if ascii_only:
                        dest = strip_polish(dest)
                    if upper:
                        dest = dest.upper()
                    if max_dest > 0 and len(dest) > max_dest:
                        dest = dest[:max_dest].strip()
                    rows.append((r["line"], dest, r["eta"], 1 if r["isLive"] else 0, r["delaySec"]))

                if fmt == "text":
                    text_lines = []
                    for l, d, e, r, y in rows:
                        safe_dest = re.sub(r"[|\r\n]", " ", d)
                        eta_short = re.sub(r"m$", "'", e, flags=re.I)
                        src_label = "LIVE" if r else "SCHED"
                        text_lines.append(f"{l}|{safe_dest}|{eta_short}|{src_label}|{y}")
                    self._send_bytes(200, "text/plain; charset=utf-8", "\n".join(text_lines).encode("utf-8"))
                elif fmt == "csv":
                    buf = io.StringIO()
                    writer = csv.writer(buf, lineterminator="\n")
                    writer.writerow(["line", "dest", "eta", "live", "delay_sec"])
                    writer.writerows(rows)
                    self._send_bytes(200, "text/csv; charset=utf-8", buf.getvalue().encode("utf-8"))
                elif fmt == "compact":
                    self._send_json(200, {
                        "t": data["updatedAt"],
                        "d": [{"l": l, "d": d, "e": e, "r": r, "y": y} for l, d, e, r, y in rows],
                    })
                else:
                    self._send_json(200, {
                        "t": data["updatedAt"],
                        "c": data["city"],
                        "d": [list(row) for row in rows],
                    })
            except Exception as exc:
                self._send_json(502, {"error": str(exc)})
            return

        if path in ("/api/esp32/png", "/api/esp32/gif", "/api/esp32/preview"):
            force = "png" if path.endswith("/png") else ("gif" if path.endswith("/gif") else None)
            try:
                media = self._build_esp32_media(query, force)
                self._send_bytes(200, media["mime"], media["data"], self._media_headers(media))
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
            except Exception as exc:
                self._send_json(502, {"error": str(exc)})
            return

        if path == "/api/esp32/packet":
            slot = clamp_int(self._q(query, "slot", "0"), 0, 0, 1)
            fmt = self._q(query, "format", "bin").strip().lower()
            force_png = self._q(query, "mode") == "png" or ("offset" in query and self._q(query, "offset") != "")
            try:
                media = self._build_esp32_media(query, "png" if force_png else None)
                packet = build_ipixel_packet(media["data"], media["format"], slot)
                headers = self._media_headers(media)
                headers["X-Packet-Bytes"] = str(len(packet))
                if fmt == "hex":
                    self._send_bytes(200, "text/plain; charset=utf-8", packet.hex().encode("ascii"), headers)
                else:
                    self._send_bytes(200, "application/octet-stream", packet, headers)
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
            except Exception as exc:
                self._send_json(502, {"error": str(exc)})
            return

        if path == "/board":
            city = normalize_city(self._q(query, "city", "legnica"))
            stops = parse_list_param(self._q(query, "stops"), 12)
            if not city or not stops:
                self._send_bytes(400, "text/plain; charset=utf-8", "Podaj parametry ?city=...&stops=...".encode("utf-8"))
                return
            city_label = get_city_label(city)
            title = (self._q(query, "title").strip()[:80]) or f"{city_label} — Tablica odjazdów"
            theme = self._q(query, "theme", "led").strip().lower()
            html_doc = render_standalone_html_board(
                title=title,
                city=city,
                city_label=city_label,
                stops=stops,
                lines=parse_list_param(self._q(query, "lines"), 30),
                max_min=clamp_int(self._q(query, "maxMin", "30"), 30, 0, 240),
                limit=clamp_int(self._q(query, "limit", "8"), 8, 1, 40),
                refresh_sec=clamp_int(self._q(query, "refresh", "25"), 25, 10, 300),
                page_sec=clamp_int(self._q(query, "pageSec", "6"), 6, 3, 60),
                rows_per_page=clamp_int(self._q(query, "rowsPerPage", "0"), 0, 0, 20),
                theme=theme if theme in THEME_STYLES else "led",
                api_base_url=self._base_url(),
            )
            extra = {}
            if self._q(query, "download") in ("1", "true"):
                slug = re.sub(r"[^a-zA-Z0-9_-]", "-", f"{city}-{stops[0]}")[:60]
                extra["Content-Disposition"] = f'attachment; filename="tablica-{slug}.html"'
            self._send_bytes(200, "text/html; charset=utf-8", html_doc.encode("utf-8"), extra)
            return

        self._send_json(404, {"error": "Nie znaleziono endpointu."})


def main() -> None:
    parser = argparse.ArgumentParser(description="ipixel-depratures — samodzielny serwer HTTP w Pythonie")
    parser.add_argument("--host", default="0.0.0.0", help="Adres nasłuchiwania (domyślnie 0.0.0.0)")
    parser.add_argument("--port", type=int, default=8080, help="Port HTTP (domyślnie 8080)")
    args = parser.parse_args()

    server = ThreadingHTTPServer((args.host, args.port), TablicaHandler)
    print(f"ipixel-depratures (Python) działa pod adresem http://localhost:{args.port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nZatrzymano serwer.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
