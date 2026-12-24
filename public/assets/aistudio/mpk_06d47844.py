import asyncio
import io
import json
import os
import re
import threading
import time
import tkinter as tk
import xml.etree.ElementTree as ET
from tkinter import colorchooser, messagebox, ttk
import requests
from bleak import BleakScanner
from PIL import Image, ImageDraw, ImageFont, ImageEnhance
from pypixelcolor import Client

try:
    import spotipy
    from spotipy.oauth2 import SpotifyOAuth
    HAS_SPOTIPY = True
except ImportError:
    HAS_SPOTIPY = False

# ==============================================================================
# DOMYŚLNA KONFIGURACJA (Spotify + Twoje urządzenie LED BLE + MPK)
# ==============================================================================
DEFAULT_SPOTIFY_CLIENT_ID = "76bed4dbe6e84971af7900c3148c50e3"
DEFAULT_SPOTIFY_CLIENT_SECRET = "0769a2de164c4ac38af577a059d1586b"

DEFAULT_DEVICE_NAME = "LED_BLE_4BE80454"
DEFAULT_DEVICE_ADDRESS = "D4:3E:4B:E8:04:54"
AUTO_CONNECT_ON_STARTUP = True

CONFIG_FILE = "spotify_config.json"

WINDOWS_FONTS = {
    "Arial": "arial.ttf",
    "Arial Bold": "arialbd.ttf",
    "Consolas": "consola.ttf",
    "Courier New": "cour.ttf",
    "Segoe UI": "segoeui.ttf",
    "Tahoma": "tahoma.ttf",
    "Verdana": "verdana.ttf",
    "Impact": "impact.ttf",
}

POLISH_MAP = str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ", "acelnoszzACELNOSZZ")

# ==============================================================================
# CZCIONKI BITMAPOWE Z POLSKIMI ZNAKAMI (Ą Ć Ę Ł Ń Ó Ś Ź Ż)
# ==============================================================================

FONT_5X7 = {
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "Ą": ["01110", "10001", "10001", "11111", "10001", "10001", "00010"],
    "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    "Ć": ["00010", "00100", "01110", "10000", "10000", "10001", "01110"],
    "D": ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "Ę": ["11111", "10000", "11110", "10000", "10000", "11111", "00010"],
    "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
    "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    "I": ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
    "J": ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
    "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "Ł": ["01000", "01000", "01100", "11000", "01000", "01000", "01111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "Ń": ["00010", "00100", "10001", "11001", "10101", "10011", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "Ó": ["00010", "00100", "01110", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "Q": ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "Ś": ["00010", "00100", "01111", "10000", "01110", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    "X": ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    "Z": ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
    "Ź": ["00010", "00100", "11111", "00010", "00100", "01000", "11111"],
    "Ż": ["00100", "00000", "11111", "00010", "00100", "01000", "11111"],
    "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
    ":": ["000", "010", "010", "000", "010", "010", "000"],
    ".": ["000", "000", "000", "000", "000", "010", "010"],
    ",": ["000", "000", "000", "000", "010", "010", "100"],
    "!": ["010", "010", "010", "010", "010", "000", "010"],
    "?": ["01110", "10001", "00001", "00110", "00100", "00000", "00100"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
    "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
    "%": ["11001", "11010", "00010", "00100", "01000", "01011", "10011"],
    "'": ["010", "010", "000", "000", "000", "000", "000"],
    '"': ["101", "101", "000", "000", "000", "000", "000"],
    " ": ["000", "000", "000", "000", "000", "000", "000"],
}

FONT_4X6 = {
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
    " ": ["00", "00", "00", "00", "00", "00"],
}

FONT_3X5 = {
    "A": ["010", "101", "111", "101", "101"],
    "B": ["110", "101", "110", "101", "110"],
    "C": ["011", "100", "100", "100", "011"],
    "D": ["110", "101", "101", "101", "110"],
    "E": ["111", "100", "110", "100", "111"],
    "F": ["111", "100", "110", "100", "100"],
    "G": ["011", "100", "101", "101", "011"],
    "H": ["101", "101", "111", "101", "101"],
    "I": ["1", "1", "1", "1", "1"],
    "J": ["001", "001", "001", "101", "010"],
    "K": ["101", "101", "110", "101", "101"],
    "L": ["100", "100", "100", "100", "111"],
    "M": ["101", "111", "111", "101", "101"],
    "N": ["111", "101", "101", "101", "101"],
    "O": ["010", "101", "101", "101", "010"],
    "P": ["110", "101", "110", "100", "100"],
    "Q": ["010", "101", "101", "111", "011"],
    "R": ["110", "101", "110", "101", "101"],
    "S": ["011", "100", "010", "001", "110"],
    "T": ["111", "010", "010", "010", "010"],
    "U": ["101", "101", "101", "101", "111"],
    "V": ["101", "101", "101", "101", "010"],
    "W": ["101", "101", "111", "111", "101"],
    "X": ["101", "101", "010", "101", "101"],
    "Y": ["101", "101", "010", "010", "010"],
    "Z": ["111", "001", "010", "100", "111"],
    "0": ["111", "101", "101", "101", "111"],
    "1": ["010", "110", "010", "010", "111"],
    "2": ["111", "001", "111", "100", "111"],
    "3": ["111", "001", "111", "001", "111"],
    "4": ["101", "101", "111", "001", "001"],
    "5": ["111", "100", "111", "001", "111"],
    "6": ["111", "100", "111", "101", "111"],
    "7": ["111", "001", "001", "001", "001"],
    "8": ["111", "101", "111", "101", "111"],
    "9": ["111", "101", "111", "001", "111"],
    ":": ["0", "1", "0", "1", "0"],
    ".": ["0", "0", "0", "0", "1"],
    ",": ["0", "0", "0", "1", "1"],
    "!": ["1", "1", "1", "0", "1"],
    "?": ["11", "01", "11", "00", "01"],
    "-": ["00", "00", "11", "00", "00"],
    "+": ["000", "010", "111", "010", "000"],
    "'": ["1", "0", "0", "0", "0"],
    " ": ["0", "0", "0", "0", "0"],
}

NOTE_SINGLE = [
    "00110",
    "00101",
    "00100",
    "00100",
    "01100",
    "11100",
    "01000",
]

NOTE_DOUBLE = [
    "0011111",
    "0010001",
    "0010001",
    "0010001",
    "0110011",
    "1110111",
    "0100010",
]

BITMAP_FONTS = {
    "Bitmap 5x7 (LED Classic)": FONT_5X7,
    "Bitmap 4x6 (Kompakt)": FONT_4X6,
    "Bitmap 3x5 (Mini)": FONT_3X5,
}

ALL_FONT_NAMES = list(BITMAP_FONTS.keys()) + list(WINDOWS_FONTS.keys())


def clean_track_title(title: str) -> str:
    t = re.sub(r"\s*[-–]\s*.*?(remaster|version|edit|live|mono|stereo|mix|demo|bonus).*$", "", title, flags=re.I)
    t = re.sub(r"\s*\(.*?(remaster|version|edit|live|mono|stereo|mix|demo|bonus).*?\)", "", t, flags=re.I)
    return t.strip() or title.strip()


def hex_to_rgb(color: str) -> tuple[int, int, int]:
    return (int(color[1:3], 16), int(color[3:5], 16), int(color[5:7], 16))


def draw_sprite(img: Image.Image, x: int, y: int, sprite: list[str], color: str):
    pixels = img.load()
    img_w, img_h = img.size
    rgb = hex_to_rgb(color)
    for ry, row in enumerate(sprite):
        for rx, ch in enumerate(row):
            if ch == "1":
                px, py = x + rx, y + ry
                if 0 <= px < img_w and 0 <= py < img_h:
                    pixels[px, py] = rgb


def draw_countdown_bar(img: Image.Image, progress: float, color: str):
    progress = max(0.0, min(1.0, progress))
    w, h = img.size
    if h < 1 or w < 1:
        return
    pixels = img.load()
    fill_w = int(round(w * progress))
    rgb_active = hex_to_rgb(color)
    rgb_dim = (max(8, rgb_active[0] // 7), max(8, rgb_active[1] // 7), max(8, rgb_active[2] // 7))
    for x in range(w):
        pixels[x, 0] = rgb_active if x < fill_w else rgb_dim


def render_instrumental_frame(
    w: int,
    h: int,
    phase: int,
    progress: float,
    color: str,
    bg_color: str = "#000000",
    bar_color: str = "#FFAA00",
) -> Image.Image:
    img = Image.new("RGB", (w, h), bg_color)
    draw_countdown_bar(img, progress, bar_color)

    sprites = [NOTE_SINGLE, NOTE_DOUBLE, NOTE_SINGLE]
    spacing = max(6, (w - 17) // 4)
    total_w = 5 + spacing + 7 + spacing + 5
    start_x = max(1, (w - total_w) // 2)
    offsets_y = [(phase) % 3, (phase + 1) % 3, (phase + 2) % 3]
    base_y = max(2, (h - 7) // 2)

    cur_x = start_x
    for idx, sp in enumerate(sprites):
        bob = -1 if offsets_y[idx] == 0 else (0 if offsets_y[idx] == 1 else 1)
        y = max(2, min(h - len(sp), base_y + bob))
        draw_sprite(img, cur_x, y, sp, color)
        cur_x += len(sp[0]) + spacing

    return img


def prepare_bitmap_text(text: str, bitmap_font: dict) -> str:
    upper = text.upper()
    if bitmap_font is FONT_3X5:
        return upper.translate(POLISH_MAP)
    return upper


def measure_bitmap_text(text: str, bitmap_font: dict, spacing: int = 1, scale: int = 1) -> tuple[int, int]:
    clean = prepare_bitmap_text(text, bitmap_font)
    if not clean:
        return 0, 0
    total_w = 0
    max_h = 0
    for i, ch in enumerate(clean):
        glyph = bitmap_font.get(ch, bitmap_font.get(ch.translate(POLISH_MAP), bitmap_font.get(" ")))
        gw = len(glyph[0]) * scale
        gh = len(glyph) * scale
        total_w += gw + (spacing * scale if i < len(clean) - 1 else 0)
        if gh > max_h:
            max_h = gh
    return total_w, max_h


def draw_bitmap_text(
    img: Image.Image,
    x: int,
    y: int,
    text: str,
    bitmap_font: dict,
    color: str,
    spacing: int = 1,
    scale: int = 1,
):
    pixels = img.load()
    img_w, img_h = img.size
    rgb = hex_to_rgb(color)
    clean = prepare_bitmap_text(text, bitmap_font)
    cur_x = x
    for ch in clean:
        glyph = bitmap_font.get(ch, bitmap_font.get(ch.translate(POLISH_MAP), bitmap_font.get(" ")))
        gw = len(glyph[0])
        gh = len(glyph)
        for row_idx in range(gh):
            row = glyph[row_idx]
            for col_idx in range(gw):
                if row[col_idx] == "1":
                    for sy in range(scale):
                        for sx in range(scale):
                            px = cur_x + col_idx * scale + sx
                            py = y + row_idx * scale + sy
                            if 0 <= px < img_w and 0 <= py < img_h:
                                pixels[px, py] = rgb
        cur_x += (gw + spacing) * scale


def _transit_eta_minutes(eta: str) -> int:
    """Sort helper: '<1m' / '7m' / '?' → minutes."""
    s = (eta or "").strip().lower()
    if s in ("", "?", "—", "-"):
        return 10_000
    if s.startswith("<"):
        return 0
    digits = "".join(ch for ch in s if ch.isdigit())
    return int(digits) if digits else 10_000


def _draw_bitmap_text_clipped(
    img: Image.Image,
    x: int,
    y: int,
    text: str,
    bitmap_font: dict,
    color: str,
    clip_left: int,
    clip_right: int,
    spacing: int = 1,
    scale: int = 1,
):
    """Rysuje tekst bitmapowy tylko w poziomym oknie [clip_left, clip_right)."""
    pixels = img.load()
    img_w, img_h = img.size
    rgb = hex_to_rgb(color)
    clean = prepare_bitmap_text(text, bitmap_font)
    cur_x = x
    for ch in clean:
        glyph = bitmap_font.get(ch, bitmap_font.get(ch.translate(POLISH_MAP), bitmap_font.get(" ")))
        gw = len(glyph[0])
        gh = len(glyph)
        for row_idx in range(gh):
            row = glyph[row_idx]
            for col_idx in range(gw):
                if row[col_idx] != "1":
                    continue
                for sy in range(scale):
                    for sx in range(scale):
                        px = cur_x + col_idx * scale + sx
                        py = y + row_idx * scale + sy
                        if px < clip_left or px >= clip_right:
                            continue
                        if 0 <= px < img_w and 0 <= py < img_h:
                            pixels[px, py] = rgb
        cur_x += (gw + spacing) * scale


# Kolory ETA: na żywo vs rozkład
TRANSIT_TIME_LIVE = "#00FF88"       # zielony – predykcja GPS / na żywo
TRANSIT_TIME_SCHEDULED = "#FFCC44"  # bursztynowy – godzina rozkładowa
TRANSIT_TIME_DELAYED = "#FF5555"    # czerwony – duże opóźnienie (live + delay)


def _normalize_departure_row(row) -> tuple[str, str, str, bool, int]:
    """(line, dest, eta, is_realtime, delay_sec) z 3- lub 4/5-elementowego wiersza."""
    line = str(row[0]) if len(row) > 0 else ""
    dest = str(row[1]) if len(row) > 1 else ""
    eta = str(row[2]) if len(row) > 2 else ""
    is_rt = bool(row[3]) if len(row) > 3 else False
    delay = int(row[4]) if len(row) > 4 else 0
    return line, dest, eta, is_rt, delay


def _eta_color(is_realtime: bool, delay_sec: int = 0) -> str:
    if is_realtime and delay_sec >= 180:
        return TRANSIT_TIME_DELAYED
    if is_realtime:
        return TRANSIT_TIME_LIVE
    return TRANSIT_TIME_SCHEDULED


def _draw_page_dots(
    img: Image.Image,
    page: int,
    page_count: int,
    active_color: str = "#00E5FF",
    inactive_color: str = "#335566",
):
    """Kropki stron na najniższym rzędzie pikseli (wyśrodkowane)."""
    if page_count <= 1:
        return
    w, h = img.size
    y = h - 1
    n = min(page_count, max(1, (w + 1) // 2))  # max kropki mieszczące się co 2 px
    total_w = n * 2 - 1  # kropka + odstęp 1px
    start_x = max(0, (w - total_w) // 2)
    pixels = img.load()
    active_rgb = hex_to_rgb(active_color)
    inactive_rgb = hex_to_rgb(inactive_color)
    for i in range(n):
        x = start_x + i * 2
        if 0 <= x < w and 0 <= y < h:
            pixels[x, y] = active_rgb if i == (page % n) else inactive_rgb


def _apply_brightness(img: Image.Image, brightness: float) -> Image.Image:
    """brightness: 0.05–1.0 (1.0 = bez zmian)."""
    b = max(0.05, min(1.0, float(brightness)))
    if b >= 0.995:
        return img
    return ImageEnhance.Brightness(img).enhance(b)


def render_transit_board_frames(
    departures: list,
    w: int,
    h: int,
    bg_color: str = "#000000",
    line_color: str = "#FFAA00",
    dest_color: str = "#FFFFFF",
    time_color: str = "#00FF88",
    scroll: bool = True,
    step: int = 1,
    max_frames: int = 36,
    page: int = 0,
    page_count: int = 1,
    brightness: float = 1.0,
) -> list[Image.Image]:
    """
    2-liniowa tablica [NR] [KIERUNEK] [CZAS] w czcionce 4x6.
    Kolor czasu: zielony = na żywo, bursztynowy = rozkład, czerwony = opóźnienie ≥3 min.
    Gdy kierunek nie mieści się – scroll dokładnie do końca tekstu.
    page/page_count: kropki stron na dolnym rzędzie pikseli.
    brightness: 0.05–1.0 jasność całej klatki.
    """
    bmp = FONT_4X6
    spacing = 1
    rows = departures[:2]
    # y=1 i y=8 → tekst 6px kończy się na y=13; y=15 wolny na kropki (h=16)
    y_positions = [1, 8] if h >= 16 else [0, max(6, h // 2)]

    layout = []
    max_overflow = 0
    for i, raw in enumerate(rows):
        line_no, dest, eta, is_rt, delay_sec = _normalize_departure_row(raw)
        y = y_positions[i] if i < len(y_positions) else y_positions[-1]
        line_str = str(line_no)[:3]
        eta_raw = str(eta or "").strip()
        if eta_raw.endswith("m") or eta_raw.endswith("M"):
            eta_str = eta_raw[:-1] + "'"
        else:
            eta_str = eta_raw[:5]
        dest_clean = (dest or "").strip().upper()
        lw, _ = measure_bitmap_text(line_str, bmp, spacing=spacing, scale=1)
        ew, _ = measure_bitmap_text(eta_str, bmp, spacing=spacing, scale=1)
        eta_x = max(lw + 2, w - ew)
        dest_x = lw + 2
        max_dest_w = max(0, eta_x - dest_x - 1)
        dw, _ = measure_bitmap_text(dest_clean, bmp, spacing=spacing, scale=1) if dest_clean else (0, 0)
        overflow = max(0, dw - max_dest_w) if max_dest_w > 0 else 0
        max_overflow = max(max_overflow, overflow)
        layout.append({
            "y": y,
            "line_str": line_str,
            "eta_str": eta_str,
            "eta_color": _eta_color(is_rt, delay_sec),
            "dest": dest_clean,
            "eta_x": eta_x,
            "dest_x": dest_x,
            "max_dest_w": max_dest_w,
            "dw": dw,
            "overflow": overflow,
        })

    def paint(offset: int) -> Image.Image:
        img = Image.new("RGB", (w, h), bg_color)
        for row in layout:
            draw_bitmap_text(img, 0, row["y"], row["line_str"], bmp, line_color, spacing=spacing, scale=1)
            draw_bitmap_text(
                img, row["eta_x"], row["y"], row["eta_str"], bmp,
                row["eta_color"], spacing=spacing, scale=1,
            )
            if not row["dest"] or row["max_dest_w"] <= 0:
                continue
            row_off = min(offset, row["overflow"]) if row["overflow"] > 0 else 0
            clip_l = row["dest_x"]
            clip_r = row["dest_x"] + row["max_dest_w"]
            _draw_bitmap_text_clipped(
                img,
                row["dest_x"] - row_off,
                row["y"],
                row["dest"],
                bmp,
                dest_color,
                clip_l,
                clip_r,
                spacing=spacing,
                scale=1,
            )
        _draw_page_dots(img, page, page_count)
        return img

    if not scroll or max_overflow <= 2:
        return [_apply_brightness(paint(0), brightness)]

    travel = max_overflow
    use_step = max(1, step)
    while (travel // use_step) + 12 > max_frames and use_step < 6:
        use_step += 1
    offsets = list(range(0, travel + 1, use_step))
    if not offsets:
        offsets = [0]
    if offsets[-1] != travel:
        offsets.append(travel)
    hold = max(4, len(offsets) // 5)
    sequence = [offsets[0]] * hold + offsets + [offsets[-1]] * hold
    return [_apply_brightness(paint(ox), brightness) for ox in sequence]


def render_transit_board_image(
    departures: list,
    w: int,
    h: int,
    bg_color: str = "#000000",
    line_color: str = "#FFAA00",
    dest_color: str = "#FFFFFF",
    time_color: str = "#00FF88",
) -> Image.Image:
    """Pojedyncza klatka tablicy (bez scrolla / pierwsza klatka)."""
    frames = render_transit_board_frames(
        departures, w, h, bg_color, line_color, dest_color, time_color, scroll=False
    )
    return frames[0]


def wrap_text_to_lines(text: str, bmp: dict, max_w: int, spacing: int = 1) -> list[str]:
    words = text.strip().split()
    if not words:
        return [""]
    lines = []
    cur = words[0]
    for word in words[1:]:
        candidate = f"{cur} {word}"
        tw, _ = measure_bitmap_text(candidate, bmp, spacing=spacing, scale=1)
        if tw <= max_w:
            cur = candidate
        else:
            lines.append(cur)
            cur = word
    lines.append(cur)
    return lines


def split_lyric_into_pages(
    text: str,
    w: int,
    h: int,
    font_mode: str = "Tylko 5x7 (najczytelniejsze)",
) -> tuple[list[list[str]], dict]:
    text = text.strip()
    if not text:
        return [[""]], FONT_5X7

    if font_mode == "Tylko 5x7 (najczytelniejsze)":
        bmp = FONT_5X7
        spacing = 1
        line_h = 7
    else:
        bmp = FONT_4X6
        spacing = 1
        line_h = 6

    w57, h57 = measure_bitmap_text(text, FONT_5X7, spacing=1, scale=1)
    if w57 <= w and h57 <= h:
        return [[text]], FONT_5X7

    lines = wrap_text_to_lines(text, bmp, max_w=w, spacing=spacing)
    max_lines_per_page = 2 if (line_h * 2 + 1) <= h else 1

    pages = []
    for i in range(0, len(lines), max_lines_per_page):
        pages.append(lines[i : i + max_lines_per_page])
    return pages, bmp


def render_page_image(
    chunk: list[str],
    bmp: dict,
    w: int,
    h: int,
    color: str,
    bg_color: str = "#000000",
    spacing: int = 1,
) -> Image.Image:
    img = Image.new("RGB", (w, h), bg_color)
    if not chunk or not "".join(chunk).strip():
        return img
    if len(chunk) == 1:
        tw, th = measure_bitmap_text(chunk[0], bmp, spacing=spacing, scale=1)
        draw_bitmap_text(img, max(0, (w - tw) // 2), (h - th) // 2, chunk[0], bmp, color, spacing=spacing, scale=1)
    else:
        w1, h1 = measure_bitmap_text(chunk[0], bmp, spacing=spacing, scale=1)
        w2, h2 = measure_bitmap_text(chunk[1], bmp, spacing=spacing, scale=1)
        gap = max(1, (h - (h1 + h2)) // 3)
        y1 = gap
        y2 = y1 + h1 + gap
        draw_bitmap_text(img, max(0, (w - w1) // 2), y1, chunk[0], bmp, color, spacing=spacing, scale=1)
        draw_bitmap_text(img, max(0, (w - w2) // 2), y2, chunk[1], bmp, color, spacing=spacing, scale=1)
    return img


def parse_lrc(lrc_text: str) -> list[tuple[float, str]]:
    pattern = re.compile(r"\[(\d+):(\d+(?:\.\d+)?)\](.*)")
    lines = []
    for raw in lrc_text.splitlines():
        m = pattern.match(raw.strip())
        if m:
            minutes = int(m.group(1))
            seconds = float(m.group(2))
            lyric = m.group(3).strip()
            lines.append((minutes * 60.0 + seconds, lyric))
    lines.sort(key=lambda item: item[0])
    return lines


def format_mmss(sec: float) -> str:
    sec = max(0, int(sec))
    return f"{sec // 60:02d}:{sec % 60:02d}"


class IPixelApp:
    def __init__(self, root: tk.Tk):
        self.root = root
        self.root.title("iPixel Color Controller + Spotify Karaoke + MPK")
        self.root.geometry("1180x980")
        self.root.minsize(1100, 900)
        self.root.resizable(True, True)

        self.loop = asyncio.new_event_loop()
        self.loop_thread = threading.Thread(target=self._run_loop, daemon=True)
        self.loop_thread.start()

        self.ble_lock = threading.Lock()
        self.is_sending = False

        self.client: Client | None = None
        self.connected_address: str | None = None
        self.clock_running = False
        self.karaoke_running = False
        self.transit_running = False
        self.manual_mode = False
        self.preview_anim_id = None

        self.text_color = "#FFA000"
        self.bar_color = "#FFAA00"
        self.bg_color = "#000000"
        self.devices_map: dict[str, str] = {}

        # Spotify & slajdy
        self.sp_client = None
        self.current_track_id = None
        self.current_lyrics: list[tuple[float, str]] = []
        self.lyric_candidates: list[dict] = []
        self.lyric_candidate_idx: int = 0
        self.slide_items: list[dict] = []
        self.active_slide_idx: int = -1
        self.last_page_key = None
        self.instr_phase = 0

        self._build_ui()
        self._load_spotify_config()
        self._draw_empty_preview()

        default_label = f"{DEFAULT_DEVICE_NAME} ({DEFAULT_DEVICE_ADDRESS})"
        self.devices_map[default_label] = DEFAULT_DEVICE_ADDRESS
        self.device_combo["values"] = [default_label]
        self.device_combo.current(0)

        if AUTO_CONNECT_ON_STARTUP:
            self.root.after(500, self.on_auto_connect)

    def _run_loop(self):
        asyncio.set_event_loop(self.loop)
        self.loop.run_forever()

    def _schedule(self, coro):
        return asyncio.run_coroutine_threadsafe(coro, self.loop)

    def _build_ui(self):
        main_pane = ttk.Frame(self.root)
        main_pane.pack(fill="both", expand=True, padx=6, pady=6)
        main_pane.columnconfigure(0, weight=3, minsize=640)
        main_pane.columnconfigure(1, weight=2, minsize=420)
        main_pane.rowconfigure(0, weight=1)

        left_col = ttk.Frame(main_pane)
        left_col.grid(row=0, column=0, sticky="nsew", padx=(0, 6))

        right_col = ttk.Frame(main_pane)
        right_col.grid(row=0, column=1, sticky="nsew")

        pad = {"padx": 4, "pady": 3}

        # --- Sekcja 0: Podgląd na żywo wyświetlacza LED ---
        preview_frame = ttk.LabelFrame(left_col, text="Podgląd wyświetlacza LED na żywo")
        preview_frame.pack(fill="x", **pad)

        self.preview_canvas = tk.Canvas(preview_frame, width=576, height=144, bg="#111111", highlightthickness=0)
        self.preview_canvas.pack(padx=8, pady=5)

        # --- Sekcja 1: Połączenie Bluetooth ---
        conn_frame = ttk.LabelFrame(left_col, text="1. Połączenie Bluetooth LE")
        conn_frame.pack(fill="x", **pad)

        btn_row = ttk.Frame(conn_frame)
        btn_row.pack(fill="x", padx=8, pady=3)

        self.scan_btn = ttk.Button(btn_row, text="Skanuj", command=self.on_scan)
        self.scan_btn.pack(side="left", padx=(0, 6))

        self.device_combo = ttk.Combobox(btn_row, state="readonly", width=34)
        self.device_combo.pack(side="left", fill="x", expand=True, padx=(0, 6))

        self.conn_btn = ttk.Button(btn_row, text="Połącz", command=self.on_toggle_connect)
        self.conn_btn.pack(side="left")

        info_row = ttk.Frame(conn_frame)
        info_row.pack(fill="x", padx=8, pady=(0, 4))

        self.status_var = tk.StringVar(value="Status: Rozłączono")
        ttk.Label(info_row, textvariable=self.status_var, foreground="#555").pack(side="left")

        ttk.Label(info_row, text="Matryca:").pack(side="right", padx=(10, 4))
        self.height_var = tk.IntVar(value=16)
        self.width_var = tk.IntVar(value=64)
        ttk.Spinbox(info_row, from_=8, to=64, textvariable=self.height_var, width=4, command=self._draw_empty_preview).pack(side="right")
        ttk.Label(info_row, text="x").pack(side="right", padx=2)
        ttk.Spinbox(info_row, from_=16, to=256, textvariable=self.width_var, width=5, command=self._draw_empty_preview).pack(side="right")

        # --- Sekcja 2: Tekst ---
        text_frame = ttk.LabelFrame(left_col, text="2. Wyświetlanie tekstu (1 lub 2 linie, PL)")
        text_frame.pack(fill="x", **pad)

        mode_row = ttk.Frame(text_frame)
        mode_row.pack(fill="x", padx=8, pady=2)
        self.lines_var = tk.IntVar(value=1)
        ttk.Radiobutton(mode_row, text="1 linia", variable=self.lines_var, value=1, command=self._toggle_line2).pack(side="left")
        ttk.Radiobutton(mode_row, text="2 linie", variable=self.lines_var, value=2, command=self._toggle_line2).pack(side="left", padx=12)

        self.line1_entry = ttk.Entry(text_frame)
        self.line1_entry.insert(0, "ZAŻÓŁĆ GĘŚLĄ")
        self.line1_entry.pack(fill="x", padx=8, pady=(0, 2))

        self.line2_entry = ttk.Entry(text_frame, state="disabled")
        self.line2_entry.insert(0, "JAŹŃ LED 5x7")
        self.line2_entry.pack(fill="x", padx=8, pady=(0, 3))

        style_row = ttk.Frame(text_frame)
        style_row.pack(fill="x", padx=8, pady=2)
        ttk.Label(style_row, text="Czcionka:").pack(side="left")
        self.font_var = tk.StringVar(value="Bitmap 5x7 (LED Classic)")
        ttk.Combobox(style_row, textvariable=self.font_var, values=ALL_FONT_NAMES, state="readonly", width=22).pack(side="left", padx=(4, 8))
        ttk.Label(style_row, text="Skala:").pack(side="left")
        self.font_size_var = tk.IntVar(value=1)
        ttk.Spinbox(style_row, from_=1, to=32, textvariable=self.font_size_var, width=4).pack(side="left", padx=(4, 8))
        self.color_btn = tk.Button(style_row, text="Kolor", bg=self.text_color, command=self.pick_color, width=8)
        self.color_btn.pack(side="left")

        bmp_row = ttk.Frame(text_frame)
        bmp_row.pack(fill="x", padx=8, pady=2)
        ttk.Label(bmp_row, text="Odstęp:").pack(side="left")
        self.spacing_var = tk.IntVar(value=1)
        ttk.Spinbox(bmp_row, from_=0, to=4, textvariable=self.spacing_var, width=3).pack(side="left", padx=(4, 10))
        self.scroll_var = tk.BooleanVar(value=False)
        ttk.Checkbutton(bmp_row, text="Przewijaj (GIF)", variable=self.scroll_var).pack(side="left")
        ttk.Label(bmp_row, text="ms:").pack(side="right", padx=(4, 2))
        self.speed_var = tk.IntVar(value=80)
        ttk.Spinbox(bmp_row, from_=30, to=300, increment=10, textvariable=self.speed_var, width=5).pack(side="right")

        btn_text_row = ttk.Frame(text_frame)
        btn_text_row.pack(fill="x", padx=8, pady=4)
        self.preview_btn = ttk.Button(btn_text_row, text="Podgląd lokalny", command=self.on_preview_text)
        self.preview_btn.pack(side="left", fill="x", expand=True, padx=(0, 6))
        self.send_text_btn = ttk.Button(btn_text_row, text="Wyślij tekst", command=self.on_send_text, state="disabled")
        self.send_text_btn.pack(side="left", fill="x", expand=True)

        # --- Sekcja 3: Zegar ---
        clock_frame = ttk.LabelFrame(left_col, text="3. Zegar czasu rzeczywistego (HH:MM:SS)")
        clock_frame.pack(fill="x", **pad)
        clock_row = ttk.Frame(clock_frame)
        clock_row.pack(fill="x", padx=8, pady=4)
        self.start_clock_btn = ttk.Button(clock_row, text="Uruchom zegar", command=self.on_start_clock, state="disabled")
        self.start_clock_btn.pack(side="left", fill="x", expand=True, padx=(0, 6))
        self.stop_clock_btn = ttk.Button(clock_row, text="Zatrzymaj zegar", command=self.on_stop_clock, state="disabled")
        self.stop_clock_btn.pack(side="left", fill="x", expand=True)

        # --- Sekcja 4: Spotify Karaoke ---
        sp_frame = ttk.LabelFrame(left_col, text="4. Spotify Karaoke (PL + pasek od lewej do prawej)")
        sp_frame.pack(fill="x", **pad)

        cred_row = ttk.Frame(sp_frame)
        cred_row.pack(fill="x", padx=8, pady=2)
        ttk.Label(cred_row, text="ID:").pack(side="left")
        self.sp_id_entry = ttk.Entry(cred_row, width=24)
        self.sp_id_entry.pack(side="left", padx=(4, 10))
        ttk.Label(cred_row, text="Secret:").pack(side="left")
        self.sp_secret_entry = ttk.Entry(cred_row, width=24, show="*")
        self.sp_secret_entry.pack(side="left", padx=(4, 0))

        sp_opt_row = ttk.Frame(sp_frame)
        sp_opt_row.pack(fill="x", padx=8, pady=2)
        ttk.Label(sp_opt_row, text="Czcionka:").pack(side="left")
        self.karaoke_font_var = tk.StringVar(value="Tylko 5x7 (najczytelniejsze)")
        font_k_combo = ttk.Combobox(
            sp_opt_row,
            textvariable=self.karaoke_font_var,
            values=["Tylko 5x7 (najczytelniejsze)", "5x7 / 4x6 (więcej tekstu)"],
            state="readonly",
            width=26,
        )
        font_k_combo.pack(side="left", padx=(4, 10))
        font_k_combo.bind("<<ComboboxSelected>>", lambda e: self._rebuild_slides_ui())
        self.karaoke_scroll_var = tk.BooleanVar(value=False)
        ttk.Checkbutton(sp_opt_row, text="Przewijaj", variable=self.karaoke_scroll_var).pack(side="left")

        offset_row = ttk.Frame(sp_frame)
        offset_row.pack(fill="x", padx=8, pady=2)
        ttk.Label(offset_row, text="Wyprzedzenie:").pack(side="left")
        self.lyric_offset_var = tk.DoubleVar(value=0.8)
        self.lyric_offset_label_var = tk.StringVar(value="+0.8 s")

        def _on_offset_change(val):
            self.lyric_offset_label_var.set(f"{round(float(val), 1):+.1f} s")

        ttk.Scale(offset_row, from_=-2.0, to=5.0, variable=self.lyric_offset_var, command=_on_offset_change).pack(
            side="left", fill="x", expand=True, padx=8
        )
        ttk.Label(offset_row, textvariable=self.lyric_offset_label_var, width=7, font=("Consolas", 9, "bold")).pack(side="right")

        sp_btn_row = ttk.Frame(sp_frame)
        sp_btn_row.pack(fill="x", padx=8, pady=4)
        self.start_karaoke_btn = ttk.Button(sp_btn_row, text="Uruchom Karaoke", command=self.on_start_karaoke)
        self.start_karaoke_btn.pack(side="left", fill="x", expand=True, padx=(0, 4))
        self.next_lyric_btn = ttk.Button(sp_btn_row, text="Inna wersja LRC", command=self.on_next_lyric_candidate, state="disabled")
        self.next_lyric_btn.pack(side="left", padx=(0, 4))
        self.stop_karaoke_btn = ttk.Button(sp_btn_row, text="Zatrzymaj", command=self.on_stop_karaoke, state="disabled")
        self.stop_karaoke_btn.pack(side="left", fill="x", expand=True)

        self.now_playing_var = tk.StringVar(value="Aktualnie: —")
        ttk.Label(sp_frame, textvariable=self.now_playing_var, foreground="#0077aa").pack(anchor="w", padx=8, pady=(0, 3))

        # --- Sekcja 6: Tablica odjazdów MPK (2 linie 4x6) ---
        mpk_frame = ttk.LabelFrame(left_col, text="6. Tablica odjazdów MPK (2 linie, 4x6)")
        mpk_frame.pack(fill="x", **pad)

        mpk_row1 = ttk.Frame(mpk_frame)
        mpk_row1.pack(fill="x", padx=8, pady=2)
        ttk.Label(mpk_row1, text="Miasto:").pack(side="left")
        self.mpk_city_entry = ttk.Entry(mpk_row1, width=14)
        self.mpk_city_entry.insert(0, "legnica")
        self.mpk_city_entry.pack(side="left", padx=(4, 6))
        ttk.Label(mpk_row1, text="Przystanki:").pack(side="left")
        self.mpk_stop_entry = ttk.Entry(mpk_row1)
        self.mpk_stop_entry.insert(0, "dworcowa-pkp01-5zkwi")
        self.mpk_stop_entry.pack(side="left", fill="x", expand=True, padx=(4, 6))
        self.mpk_browse_btn = ttk.Button(mpk_row1, text="Przeglądaj…", command=self.on_mpk_browse)
        self.mpk_browse_btn.pack(side="left")

        mpk_row2 = ttk.Frame(mpk_frame)
        mpk_row2.pack(fill="x", padx=8, pady=2)
        ttk.Label(mpk_row2, text="Filtr linii:").pack(side="left")
        self.mpk_filter_entry = ttk.Entry(mpk_row2, width=12)
        self.mpk_filter_entry.pack(side="left", padx=(4, 10))
        ttk.Label(mpk_row2, text="Max min:").pack(side="left")
        self.mpk_max_min_var = tk.IntVar(value=30)
        ttk.Spinbox(mpk_row2, from_=1, to=120, textvariable=self.mpk_max_min_var, width=4).pack(side="left", padx=(2, 8))
        ttk.Label(mpk_row2, text="Strona (s):").pack(side="left")
        self.mpk_page_sec_var = tk.IntVar(value=6)
        ttk.Spinbox(mpk_row2, from_=3, to=30, textvariable=self.mpk_page_sec_var, width=3).pack(side="left", padx=(2, 8))
        ttk.Label(mpk_row2, text="Odśw. (s):").pack(side="left")
        self.mpk_refresh_var = tk.IntVar(value=30)
        ttk.Spinbox(mpk_row2, from_=10, to=180, textvariable=self.mpk_refresh_var, width=4).pack(side="left", padx=(2, 8))
        self.mpk_scroll_var = tk.BooleanVar(value=True)
        ttk.Checkbutton(mpk_row2, text="Przewijaj", variable=self.mpk_scroll_var).pack(side="left")

        mpk_row3 = ttk.Frame(mpk_frame)
        mpk_row3.pack(fill="x", padx=8, pady=(2, 4))
        ttk.Label(mpk_row3, text="Jasność (LED):").pack(side="left")
        self.mpk_brightness_var = tk.IntVar(value=100)
        self.mpk_brightness_label = tk.StringVar(value="100%")

        def _on_mpk_brightness(_=None):
            v = int(self.mpk_brightness_var.get())
            self.mpk_brightness_label.set(f"{v}%")

        ttk.Scale(
            mpk_row3, from_=10, to=100, orient="horizontal",
            variable=self.mpk_brightness_var, command=_on_mpk_brightness, length=120,
        ).pack(side="left", padx=(4, 4))
        ttk.Label(mpk_row3, textvariable=self.mpk_brightness_label, width=5).pack(side="left", padx=(0, 10))
        self.mpk_demo_btn = ttk.Button(mpk_row3, text="Test", command=self.on_mpk_demo)
        self.mpk_demo_btn.pack(side="left", padx=(0, 6))
        self.start_mpk_btn = ttk.Button(mpk_row3, text="Start MPK", command=self.on_start_mpk)
        self.start_mpk_btn.pack(side="left", fill="x", expand=True, padx=(0, 6))
        self.stop_mpk_btn = ttk.Button(mpk_row3, text="Stop", command=self.on_stop_mpk, state="disabled")
        self.stop_mpk_btn.pack(side="left", fill="x", expand=True)

        # --- Logi ---
        log_frame = ttk.LabelFrame(left_col, text="Log zdarzeń")
        log_frame.pack(fill="both", expand=True, **pad)
        self.log_text = tk.Text(log_frame, height=6, state="disabled", font=("Consolas", 9))
        self.log_text.pack(fill="both", expand=True, padx=6, pady=4)

        # --- PRAWA KOLUMNA: Pełny tekst karaoke ---
        lyrics_panel = ttk.LabelFrame(right_col, text="5. Pełny tekst (podział na ekrany LED + ręczne)")
        lyrics_panel.pack(fill="both", expand=True, **pad)

        ctrl_row = ttk.Frame(lyrics_panel)
        ctrl_row.pack(fill="x", padx=6, pady=6)
        self.prev_slide_btn = ttk.Button(ctrl_row, text="◀ Poprzedni", command=self.on_prev_slide)
        self.prev_slide_btn.pack(side="left", fill="x", expand=True, padx=(0, 3))
        self.next_slide_btn = ttk.Button(ctrl_row, text="Następny ▶", command=self.on_next_slide)
        self.next_slide_btn.pack(side="left", fill="x", expand=True, padx=(3, 3))

        self.manual_var = tk.BooleanVar(value=False)
        ttk.Checkbutton(
            lyrics_panel,
            text="Tryb ręczny (zatrzymaj auto-sync Spotify)",
            variable=self.manual_var,
            command=self.on_toggle_manual,
        ).pack(anchor="w", padx=8, pady=(0, 4))

        list_frame = ttk.Frame(lyrics_panel)
        list_frame.pack(fill="both", expand=True, padx=6, pady=(0, 6))
        yscroll = ttk.Scrollbar(list_frame, orient="vertical")
        xscroll = ttk.Scrollbar(list_frame, orient="horizontal")
        self.slides_listbox = tk.Listbox(
            list_frame,
            font=("Consolas", 10),
            activestyle="dotbox",
            selectmode="single",
            yscrollcommand=yscroll.set,
            xscrollcommand=xscroll.set,
            width=48,
            height=28,
        )
        yscroll.config(command=self.slides_listbox.yview)
        xscroll.config(command=self.slides_listbox.xview)
        yscroll.pack(side="right", fill="y")
        xscroll.pack(side="bottom", fill="x")
        self.slides_listbox.pack(side="left", fill="both", expand=True)
        self.slides_listbox.bind("<<ListboxSelect>>", self.on_slide_listbox_select)

    # --- Tablica odjazdów MPK ---
    # Aliasy nazw → klucz API
    CITY_ALIASES = {
        "leg": "legnica",
        "warszawa": "warsaw",
        "wawa": "warsaw",
        "waw": "warsaw",
        "poznań": "poznan",
        "wrocław": "wroclaw",
        "kraków": "krakow",
        "krakow": "krakow",
        "łódź": "lodz",
        "lodz": "lodz",
        "bielsko-biała": "bielskoBiala",
        "bielsko-biala": "bielskoBiala",
        "bielsko biała": "bielskoBiala",
        "bielsko biala": "bielskoBiala",
        "bielskobiala": "bielskoBiala",
        "bielsko": "bielskoBiala",
        "gdansk": "gdansk",
        "gdańsk": "gdansk",
    }
    # Miasta obsługiwane przez api.zbiorkom.live/api6-open
    ZBIORKOM_CITIES = [
        "legnica", "lodz", "bielskoBiala", "warsaw", "krakow",
        "poznan", "wroclaw", "lublin", "kielce",
        "elblag", "leszno", "tarnow", "walbrzych", "olsztyn", "opole",
        "radom", "czestochowa", "bydgoszcz", "torun", "gdynia", "rzeszow",
        "bialystok", "gorzow", "suwalki", "przemysl", "rybnik", "kutno",
        "mielec", "oswiecim", "siedlce", "plock", "pila", "krosno",
        "koszalin", "konin", "kalisz",
    ]
    # Miasta z dedykowanym API (poza zbiorkom.live)
    EXTRA_CITIES: list[str] = []
    ALL_CITIES = ZBIORKOM_CITIES + EXTRA_CITIES

    def on_mpk_demo(self):
        self.on_stop_clock()
        self.on_stop_karaoke()
        self.on_stop_mpk()
        w, h = self.width_var.get(), self.height_var.get()
        # 4 odjazdy → 2 strony; kropki na dole
        all_deps = [
            ("5", "Iwaszkiewicza - Pętla przez Centrum", "2m", True, 0),
            ("18", "Piekary - Dworzec PKP", "7m", False, 0),
            ("3", "Piastowska", "12m", True, 0),
            ("8", "Lotnisko", "19m", False, 0),
        ]
        do_scroll = self.mpk_scroll_var.get()
        bright = max(0.1, min(1.0, int(self.mpk_brightness_var.get() or 100) / 100.0))
        page_count = (len(all_deps) + 1) // 2
        page = 0
        demo = all_deps[page * 2: page * 2 + 2]
        # Podgląd w aplikacji zawsze 100% jasności
        preview_frames = render_transit_board_frames(
            demo, w, h, self.bg_color, scroll=do_scroll, page=page, page_count=page_count,
            brightness=1.0,
        )
        # Na fizyczną tablicę LED wysyłamy z wybraną jasnością
        led_frames = (
            preview_frames if bright >= 0.995
            else [_apply_brightness(f, bright) for f in preview_frames]
        )
        if len(preview_frames) > 1:
            self._play_preview_frames(preview_frames, 160)
            if self.client and not self.is_sending:
                temp_path = "_ipixel_mpk.gif"
                led_frames[0].save(
                    temp_path, format="GIF", save_all=True,
                    append_images=led_frames[1:], duration=160, loop=0,
                )
                self._schedule(self._async_send_single_png(temp_path))
        else:
            self._stop_preview_anim()
            self._update_preview_image(preview_frames[0])
            if self.client and not self.is_sending:
                temp_path = "_ipixel_mpk.png"
                led_frames[0].save(temp_path, format="PNG")
                self._schedule(self._async_send_single_png(temp_path))
        self.log(f"Demo MPK: strona {page + 1}/{page_count}, kropki na dole (cyjan = aktywna).")

    def _parse_stop_ids(self, raw: str) -> list[str]:
        return [x.strip() for x in (raw or "").replace(";", ",").split(",") if x.strip()]

    def _normalize_city(self, city: str) -> str:
        raw = (city or "").strip()
        c = raw.lower()
        if c in self.CITY_ALIASES:
            return self.CITY_ALIASES[c]
        for zc in self.ZBIORKOM_CITIES:
            if zc.lower() == c:
                return zc
        return c

    def _is_zbiorkom_city(self, city: str) -> bool:
        c = self._normalize_city(city)
        return c in self.ZBIORKOM_CITIES

    def _fetch_departures(self, city: str, stop_ids: list[str], line_filter: set[str]) -> list:
        """Pobiera i scala odjazdy z wielu przystanków, sortuje po ETA.
        Wiersz: (linia, kierunek, eta, is_realtime, delay_sec).
        """
        city_norm = self._normalize_city(city)
        merged = []
        errors: list[str] = []
        for sid in stop_ids:
            try:
                if city_norm == "lodz" and (sid.isdigit() or sid.lower().startswith(("num:", "id:"))):
                    rows = self._fetch_lodz(sid, line_filter)
                elif city_norm == "bielskoBiala":
                    rows = self._fetch_bielsko_biala(sid, line_filter)
                elif self._is_zbiorkom_city(city_norm):
                    rows = self._fetch_zbiorkom(city_norm, sid, line_filter)
                else:
                    rows = self._fetch_kiedyprzyjedzie_single(city_norm, sid, line_filter)
                merged.extend(rows)
            except Exception as e:
                errors.append(f"{sid}: {e}")
        merged.sort(key=lambda r: _transit_eta_minutes(r[2]))
        seen = set()
        unique = []
        for row in merged:
            key = (row[0], row[1], row[2])
            if key in seen:
                continue
            seen.add(key)
            unique.append(row)
        if errors and not unique:
            raise RuntimeError("; ".join(errors[:3]))
        return unique

    def _fetch_lodz(self, stop_id: str, line_filter: set[str]) -> list:
        """Odjazdy z MPK Łódź: slug z zbiorkom.live lub numer/ID z rozklady.lodz.pl.
        Obsługuje też prefiksy 'num:0001' (busStopNum) i 'id:543' (busStopId).
        """
        stop_id = (stop_id or "").strip()
        if not stop_id:
            return []
        low = stop_id.lower()
        if not (stop_id.isdigit() or low.startswith(("num:", "id:"))):
            return self._fetch_zbiorkom("lodz", stop_id, line_filter)

        if low.startswith("id:"):
            params = {"busStopId": stop_id[3:].strip()}
        elif low.startswith("num:"):
            params = {"busStopNum": stop_id[4:].strip()}
        else:
            params = {"busStopNum": stop_id}

        url = "https://rozklady.lodz.pl/Home/GetTimetableReal"
        headers = {"User-Agent": "iPixelTransitBoard/1.0"}
        resp = requests.get(url, params=params, headers=headers, timeout=10)
        resp.raise_for_status()
        text = resp.text.strip()
        parsed = []

        # XML: <R nr="10B" dir="OLECHÓW"><S th="" tm="5 min" t="5 min" m="2" s="295" nb="4728" /></R>
        # m="1"/"2" lub niepuste nb = pomiar na żywo; m="3" = rozkład
        if text.startswith("<"):
            root = ET.fromstring(text)
            for r_el in root.findall(".//R"):
                line_no = str(r_el.attrib.get("nr") or "").strip()
                if not line_no or (line_filter and line_no not in line_filter):
                    continue
                dest = str(r_el.attrib.get("dir") or "").strip()
                s_el = r_el.find("S")
                if s_el is None:
                    continue
                sec_raw = s_el.attrib.get("s")
                if sec_raw is not None and sec_raw != "":
                    try:
                        sec_val = int(sec_raw)
                        if sec_val < -60:
                            continue
                        mins = max(0, sec_val // 60)
                        eta = "<1m" if mins == 0 else f"{mins}m"
                    except ValueError:
                        eta = str(s_el.attrib.get("t") or "?").strip()
                else:
                    t_attr = str(s_el.attrib.get("t") or "").strip()
                    eta = t_attr if t_attr else "?"
                m_attr = str(s_el.attrib.get("m") or "").strip()
                nb_attr = str(s_el.attrib.get("nb") or "").strip()
                is_rt = (m_attr in ("1", "2")) or bool(nb_attr)
                parsed.append((line_no, dest, eta, is_rt, 0))
            return parsed

        # Fallback JSON
        data = resp.json()
        rows = data if isinstance(data, list) else data.get("departures", [])
        for r in rows:
            line_no = str(r.get("line") or r.get("nr") or "").strip()
            if not line_no or (line_filter and line_no not in line_filter):
                continue
            dest = str(r.get("direction") or r.get("dir") or "").strip()
            sec = r.get("seconds") or r.get("s")
            if isinstance(sec, (int, float)):
                if sec < -60:
                    continue
                mins = max(0, int(sec) // 60)
                eta = "<1m" if mins == 0 else f"{mins}m"
            else:
                eta = str(r.get("time") or "?").strip()
            parsed.append((line_no, dest, eta, bool(r.get("isRealtime", False)), 0))
        return parsed

    def _load_lodz_stops(self) -> list[dict]:
        """Lista przystanków MPK Łódź z api.zbiorkom.live."""
        return self._load_zbiorkom_stops("lodz")

    def _fetch_bielsko_biala(self, stop_id: str, line_filter: set[str]) -> list:
        """Odjazdy dla Bielska-Białej (MZK Bielsko-Biała) przez api.zbiorkom.live."""
        return self._fetch_zbiorkom("bielskoBiala", stop_id, line_filter)

    def _fetch_kiedyprzyjedzie_single(self, city: str, stop_id: str, line_filter: set[str]) -> list:
        """Odjazdy z KiedyPrzyjedzie (brak flagi live → traktowane jako rozkład)."""
        url = f"https://{city}.kiedyprzyjedzie.pl/api/departures/{stop_id}"
        headers = {"User-Agent": "iPixelTransitBoard/1.0"}
        resp = requests.get(url, headers=headers, timeout=8)
        resp.raise_for_status()
        data = resp.json()

        rows_raw = data.get("rows", []) if isinstance(data, dict) else []
        now_ts = int(time.time())
        parsed = []
        for r in rows_raw:
            line_no = str(r.get("line_name") or r.get("line") or "").strip()
            if line_filter and line_no not in line_filter:
                continue
            dest = str(r.get("direction_name") or r.get("direction") or "").strip()
            raw_time = r.get("time")
            # heurystyka: jeśli API podaje flagę realtime
            is_rt = bool(r.get("realtime") or r.get("isRealtime") or r.get("live"))
            delay_sec = int(r.get("delay") or 0)
            if isinstance(raw_time, (int, float)):
                mins = max(0, int((raw_time - now_ts) // 60)) if raw_time > 1_000_000_000 else int(raw_time // 60)
                eta = "<1m" if mins == 0 else f"{mins}m"
            else:
                eta = str(raw_time or "").strip()
            parsed.append((line_no, dest, eta, is_rt, delay_sec))
        return parsed

    def _fetch_zbiorkom(self, city: str, stop_id: str, line_filter: set[str]) -> list:
        """Odjazdy z api.zbiorkom.live – isRealtime z API."""
        stop_id = (stop_id or "").strip()
        if not stop_id:
            return []
        city = self._normalize_city(city)

        url = f"https://api.zbiorkom.live/api6-open/{city}/stops/{stop_id}"
        headers = {"User-Agent": "iPixelTransitBoard/1.0", "Accept": "application/json"}
        resp = requests.get(url, headers=headers, timeout=10)
        resp.raise_for_status()
        data = resp.json()

        now_ms = int(time.time() * 1000)
        parsed = []
        for dep in data.get("departures", []) if isinstance(data, dict) else []:
            if dep.get("isCancelled"):
                continue
            trip = dep.get("trip") or {}
            route = trip.get("route") or {}
            line_no = str(route.get("name") or route.get("id") or "").strip()
            if line_filter and line_no not in line_filter:
                continue

            dest = str(trip.get("headsign") or "").strip()
            if not dest:
                dest_obj = trip.get("destination") or {}
                dest = str(dest_obj.get("name") or "").strip()

            is_rt = bool(dep.get("isRealtime"))
            # api.zbiorkom.live zwraca delay w milisekundach!
            delay_ms = int(dep.get("delay") or 0)
            delay_sec = delay_ms // 1000
            sched_ms = dep.get("scheduledDeparture")
            if isinstance(sched_ms, (int, float)) and sched_ms > 0:
                eta_ms = int(sched_ms) + delay_ms
                if eta_ms < now_ms - 60_000:
                    continue
                mins = max(0, int((eta_ms - now_ms) // 60_000))
                eta = "<1m" if mins == 0 else f"{mins}m"
            else:
                eta = "?"

            parsed.append((line_no, dest, eta, is_rt, delay_sec))
        return parsed

    def _load_zbiorkom_stops(self, city: str) -> list[dict]:
        """Lista przystanków miasta ze zbiorkom.live (w tym lodz i bielskoBiala)."""
        city = self._normalize_city(city)

        url = f"https://api.zbiorkom.live/api6-open/{city}/stops"
        headers = {"User-Agent": "iPixelTransitBoard/1.0", "Accept": "application/json"}
        resp = requests.get(url, headers=headers, timeout=15)
        resp.raise_for_status()
        data = resp.json()
        result = []
        for s in data.get("stops", []) if isinstance(data, dict) else []:
            if not isinstance(s, (list, tuple)) or len(s) < 3:
                continue
            sid = str(s[0])
            name = str(s[2] or "")
            code = str(s[3] or "") if len(s) > 3 else ""
            lines = []
            if len(s) > 8 and isinstance(s[8], list):
                for ln in s[8]:
                    if isinstance(ln, (list, tuple)) and ln:
                        lines.append(str(ln[0]))
                    elif isinstance(ln, dict):
                        lines.append(str(ln.get("name") or ln.get("id") or ""))
            result.append({"id": sid, "name": name, "code": code, "lines": sorted(set(x for x in lines if x))})
        result.sort(key=lambda x: (x["name"].lower(), x["code"]))
        return result

    def on_mpk_browse(self):
        """Okno: wybór miasta, wielu przystanków i linii."""
        dlg = tk.Toplevel(self.root)
        dlg.title("Przeglądarka miast i przystanków MPK")
        dlg.geometry("720x520")
        dlg.transient(self.root)
        dlg.grab_set()

        top = ttk.Frame(dlg, padding=8)
        top.pack(fill="x")
        ttk.Label(top, text="Miasto:").pack(side="left")
        city_var = tk.StringVar(value=self.mpk_city_entry.get().strip() or "legnica")
        city_combo = ttk.Combobox(top, textvariable=city_var, values=self.ALL_CITIES, width=18)
        city_combo.pack(side="left", padx=(4, 10))
        ttk.Label(top, text="Szukaj przystanku:").pack(side="left")
        search_var = tk.StringVar()
        search_entry = ttk.Entry(top, textvariable=search_var, width=28)
        search_entry.pack(side="left", padx=(4, 8))
        load_btn = ttk.Button(top, text="Wczytaj listę")
        load_btn.pack(side="left")
        status_var = tk.StringVar(value="Wybierz miasto i kliknij „Wczytaj listę”.")
        ttk.Label(dlg, textvariable=status_var, foreground="#555").pack(anchor="w", padx=12)

        body = ttk.Frame(dlg, padding=8)
        body.pack(fill="both", expand=True)
        body.columnconfigure(0, weight=3)
        body.columnconfigure(1, weight=2)
        body.rowconfigure(1, weight=1)

        ttk.Label(body, text="Przystanki (Ctrl/Shift = wiele):").grid(row=0, column=0, sticky="w")
        ttk.Label(body, text="Linie na zaznaczonych:").grid(row=0, column=1, sticky="w")

        stops_frame = ttk.Frame(body)
        stops_frame.grid(row=1, column=0, sticky="nsew", padx=(0, 8))
        stops_scroll = ttk.Scrollbar(stops_frame)
        stops_scroll.pack(side="right", fill="y")
        stops_list = tk.Listbox(
            stops_frame, selectmode="extended", exportselection=False,
            yscrollcommand=stops_scroll.set, font=("Segoe UI", 9),
        )
        stops_list.pack(side="left", fill="both", expand=True)
        stops_scroll.config(command=stops_list.yview)

        lines_frame = ttk.Frame(body)
        lines_frame.grid(row=1, column=1, sticky="nsew")
        lines_scroll = ttk.Scrollbar(lines_frame)
        lines_scroll.pack(side="right", fill="y")
        lines_list = tk.Listbox(
            lines_frame, selectmode="extended", exportselection=False,
            yscrollcommand=lines_scroll.set, font=("Segoe UI", 10),
        )
        lines_list.pack(side="left", fill="both", expand=True)
        lines_scroll.config(command=lines_list.yview)

        stops_cache: list[dict] = []
        filtered: list[dict] = []

        def apply_filter(*_):
            q = search_var.get().strip().lower()
            stops_list.delete(0, "end")
            filtered.clear()
            for s in stops_cache:
                label = f"{s['name']}" + (f" [{s['code']}]" if s["code"] else "")
                hay = f"{s['name']} {s['code']} {s['id']}".lower()
                if not q or q in hay:
                    filtered.append(s)
                    stops_list.insert("end", label)
            status_var.set(f"Przystanków: {len(filtered)} / {len(stops_cache)}")

        def refresh_lines(*_):
            lines_list.delete(0, "end")
            sel = stops_list.curselection()
            if not sel:
                return
            all_lines: set[str] = set()
            for idx in sel:
                if 0 <= idx < len(filtered):
                    all_lines.update(filtered[idx]["lines"])
            for ln in sorted(all_lines, key=lambda x: (len(x), x)):
                lines_list.insert("end", ln)

        def do_load():
            city = self._normalize_city(city_var.get())
            if not city:
                messagebox.showwarning("Miasto", "Wpisz nazwę miasta.", parent=dlg)
                return
            city_var.set(city)
            status_var.set(f"Pobieranie przystanków: {city}…")
            dlg.update_idletasks()
            try:
                data = self._load_zbiorkom_stops(city)
            except Exception as e:
                status_var.set(f"Błąd: {e}")
                messagebox.showerror(
                    "Błąd",
                    f"Nie udało się wczytać przystanków dla „{city}”.\n\n{e}\n\n"
                    "Dla miast bez listy wpisz ID ręcznie.",
                    parent=dlg,
                )
                return
            stops_cache.clear()
            stops_cache.extend(data)
            apply_filter()
            lines_list.delete(0, "end")
            if not data:
                status_var.set("Brak przystanków (miasto niedostępne w wybranym API).")

        def apply_selection():
            city = self._normalize_city(city_var.get())
            sel = stops_list.curselection()
            if not sel:
                messagebox.showwarning("Wybór", "Zaznacz co najmniej jeden przystanek.", parent=dlg)
                return
            stop_ids = [filtered[i]["id"] for i in sel if 0 <= i < len(filtered)]
            line_sel = lines_list.curselection()
            line_vals = [lines_list.get(i) for i in line_sel] if line_sel else []

            self.mpk_city_entry.delete(0, "end")
            self.mpk_city_entry.insert(0, city)
            self.mpk_stop_entry.delete(0, "end")
            self.mpk_stop_entry.insert(0, ",".join(stop_ids))
            self.mpk_filter_entry.delete(0, "end")
            if line_vals:
                self.mpk_filter_entry.insert(0, ",".join(line_vals))
            names = [filtered[i]["name"] for i in sel if 0 <= i < len(filtered)]
            self.log(
                f"MPK: {city} | {len(stop_ids)} przyst. ({', '.join(names[:3])}{'…' if len(names) > 3 else ''})"
                + (f" | linie: {','.join(line_vals)}" if line_vals else "")
            )
            dlg.destroy()

        load_btn.config(command=do_load)
        search_var.trace_add("write", lambda *_: apply_filter())
        stops_list.bind("<<ListboxSelect>>", refresh_lines)

        bottom = ttk.Frame(dlg, padding=8)
        bottom.pack(fill="x")
        ttk.Button(bottom, text="Anuluj", command=dlg.destroy).pack(side="right")
        ttk.Button(bottom, text="Zastosuj wybór", command=apply_selection).pack(side="right", padx=6)
        ttk.Label(
            bottom,
            text="Wiele przystanków → scalone odjazdy. Linie: puste = wszystkie.",
            foreground="#666",
        ).pack(side="left")

        # Auto-load if city already set
        if city_var.get().strip():
            dlg.after(100, do_load)

    def on_start_mpk(self):
        city = self.mpk_city_entry.get().strip()
        stop_raw = self.mpk_stop_entry.get().strip()
        stop_ids = self._parse_stop_ids(stop_raw)
        if not city or not stop_ids:
            messagebox.showwarning(
                "Brak danych",
                "Wpisz miasto oraz ID przystanku (lub kilka po przecinku).\n\n"
                "Użyj przycisku „Przeglądaj…” aby wybrać z listy.",
            )
            return
        # Unikaj równoległych pętli (powód skakania liczby stron)
        if self.transit_running:
            self.transit_running = False
            self._mpk_generation = getattr(self, "_mpk_generation", 0) + 1
        self.on_stop_clock()
        self.on_stop_karaoke()
        self._stop_preview_anim()
        self._mpk_generation = getattr(self, "_mpk_generation", 0) + 1
        gen = self._mpk_generation
        self.transit_running = True
        self.start_mpk_btn.config(state="disabled")
        self.stop_mpk_btn.config(state="normal")
        self.log(f"Uruchomiono tablicę MPK ({city}, przystanki: {len(stop_ids)}).")
        self._schedule(self._async_mpk_loop(city, stop_ids, gen))

    def on_stop_mpk(self):
        if self.transit_running:
            self.transit_running = False
            self._mpk_generation = getattr(self, "_mpk_generation", 0) + 1
            self.start_mpk_btn.config(state="normal")
            self.stop_mpk_btn.config(state="disabled")
            self.log("Zatrzymano tablicę odjazdów MPK.")

    def _filter_departures_by_max_min(self, departures: list, max_min: int) -> list:
        """Zostaw odjazdy z ETA ≤ max_min (już posortowane rosnąco)."""
        if max_min <= 0:
            return list(departures)
        out = []
        for row in departures:
            mins = _transit_eta_minutes(row[2] if len(row) > 2 else "")
            if mins <= max_min:
                out.append(row)
        return out

    async def _show_mpk_frames(
        self,
        preview_frames: list,
        temp_png: str,
        temp_gif: str,
        duration_ms: int = 160,
        led_brightness: float = 1.0,
    ):
        """Pokazuje jasne klatki (100%) w podglądzie aplikacji, a na LED wysyła z wybraną jasnością."""
        b = max(0.05, min(1.0, float(led_brightness)))
        led_frames = (
            preview_frames if b >= 0.995
            else [_apply_brightness(f, b) for f in preview_frames]
        )
        if len(preview_frames) > 1:
            self.root.after(0, lambda f=preview_frames, d=duration_ms: self._play_preview_frames(f, d))
            if self.client and not self.is_sending:
                led_frames[0].save(
                    temp_gif, format="GIF", save_all=True,
                    append_images=led_frames[1:], duration=duration_ms, loop=0,
                )
                await asyncio.to_thread(self._safe_send_image, temp_gif)
        else:
            self._stop_preview_anim()
            self._update_preview_image(preview_frames[0])
            if self.client and not self.is_sending:
                led_frames[0].save(temp_png, format="PNG")
                await asyncio.to_thread(self._safe_send_image, temp_png)

    async def _async_mpk_loop(self, city: str, stop_ids: list[str], generation: int = 0):
        temp_png = "_ipixel_mpk.png"
        temp_gif = "_ipixel_mpk.gif"
        last_sig = None  # (liczba odjazdów, liczba stron) – log tylko przy zmianie
        # Max 4 strony (8 odjazdów) – stabilny, czytelny wskaźnik kropek
        MAX_PAGES = 4

        def still_active() -> bool:
            return self.transit_running and getattr(self, "_mpk_generation", 0) == generation

        while still_active():
            try:
                raw_filter = self.mpk_filter_entry.get().strip()
                line_filter = {x.strip() for x in raw_filter.split(",") if x.strip()} if raw_filter else set()
                max_min = int(self.mpk_max_min_var.get() or 30)
                page_sec = max(3, int(self.mpk_page_sec_var.get() or 6))
                refresh_sec = max(10, int(self.mpk_refresh_var.get() or 30))

                departures = await asyncio.to_thread(self._fetch_departures, city, stop_ids, line_filter)
                if not still_active():
                    break
                departures = self._filter_departures_by_max_min(departures, max_min)
                # Stały limit: max 8 najbliższych → max 4 strony (bez skoków 2↔3 przy szumie API)
                departures = departures[: MAX_PAGES * 2]
                w, h = self.width_var.get(), self.height_var.get()
                do_scroll = bool(self.mpk_scroll_var.get())
                bright = max(0.1, min(1.0, int(self.mpk_brightness_var.get() or 100) / 100.0))

                if not departures:
                    frames = render_transit_board_frames(
                        [("--", "BRAK", "")], w, h, self.bg_color, scroll=False,
                        page=0, page_count=1, brightness=1.0,
                    )
                    if still_active():
                        await self._show_mpk_frames(frames, temp_png, temp_gif, led_brightness=bright)
                    await asyncio.sleep(refresh_sec)
                    continue

                pages = [departures[i:i + 2] for i in range(0, len(departures), 2)]
                page_count = len(pages)
                sig = (len(departures), page_count)
                if sig != last_sig:
                    self.log(f"MPK: {len(departures)} odjazdów ≤{max_min} min → {page_count} stron.")
                    last_sig = sig

                # Pełne cykle stron aż minie refresh_sec (nie ucinaj w połowie strony)
                fetch_started = time.time()
                page_idx = 0
                while still_active():
                    page = pages[page_idx % page_count]
                    bright = max(0.1, min(1.0, int(self.mpk_brightness_var.get() or 100) / 100.0))
                    frames = render_transit_board_frames(
                        page, w, h, self.bg_color, scroll=do_scroll,
                        page=page_idx % page_count, page_count=page_count,
                        brightness=1.0,
                    )
                    if not still_active():
                        break
                    await self._show_mpk_frames(frames, temp_png, temp_gif, 160, led_brightness=bright)
                    anim_sec = max(page_sec, len(frames) * 0.16)
                    # Śpij w krótkich kawałkach, by dało się szybko zatrzymać
                    slept = 0.0
                    while slept < anim_sec and still_active():
                        step = min(0.5, anim_sec - slept)
                        await asyncio.sleep(step)
                        slept += step
                    page_idx += 1
                    # Po pełnym cyklu stron i po refresh_sec → nowe dane
                    if page_idx % page_count == 0 and (time.time() - fetch_started) >= refresh_sec:
                        break
            except Exception as e:
                if still_active():
                    self.log(f"Błąd pobierania odjazdów MPK: {e}")
                await asyncio.sleep(max(10, int(self.mpk_refresh_var.get() or 30)))

        for p in (temp_png, temp_gif):
            if os.path.exists(p):
                try:
                    os.remove(p)
                except OSError:
                    pass

    # --- Obsługa pełnej listy slajdów i ręcznego sterowania ---
    def _rebuild_slides_ui(self):
        self.slide_items.clear()
        w = self.width_var.get()
        h = self.height_var.get()
        font_mode = self.karaoke_font_var.get()

        if not self.current_lyrics:
            self.root.after(0, lambda: self.slides_listbox.delete(0, "end"))
            return

        total = len(self.current_lyrics)
        for idx, (ts, text) in enumerate(self.current_lyrics):
            next_ts = self.current_lyrics[idx + 1][0] if idx + 1 < total else ts + 5.0
            dur = max(0.8, next_ts - ts)
            if not text.strip():
                self.slide_items.append({
                    "start": ts,
                    "end": next_ts,
                    "is_instr": True,
                    "chunk": [],
                    "bmp": FONT_5X7,
                    "label": f"[{format_mmss(ts)}] ♪ INSTRUMENTAL ♪",
                })
                continue

            pages, bmp = split_lyric_into_pages(text, w, h, font_mode)
            page_dur = dur / max(1, len(pages))
            for p_idx, chunk in enumerate(pages):
                p_start = ts + p_idx * page_dur
                p_end = p_start + page_dur
                joined = " / ".join(chunk)
                self.slide_items.append({
                    "start": p_start,
                    "end": p_end,
                    "is_instr": False,
                    "chunk": chunk,
                    "bmp": bmp,
                    "label": f"[{format_mmss(p_start)}] {joined}",
                })

        def _fill():
            self.slides_listbox.delete(0, "end")
            for item in self.slide_items:
                self.slides_listbox.insert("end", item["label"])
        self.root.after(0, _fill)

    def _highlight_slide(self, idx: int):
        def _sel():
            if 0 <= idx < self.slides_listbox.size():
                self.slides_listbox.selection_clear(0, "end")
                self.slides_listbox.selection_set(idx)
                self.slides_listbox.activate(idx)
                self.slides_listbox.see(idx)
        self.root.after(0, _sel)

    def _show_slide(self, idx: int, send_to_ble: bool = True):
        if not (0 <= idx < len(self.slide_items)):
            return
        self.active_slide_idx = idx
        item = self.slide_items[idx]
        w = self.width_var.get()
        h = self.height_var.get()

        if item["is_instr"]:
            img = render_instrumental_frame(w, h, 0, 0.5, self.text_color, self.bg_color, self.bar_color)
        else:
            img = render_page_image(item["chunk"], item["bmp"], w, h, self.text_color, self.bg_color, spacing=1)

        self._stop_preview_anim()
        self._update_preview_image(img)
        self._highlight_slide(idx)

        if send_to_ble and self.client and not self.is_sending:
            temp_path = "_ipixel_manual.png"
            img.save(temp_path, format="PNG")
            self._schedule(self._async_send_single_png(temp_path))

    async def _async_send_single_png(self, path: str):
        try:
            await asyncio.to_thread(self._safe_send_image, path)
        except Exception as e:
            self.log(f"Błąd wysyłania obrazu: {e}")

    def on_toggle_manual(self):
        self.manual_mode = self.manual_var.get()
        if self.manual_mode:
            self.log("Włączono tryb ręcznego sterowania tekstem.")
        else:
            self.last_page_key = None
            self.log("Przywrócono automatyczną synchronizację ze Spotify.")

    def on_prev_slide(self):
        if not self.slide_items:
            return
        self.manual_var.set(True)
        self.manual_mode = True
        new_idx = max(0, (self.active_slide_idx - 1) if self.active_slide_idx >= 0 else 0)
        self._show_slide(new_idx)

    def on_next_slide(self):
        if not self.slide_items:
            return
        self.manual_var.set(True)
        self.manual_mode = True
        new_idx = min(len(self.slide_items) - 1, (self.active_slide_idx + 1) if self.active_slide_idx >= 0 else 0)
        self._show_slide(new_idx)

    def on_slide_listbox_select(self, _event):
        sel = self.slides_listbox.curselection()
        if not sel:
            return
        idx = sel[0]
        if idx == self.active_slide_idx and not self.manual_mode:
            return
        self.manual_var.set(True)
        self.manual_mode = True
        self._show_slide(idx)

    # --- Wizualizacja matrycy LED ---
    def _stop_preview_anim(self):
        if self.preview_anim_id is not None:
            self.root.after_cancel(self.preview_anim_id)
            self.preview_anim_id = None

    def _draw_empty_preview(self):
        w = max(8, self.width_var.get())
        h = max(8, self.height_var.get())
        img = Image.new("RGB", (w, h), "#000000")
        self._update_preview_image(img)

    def _update_preview_image(self, img: Image.Image):
        def _render():
            cw = int(self.preview_canvas["width"])
            ch = int(self.preview_canvas["height"])
            w, h = img.size
            cell = min(cw / w, ch / h)
            offset_x = (cw - w * cell) / 2
            offset_y = (ch - h * cell) / 2
            pad = max(0.5, cell * 0.14)

            self.preview_canvas.delete("all")
            rgb_img = img.convert("RGB")
            pixels = rgb_img.load()

            for y in range(h):
                y0 = offset_y + y * cell + pad
                y1 = offset_y + (y + 1) * cell - pad
                for x in range(w):
                    r, g, b = pixels[x, y]
                    color = "#222222" if (r < 10 and g < 10 and b < 10) else f"#{r:02x}{g:02x}{b:02x}"
                    x0 = offset_x + x * cell + pad
                    x1 = offset_x + (x + 1) * cell - pad
                    self.preview_canvas.create_oval(x0, y0, x1, y1, fill=color, outline="")

        self.root.after(0, _render)

    def _play_preview_frames(self, frames: list[Image.Image], duration_ms: int, idx: int = 0):
        self._stop_preview_anim()
        if not frames:
            return
        self._update_preview_image(frames[idx])
        next_idx = (idx + 1) % len(frames)
        self.preview_anim_id = self.root.after(
            max(40, duration_ms),
            lambda: self._play_preview_frames(frames, duration_ms, next_idx),
        )

    def log(self, msg: str):
        def _append():
            self.log_text.config(state="normal")
            self.log_text.insert("end", f"[{time.strftime('%H:%M:%S')}] {msg}\n")
            self.log_text.see("end")
            self.log_text.config(state="disabled")
        self.root.after(0, _append)

    def _toggle_line2(self):
        if self.lines_var.get() == 2:
            self.line2_entry.config(state="normal")
            if self.font_var.get() in BITMAP_FONTS:
                self.font_var.set("Bitmap 4x6 (Kompakt)")
                self.font_size_var.set(1)
            else:
                self.font_size_var.set(7)
        else:
            self.line2_entry.config(state="disabled")
            if self.font_var.get() in BITMAP_FONTS:
                self.font_var.set("Bitmap 5x7 (LED Classic)")
                self.font_size_var.set(1)
            else:
                self.font_size_var.set(12)

    def pick_color(self):
        chosen = colorchooser.askcolor(color=self.text_color, title="Wybierz kolor tekstu")[1]
        if chosen:
            self.text_color = chosen
            self.color_btn.config(bg=chosen)

    def _load_ttf_font(self, font_name: str, size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
        filename = WINDOWS_FONTS.get(font_name, "arial.ttf")
        path = os.path.join("C:\\Windows\\Fonts", filename)
        try:
            return ImageFont.truetype(path, max(6, size))
        except OSError:
            return ImageFont.load_default()

    # --- Konfiguracja Spotify ---
    def _load_spotify_config(self):
        client_id = DEFAULT_SPOTIFY_CLIENT_ID
        client_secret = DEFAULT_SPOTIFY_CLIENT_SECRET
        if os.path.exists(CONFIG_FILE):
            try:
                with open(CONFIG_FILE, "r", encoding="utf-8") as f:
                    data = json.load(f)
                client_id = data.get("client_id") or client_id
                client_secret = data.get("client_secret") or client_secret
            except Exception:
                pass
        self.sp_id_entry.delete(0, "end")
        self.sp_id_entry.insert(0, client_id)
        self.sp_secret_entry.delete(0, "end")
        self.sp_secret_entry.insert(0, client_secret)

    def _save_spotify_config(self, client_id: str, client_secret: str):
        try:
            with open(CONFIG_FILE, "w", encoding="utf-8") as f:
                json.dump({"client_id": client_id, "client_secret": client_secret}, f)
        except Exception:
            pass

    # --- Obsługa Bluetooth ---
    def on_auto_connect(self):
        if self.client is not None:
            return
        self.conn_btn.config(state="disabled")
        self.log(f"Automatyczne łączenie z {DEFAULT_DEVICE_NAME} ({DEFAULT_DEVICE_ADDRESS})...")
        self._schedule(self._async_connect(DEFAULT_DEVICE_ADDRESS))

    def on_scan(self):
        self.scan_btn.config(state="disabled")
        self.log("Skanowanie urządzeń Bluetooth LE (4 sekundy)...")
        self._schedule(self._async_scan())

    async def _async_scan(self):
        try:
            devices = await BleakScanner.discover(timeout=4.0)
            sorted_devs = sorted(
                devices,
                key=lambda d: (0 if (d.name and "LED" in d.name.upper()) else 1, d.name or "zzz"),
            )
            self.devices_map.clear()
            labels = []
            for d in sorted_devs:
                name = d.name or "Nieznane urządzenie"
                label = f"{name} ({d.address})"
                self.devices_map[label] = d.address
                labels.append(label)

            def _update_ui():
                self.device_combo["values"] = labels
                if labels:
                    self.device_combo.current(0)
                self.scan_btn.config(state="normal")
                self.log(f"Znaleziono {len(labels)} urządzeń.")

            self.root.after(0, _update_ui)
        except Exception as e:
            self.log(f"Błąd skanowania: {e}")
            self.root.after(0, lambda: self.scan_btn.config(state="normal"))

    def on_toggle_connect(self):
        if self.client is None:
            selected = self.device_combo.get()
            if not selected or selected not in self.devices_map:
                messagebox.showwarning("Uwaga", "Najpierw wyszukaj i wybierz urządzenie z listy.")
                return
            address = self.devices_map[selected]
            self.conn_btn.config(state="disabled")
            self.log(f"Łączenie z {address}...")
            self._schedule(self._async_connect(address))
        else:
            self.on_stop_clock()
            self.on_stop_karaoke()
            self.on_stop_mpk()
            self.conn_btn.config(state="disabled")
            self._schedule(self._async_disconnect())

    async def _async_connect(self, address: str):
        try:
            client = Client(address)
            await asyncio.to_thread(client.connect)
            self.client = client
            self.connected_address = address

            def _ui_connected():
                self.status_var.set(f"Status: Połączono ({address})")
                self.conn_btn.config(text="Rozłącz", state="normal")
                self.send_text_btn.config(state="normal")
                self.start_clock_btn.config(state="normal")
                self.log("Połączono pomyślnie!")

            self.root.after(0, _ui_connected)
        except Exception as e:
            self.log(f"Błąd połączenia: {e}")
            self.root.after(0, lambda: self.conn_btn.config(state="normal"))

    async def _async_disconnect(self):
        try:
            if self.client:
                await asyncio.to_thread(self.client.disconnect)
        except Exception as e:
            self.log(f"Błąd podczas rozłączania: {e}")
        finally:
            self.client = None
            self.connected_address = None

            def _ui_disconnected():
                self.status_var.set("Status: Rozłączono")
                self.conn_btn.config(text="Połącz", state="normal")
                self.send_text_btn.config(state="disabled")
                self.start_clock_btn.config(state="disabled")
                self.stop_clock_btn.config(state="disabled")
                self.log("Rozłączono.")

            self.root.after(0, _ui_disconnected)

    # --- Renderowanie obrazu / GIF-a z tekstem ---
    def _render_text_media(self) -> tuple[bytes, str, list[Image.Image]]:
        w = self.width_var.get()
        h = self.height_var.get()
        lines_mode = self.lines_var.get()
        t1 = self.line1_entry.get()
        t2 = self.line2_entry.get() if lines_mode == 2 else ""
        font_name = self.font_var.get()
        scroll = self.scroll_var.get()
        duration = self.speed_var.get()
        spacing = self.spacing_var.get()

        is_bitmap = font_name in BITMAP_FONTS

        if is_bitmap:
            bmp = BITMAP_FONTS[font_name]
            scale = max(1, min(3, self.font_size_var.get()))
            w1, h1 = measure_bitmap_text(t1, bmp, spacing=spacing, scale=scale)
            w2, h2 = measure_bitmap_text(t2, bmp, spacing=spacing, scale=scale) if lines_mode == 2 else (0, 0)
            text_w = max(w1, w2)

            if not scroll:
                img = Image.new("RGB", (w, h), self.bg_color)
                if lines_mode == 1:
                    draw_bitmap_text(img, (w - w1) // 2, (h - h1) // 2, t1, bmp, self.text_color, spacing=spacing, scale=scale)
                else:
                    y1 = max(0, (h // 2 - h1) // 2)
                    y2 = min(h - h2, h // 2 + (h // 2 - h2) // 2)
                    draw_bitmap_text(img, (w - w1) // 2, y1, t1, bmp, self.text_color, spacing=spacing, scale=scale)
                    draw_bitmap_text(img, (w - w2) // 2, y2, t2, bmp, self.text_color, spacing=spacing, scale=scale)
                buf = io.BytesIO()
                img.save(buf, format="PNG")
                return buf.getvalue(), "png", [img]

            canvas_w = text_w + w + 8
            strip = Image.new("RGB", (canvas_w, h), self.bg_color)
            if lines_mode == 1:
                draw_bitmap_text(strip, w, (h - h1) // 2, t1, bmp, self.text_color, spacing=spacing, scale=scale)
            else:
                y1 = max(0, (h // 2 - h1) // 2)
                y2 = min(h - h2, h // 2 + (h // 2 - h2) // 2)
                draw_bitmap_text(strip, w, y1, t1, bmp, self.text_color, spacing=spacing, scale=scale)
                draw_bitmap_text(strip, w, y2, t2, bmp, self.text_color, spacing=spacing, scale=scale)
        else:
            font = self._load_ttf_font(font_name, self.font_size_var.get())
            dummy = Image.new("RGB", (1, 1))
            draw_d = ImageDraw.Draw(dummy)
            draw_d.fontmode = "1"

            b1 = draw_d.textbbox((0, 0), t1, font=font)
            w1, h1 = b1[2] - b1[0], b1[3] - b1[1]
            if lines_mode == 2:
                b2 = draw_d.textbbox((0, 0), t2, font=font)
                w2, h2 = b2[2] - b2[0], b2[3] - b2[1]
                text_w = max(w1, w2)
            else:
                w2, h2 = 0, 0
                text_w = w1

            if not scroll:
                img = Image.new("RGB", (w, h), self.bg_color)
                draw = ImageDraw.Draw(img)
                draw.fontmode = "1"
                if lines_mode == 1:
                    draw.text(((w - w1) // 2, (h - h1) // 2 - b1[1]), t1, font=font, fill=self.text_color)
                else:
                    draw.text(((w - w1) // 2, 0 - b1[1]), t1, font=font, fill=self.text_color)
                    draw.text(((w - w2) // 2, h // 2 - b2[1]), t2, font=font, fill=self.text_color)
                buf = io.BytesIO()
                img.save(buf, format="PNG")
                return buf.getvalue(), "png", [img]

            canvas_w = text_w + w + 8
            strip = Image.new("RGB", (canvas_w, h), self.bg_color)
            draw = ImageDraw.Draw(strip)
            draw.fontmode = "1"
            if lines_mode == 1:
                draw.text((w, (h - h1) // 2 - b1[1]), t1, font=font, fill=self.text_color)
            else:
                draw.text((w, 0 - b1[1]), t1, font=font, fill=self.text_color)
                draw.text((w, h // 2 - b2[1]), t2, font=font, fill=self.text_color)

        step = 3
        frames = [strip.crop((x, 0, x + w, h)) for x in range(0, text_w + w, step)]
        buf = io.BytesIO()
        frames[0].save(
            buf,
            format="GIF",
            save_all=True,
            append_images=frames[1:],
            duration=duration,
            loop=0,
            optimize=True,
        )
        return buf.getvalue(), "gif", frames

    def on_preview_text(self):
        self.on_stop_clock()
        self.on_stop_karaoke()
        self.on_stop_mpk()
        try:
            _, ext, frames = self._render_text_media()
            if ext == "gif":
                self._play_preview_frames(frames, self.speed_var.get())
            else:
                self._stop_preview_anim()
                self._update_preview_image(frames[0])
        except Exception as e:
            self.log(f"Błąd podglądu: {e}")

    def _safe_send_image(self, path: str):
        with self.ble_lock:
            if not self.client:
                raise RuntimeError("Brak aktywnego połączenia.")
            self.client.send_image(path)

    def on_send_text(self):
        if not self.client or self.is_sending:
            return
        self.on_stop_clock()
        self.on_stop_karaoke()
        self.on_stop_mpk()
        self.is_sending = True
        self.send_text_btn.config(state="disabled")
        self.start_clock_btn.config(state="disabled")
        self.log("Generowanie i wysyłanie tekstu...")
        try:
            data, ext, frames = self._render_text_media()
            if ext == "gif":
                self._play_preview_frames(frames, self.speed_var.get())
            else:
                self._stop_preview_anim()
                self._update_preview_image(frames[0])
        except Exception as e:
            self.log(f"Błąd renderowania obrazu: {e}")
            self.is_sending = False
            self._restore_buttons()
            return
        self._schedule(self._async_send_media(data, ext))

    async def _async_send_media(self, data: bytes, ext: str):
        temp_path = f"_ipixel_temp.{ext}"
        try:
            with open(temp_path, "wb") as f:
                f.write(data)
            await asyncio.to_thread(self._safe_send_image, temp_path)
            self.log(f"Wysłano ({ext.upper()}, {len(data)} bajtów).")
        except Exception as e:
            self.log(f"Błąd wysyłania na ekran: {e}")
        finally:
            if os.path.exists(temp_path):
                try:
                    os.remove(temp_path)
                except OSError:
                    pass
            self.is_sending = False
            self.root.after(0, self._restore_buttons)

    def _restore_buttons(self):
        if self.client:
            self.send_text_btn.config(state="normal")
            if not self.clock_running and not self.karaoke_running and not self.transit_running:
                self.start_clock_btn.config(state="normal")

    # --- Zegar czasu rzeczywistego HH:MM:SS ---
    def on_start_clock(self):
        if not self.client or self.clock_running or self.is_sending:
            return
        self.on_stop_karaoke()
        self.on_stop_mpk()
        self._stop_preview_anim()
        self.clock_running = True
        self.start_clock_btn.config(state="disabled")
        self.stop_clock_btn.config(state="normal")
        self.log("Uruchomiono zegar czasu rzeczywistego (HH:MM:SS).")
        self._schedule(self._async_clock_loop())

    def on_stop_clock(self):
        if self.clock_running:
            self.clock_running = False
            self.start_clock_btn.config(state="normal" if (self.client and not self.is_sending) else "disabled")
            self.stop_clock_btn.config(state="disabled")
            self.log("Zatrzymano zegar.")

    async def _async_clock_loop(self):
        temp_path = "_ipixel_clock.png"
        while self.clock_running and self.client:
            start_t = time.time()
            try:
                w = self.width_var.get()
                h = self.height_var.get()
                now_str = time.strftime("%H:%M:%S")
                spacing = self.spacing_var.get()

                bmp = FONT_5X7
                tw, th = measure_bitmap_text(now_str, bmp, spacing=spacing, scale=1)
                if tw > w:
                    bmp = FONT_4X6
                    tw, th = measure_bitmap_text(now_str, bmp, spacing=spacing, scale=1)

                img = Image.new("RGB", (w, h), self.bg_color)
                draw_bitmap_text(img, (w - tw) // 2, (h - th) // 2, now_str, bmp, self.text_color, spacing=spacing, scale=1)
                self._update_preview_image(img)

                img.save(temp_path, format="PNG")
                await asyncio.to_thread(self._safe_send_image, temp_path)
            except Exception as e:
                self.log(f"Błąd aktualizacji zegara: {e}")
                self.root.after(0, self.on_stop_clock)
                break

            elapsed = time.time() - start_t
            await asyncio.sleep(max(0.3, 1.0 - elapsed))

        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass

    # --- Spotify Karaoke ---
    def _fetch_lyrics_candidates(self, artist: str, title: str, album: str, duration_sec: float) -> list[dict]:
        clean_title = clean_track_title(title)
        artist_l = artist.strip().lower()
        title_l = clean_title.lower()
        album_l = (album or "").strip().lower()

        candidates = []
        try:
            resp = requests.get(
                "https://lrclib.net/api/search",
                params={"artist_name": artist, "track_name": clean_title},
                timeout=7,
            )
            if resp.status_code == 200:
                results = resp.json()
                for item in results:
                    synced = item.get("syncedLyrics")
                    if not synced:
                        continue
                    r_artist = (item.get("artistName") or "").strip().lower()
                    r_title = clean_track_title(item.get("trackName") or "").lower()
                    r_album = (item.get("albumName") or "").strip().lower()
                    r_dur = float(item.get("duration") or 0.0)
                    dur_diff = abs(r_dur - duration_sec)

                    artist_ok = (artist_l in r_artist) or (r_artist in artist_l)
                    title_ok = (title_l == r_title) or (title_l in r_title) or (r_title in title_l)
                    if not (artist_ok and title_ok):
                        continue

                    score = dur_diff
                    if title_l != r_title:
                        score += 5.0
                    if album_l and r_album and (album_l in r_album or r_album in album_l):
                        score -= 3.0

                    candidates.append({
                        "score": score,
                        "dur_diff": dur_diff,
                        "artist": item.get("artistName", ""),
                        "track": item.get("trackName", ""),
                        "album": item.get("albumName", ""),
                        "parsed": parse_lrc(synced),
                    })
        except Exception as e:
            self.log(f"Błąd pobierania tekstu z LRCLIB: {e}")

        candidates.sort(key=lambda x: x["score"])
        return candidates

    def on_next_lyric_candidate(self):
        if not self.lyric_candidates:
            return
        self.lyric_candidate_idx = (self.lyric_candidate_idx + 1) % len(self.lyric_candidates)
        cand = self.lyric_candidates[self.lyric_candidate_idx]
        self.current_lyrics = cand["parsed"]
        self.last_page_key = None
        self._rebuild_slides_ui()
        self.log(
            f"Przełączono na wersję {self.lyric_candidate_idx + 1}/{len(self.lyric_candidates)}: "
            f"{cand['artist']} - {cand['track']} (album: {cand['album']}, różnica czasu: {cand['dur_diff']:.1f} s)"
        )

    def on_start_karaoke(self):
        if not HAS_SPOTIPY:
            messagebox.showerror("Brak biblioteki", "Zainstaluj bibliotekę spotipy:\npip install spotipy requests")
            return
        client_id = self.sp_id_entry.get().strip()
        client_secret = self.sp_secret_entry.get().strip()
        if not client_id or not client_secret:
            messagebox.showwarning("Brak danych", "Wpisz Client ID i Client Secret z panelu Spotify Developer.")
            return

        self._save_spotify_config(client_id, client_secret)
        self.on_stop_clock()
        self.on_stop_mpk()
        self._stop_preview_anim()

        try:
            self.sp_client = spotipy.Spotify(
                auth_manager=SpotifyOAuth(
                    client_id=client_id,
                    client_secret=client_secret,
                    redirect_uri="http://127.0.0.1:8888/callback",
                    scope="user-read-currently-playing user-read-playback-state",
                    cache_path=".spotify_cache",
                )
            )
        except Exception as e:
            self.log(f"Błąd autoryzacji Spotify: {e}")
            return

        self.karaoke_running = True
        self.manual_mode = False
        self.manual_var.set(False)
        self.current_track_id = None
        self.last_page_key = None
        self.start_karaoke_btn.config(state="disabled")
        self.stop_karaoke_btn.config(state="normal")
        self.log("Uruchomiono Spotify Karaoke.")
        self._schedule(self._async_karaoke_loop())

    def on_stop_karaoke(self):
        if self.karaoke_running:
            self.karaoke_running = False
            self.start_karaoke_btn.config(state="normal")
            self.next_lyric_btn.config(state="disabled")
            self.stop_karaoke_btn.config(state="disabled")
            self.now_playing_var.set("Aktualnie: —")
            self.log("Zatrzymano Spotify Karaoke.")

    async def _async_karaoke_loop(self):
        temp_path_png = "_ipixel_karaoke.png"
        temp_path_gif = "_ipixel_karaoke.gif"

        while self.karaoke_running:
            try:
                if self.manual_mode:
                    await asyncio.sleep(0.35)
                    continue

                playback = await asyncio.to_thread(self.sp_client.current_playback)
                if not playback or not playback.get("item"):
                    self.root.after(0, lambda: self.now_playing_var.set("Aktualnie: nic nie gra w Spotify"))
                    await asyncio.sleep(1.5)
                    continue

                item = playback["item"]
                track_id = item["id"]
                artist = item["artists"][0]["name"]
                title = item["name"]
                album = item.get("album", {}).get("name", "")
                duration_sec = item["duration_ms"] / 1000.0
                progress_sec = (playback.get("progress_ms") or 0) / 1000.0

                effective_progress = max(0.0, progress_sec + self.lyric_offset_var.get())

                if track_id != self.current_track_id:
                    self.current_track_id = track_id
                    self.last_page_key = None
                    self.lyric_candidates = []
                    self.lyric_candidate_idx = 0
                    self.root.after(0, lambda a=artist, t=title: self.now_playing_var.set(f"Aktualnie: {a} - {t}"))
                    self.log(f"Nowy utwór: {artist} - {title} ({duration_sec:.0f} s). Szukam dokładnego LRC...")
                    self.lyric_candidates = await asyncio.to_thread(
                        self._fetch_lyrics_candidates, artist, title, album, duration_sec
                    )
                    if self.lyric_candidates:
                        best = self.lyric_candidates[0]
                        self.current_lyrics = best["parsed"]
                        self.log(
                            f"Wybrano tekst ({len(self.lyric_candidates)} dostępnych): "
                            f"{best['artist']} - {best['track']} (album: {best['album']}, różnica: {best['dur_diff']:.1f} s)"
                        )
                        self.root.after(
                            0,
                            lambda: self.next_lyric_btn.config(state="normal" if len(self.lyric_candidates) > 1 else "disabled"),
                        )
                    else:
                        self.log("Brak dopasowanego tekstu (LRC) dla tego utworu.")
                        self.current_lyrics = [(0.0, f"{artist} - {title}")]
                        self.root.after(0, lambda: self.next_lyric_btn.config(state="disabled"))
                    self._rebuild_slides_ui()

                w = self.width_var.get()
                h = self.height_var.get()

                first_ts = self.current_lyrics[0][0] if self.current_lyrics else 0.0
                if effective_progress < first_ts:
                    gap_end = max(0.5, first_ts)
                    bar_progress = min(1.0, max(0.0, effective_progress / gap_end))
                    self.instr_phase = (self.instr_phase + 1) % 3
                    img = render_instrumental_frame(w, h, self.instr_phase, bar_progress, self.text_color, self.bg_color, self.bar_color)
                    self._stop_preview_anim()
                    self._update_preview_image(img)
                    if self.client and not self.is_sending:
                        img.save(temp_path_png, format="PNG")
                        await asyncio.to_thread(self._safe_send_image, temp_path_png)
                    await asyncio.sleep(0.45)
                    continue

                if self.karaoke_scroll_var.get():
                    active_idx = 0
                    for idx, (ts, _) in enumerate(self.current_lyrics):
                        if ts <= effective_progress:
                            active_idx = idx
                        else:
                            break
                    line_start, active_line = self.current_lyrics[active_idx]
                    line_end = self.current_lyrics[active_idx + 1][0] if active_idx + 1 < len(self.current_lyrics) else duration_sec
                    line_dur = max(0.8, line_end - line_start)

                    if not active_line.strip():
                        bar_progress = min(1.0, max(0.0, (effective_progress - line_start) / line_dur))
                        self.instr_phase = (self.instr_phase + 1) % 3
                        img = render_instrumental_frame(w, h, self.instr_phase, bar_progress, self.text_color, self.bg_color, self.bar_color)
                        self._stop_preview_anim()
                        self._update_preview_image(img)
                        if self.client and not self.is_sending:
                            img.save(temp_path_png, format="PNG")
                            await asyncio.to_thread(self._safe_send_image, temp_path_png)
                        await asyncio.sleep(0.45)
                        continue

                    page_key = (active_idx, "scroll", active_line)
                    if page_key != self.last_page_key:
                        self.last_page_key = page_key
                        bmp = FONT_5X7
                        tw, th = measure_bitmap_text(active_line, bmp, spacing=1, scale=1)
                        if tw <= w:
                            img = Image.new("RGB", (w, h), self.bg_color)
                            draw_bitmap_text(img, (w - tw) // 2, (h - th) // 2, active_line, bmp, self.text_color, spacing=1, scale=1)
                            self._stop_preview_anim()
                            self._update_preview_image(img)
                            if self.client and not self.is_sending:
                                img.save(temp_path_png, format="PNG")
                                await asyncio.to_thread(self._safe_send_image, temp_path_png)
                        else:
                            canvas_w = tw + w + 8
                            strip = Image.new("RGB", (canvas_w, h), self.bg_color)
                            draw_bitmap_text(strip, w, (h - th) // 2, active_line, bmp, self.text_color, spacing=1, scale=1)
                            frames = [strip.crop((x, 0, x + w, h)) for x in range(0, tw + w, 3)]
                            dur_ms = max(40, min(140, int((line_dur * 1000) / max(1, len(frames)))))
                            self._play_preview_frames(frames, dur_ms)
                            if self.client and not self.is_sending:
                                frames[0].save(
                                    temp_path_gif,
                                    format="GIF",
                                    save_all=True,
                                    append_images=frames[1:],
                                    duration=dur_ms,
                                    loop=0,
                                    optimize=True,
                                )
                                await asyncio.to_thread(self._safe_send_image, temp_path_gif)
                else:
                    if not self.slide_items:
                        await asyncio.sleep(0.35)
                        continue
                    s_idx = 0
                    for idx, s in enumerate(self.slide_items):
                        if s["start"] <= effective_progress:
                            s_idx = idx
                        else:
                            break
                    s = self.slide_items[s_idx]
                    if s["is_instr"]:
                        dur = max(0.8, s["end"] - s["start"])
                        bar_progress = min(1.0, max(0.0, (effective_progress - s["start"]) / dur))
                        self.instr_phase = (self.instr_phase + 1) % 3
                        img = render_instrumental_frame(w, h, self.instr_phase, bar_progress, self.text_color, self.bg_color, self.bar_color)
                        self._stop_preview_anim()
                        self._update_preview_image(img)
                        if self.active_slide_idx != s_idx:
                            self.active_slide_idx = s_idx
                            self._highlight_slide(s_idx)
                        if self.client and not self.is_sending:
                            img.save(temp_path_png, format="PNG")
                            await asyncio.to_thread(self._safe_send_image, temp_path_png)
                        await asyncio.sleep(0.45)
                        continue

                    page_key = ("slide", s_idx, s["label"])
                    if page_key != self.last_page_key:
                        self.last_page_key = page_key
                        self.active_slide_idx = s_idx
                        img = render_page_image(s["chunk"], s["bmp"], w, h, self.text_color, self.bg_color, spacing=1)
                        self._stop_preview_anim()
                        self._update_preview_image(img)
                        self._highlight_slide(s_idx)
                        if self.client and not self.is_sending:
                            img.save(temp_path_png, format="PNG")
                            await asyncio.to_thread(self._safe_send_image, temp_path_png)

            except Exception as e:
                self.log(f"Błąd Spotify Karaoke: {e}")
                await asyncio.sleep(2.0)

            await asyncio.sleep(0.35)

        for p in (temp_path_png, temp_path_gif):
            if os.path.exists(p):
                try:
                    os.remove(p)
                except OSError:
                    pass


if __name__ == "__main__":
    root = tk.Tk()
    app = IPixelApp(root)
    root.mainloop()