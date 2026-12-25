#!/usr/bin/env python3
"""
ipixel-depratures — lekki mostek BLE dla Windows.

Zadanie tego programu jest tylko jedno:
  1. Skanować dostępne w zasięgu Bluetooth tablice LED (iPixel Color / LED_BLE_*).
  2. Automatycznie rejestrować każdą wykrytą tablicę w aplikacji webowej (API).
  3. Pobierać z aplikacji webowej gotowe klatki PNG/GIF dla każdej tablicy z osobna
     (z kolorami, prędkością przewijania, przystankami / PKP i czasem stron ustawionymi w WWW)
     i wysyłać je po BLE na właściwe urządzenie.

Wymagania na Windows:
    pip install bleak

Uruchomienie:
    python ipixel-depratures-bridge.py
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import queue
import re
import threading
import time
import tkinter as tk
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from dataclasses import dataclass, field
from tkinter import messagebox, simpledialog, ttk
from typing import Any

try:
    from bleak import BleakClient, BleakScanner
    HAS_BLEAK = True
except ImportError:
    HAS_BLEAK = False

DEFAULT_API_URL = "https://ais-pre-bgebtdjrrkj5txlxrlh6ys-928766349086.europe-west2.run.app"
BLE_SERVICE_UUID = "0000fa00-0000-1000-8000-00805f9b34fb"
BLE_WRITE_UUID = "0000fa02-0000-1000-8000-00805f9b34fb"
BLE_CHUNK_BYTES = 180
SCAN_INTERVAL_S = 20

NAME_HINTS = ("led_ble", "led_", "ipixel", "pixel", "led")


def make_client_id(mac: str) -> str:
    clean = re.sub(r"[^0-9a-fA-F]", "", mac).lower()
    return f"ble-{clean}" if clean else "ble-unknown"


def is_candidate_board(name: str | None, service_uuids: list[str] | None) -> bool:
    uuids = [u.lower() for u in (service_uuids or [])]
    if any(BLE_SERVICE_UUID in u or "fa00" in u for u in uuids):
        return True
    low = (name or "").lower()
    return any(h in low for h in NAME_HINTS)


def normalize_token(raw: str) -> str:
    t = (raw or "").strip().strip('"').strip("'").strip()
    if t.lower().startswith("bearer "):
        t = t[7:].strip()
    return "".join(t.split())


def get_config_path() -> str:
    if os.name == "nt":
        base = os.environ.get("APPDATA") or os.path.expanduser("~")
        return os.path.join(base, "ipixel-depratures", "config.json")
    base = os.environ.get("XDG_CONFIG_HOME") or os.path.join(os.path.expanduser("~"), ".config")
    return os.path.join(base, "ipixel-depratures", "config.json")


def load_saved_config() -> dict[str, str]:
    path = get_config_path()
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        if not isinstance(data, dict):
            return {}
        out: dict[str, str] = {}
        api_url = data.get("api_url")
        token = data.get("token")
        if isinstance(api_url, str) and api_url.strip():
            out["api_url"] = api_url.strip()
        if isinstance(token, str):
            out["token"] = normalize_token(token)
        return out
    except (OSError, ValueError, TypeError):
        return {}


def save_config(api_url: str, token: str) -> bool:
    path = get_config_path()
    parent = os.path.dirname(path)
    tmp_path = f"{path}.tmp"
    payload = {
        "api_url": (api_url or "").strip(),
        "token": normalize_token(token),
    }
    try:
        os.makedirs(parent, exist_ok=True)
        with open(tmp_path, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, indent=2)
        try:
            os.chmod(tmp_path, 0o600)
        except OSError:
            pass
        os.replace(tmp_path, path)
        return True
    except OSError:
        try:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
        except OSError:
            pass
        return False


def api_call(
    base_url: str,
    method: str,
    path: str,
    payload: dict[str, Any] | None = None,
    timeout: float = 12.0,
    token: str = "",
) -> tuple[int, dict[str, str], bytes]:
    url = base_url.rstrip("/") + path
    clean_tok = normalize_token(token)
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"User-Agent": "ipixel-depratures-BLEBridge/2.3", "Accept": "application/json,*/*"}
    if clean_tok:
        headers["Authorization"] = f"Bearer {clean_tok}"
        headers["X-Bridge-Token"] = clean_tok
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, dict(resp.headers), resp.read()
    except urllib.error.HTTPError as err:
        return err.code, dict(err.headers), err.read()


@dataclass
class DiscoveredBoard:
    mac: str
    name: str
    client_id: str
    rssi: str = "—"
    registered: bool = False
    enabled: bool = True
    status: str = "Wykryto"
    last_frame: str = "—"
    next_send_ts: float = 0.0
    reg_retry_ts: float = 0.0
    last_reg_error: str = ""
    page: int = 0
    page_count: int = 1
    page_sec: int = 6
    last_pkt_hash: str = ""
    extra: dict[str, Any] = field(default_factory=dict)


class BleBridgeEngine:
    def __init__(self, initial_url: str, initial_token: str, log_fn, on_update) -> None:
        self.log = log_fn
        self.on_update = on_update
        self.boards: dict[str, DiscoveredBoard] = {}
        self.ble_clients: dict[str, Any] = {}
        self.lock = threading.Lock()
        self._base_url = initial_url.strip()
        self._token = normalize_token(initial_token)
        self.stop_event = threading.Event()
        self.thread: threading.Thread | None = None
        self.running = False
        self.scan_now_flag = False
        self.last_scan_ts = 0.0
        self.last_base_url = ""
        self.last_token = ""

    def set_credentials(self, base_url: str, token: str) -> None:
        with self.lock:
            self._base_url = base_url.strip()
            self._token = normalize_token(token)

    def get_credentials(self) -> tuple[str, str]:
        with self.lock:
            return self._base_url, self._token

    def start(self) -> None:
        if self.running:
            return
        self.stop_event.clear()
        self.running = True
        self.scan_now_flag = True
        self.thread = threading.Thread(target=self._run_thread, daemon=True)
        self.thread.start()

    def stop(self) -> None:
        self.stop_event.set()
        self.running = False

    def request_scan(self) -> None:
        self.scan_now_flag = True

    def add_manual_mac(self, mac: str, name: str) -> None:
        mac_u = mac.strip().upper()
        if not mac_u:
            return
        with self.lock:
            if mac_u not in self.boards:
                self.boards[mac_u] = DiscoveredBoard(
                    mac=mac_u,
                    name=name.strip() or f"LED_{mac_u.replace(':', '')[-6:]}",
                    client_id=make_client_id(mac_u),
                    rssi="ręcznie",
                    status="Dodano ręcznie",
                )
        self.log(f"Dodano ręcznie: {mac_u}")
        self.on_update()

    def toggle_board(self, mac: str) -> None:
        with self.lock:
            b = self.boards.get(mac)
            if b:
                b.enabled = not b.enabled
                b.status = "Aktywna" if b.enabled else "Wstrzymana"
        self.on_update()

    def _run_thread(self) -> None:
        asyncio.run(self._main_loop())

    async def _scan_ble(self) -> None:
        if not HAS_BLEAK:
            self.log("Brak biblioteki bleak — uruchom: pip install bleak")
            return
        self.log("Skanowanie urządzeń BLE…")
        try:
            devices = await BleakScanner.discover(timeout=5.0, return_adv=True)
        except Exception as exc:
            self.log(f"Błąd skanowania BLE: {exc}")
            return

        found = 0
        for addr, pair in devices.items():
            dev, adv = pair
            name = (dev.name or adv.local_name or "").strip()
            uuids = list(getattr(adv, "service_uuids", []) or [])
            if not is_candidate_board(name, uuids):
                continue
            mac = addr.upper()
            rssi = f"{adv.rssi} dBm" if getattr(adv, "rssi", None) is not None else "—"
            found += 1
            with self.lock:
                existing = self.boards.get(mac)
                if existing:
                    existing.rssi = rssi
                    if name and existing.name.startswith("LED_"):
                        existing.name = name
                else:
                    self.boards[mac] = DiscoveredBoard(
                        mac=mac,
                        name=name or f"LED_{mac.replace(':', '')[-6:]}",
                        client_id=make_client_id(mac),
                        rssi=rssi,
                        status="Oczekuje rejestracji",
                    )
                    self.log(f"Wykryto tablicę BLE: {name or mac} ({mac}, {rssi})")
        self.log(f"Skan zakończony — znaleziono tablic: {found}")
        self.on_update()

    async def _register_board(self, base: str, token: str, b: DiscoveredBoard) -> None:
        now = time.time()
        if now < b.reg_retry_ts:
            return
        payload = {
            "id": b.client_id,
            "name": b.name,
            "kind": "python",
            "bleMac": b.mac,
            "bleName": b.name,
            "appVersion": "bridge-2.1",
            "status": b.status,
        }
        try:
            st, hdr, raw = await asyncio.to_thread(
                api_call, base, "POST", "/api/clients/heartbeat", payload, 10.0, token
            )
            ct = (hdr.get("Content-Type") or hdr.get("content-type") or "").lower()
            if st == 200 and "json" in ct:
                parsed = json.loads(raw.decode("utf-8", "replace"))
                if parsed.get("ok"):
                    if not b.registered:
                        self.log(f"Zarejestrowano w WWW: {b.name} (ID: {b.client_id})")
                    b.registered = True
                    b.last_reg_error = ""
                    b.reg_retry_ts = 0.0
                    if b.status.startswith(("Oczekuje", "Błąd", "Brak", "URL")):
                        b.status = "Zarejestrowano"
                    return
                err_msg = f"Nieprawidłowa odpowiedź API dla {b.name}"
                b.status = "Błąd odpowiedzi API"
            elif st == 401:
                tok_len = len(normalize_token(token))
                if tok_len == 0:
                    err_msg = "HTTP 401 — pole Token mostka jest puste. Wklej token z panelu WWW (zakładka ESP32)."
                else:
                    err_msg = (
                        f"HTTP 401 — serwer odrzucił token (długość {tok_len} znaków). "
                        "Sprawdź, czy nie ma literówki albo czy na serwerze nie został wygenerowany nowy token."
                    )
                b.status = "Błąd tokenu (HTTP 401)"
            elif st == 200 and "html" in ct:
                err_msg = (
                    "Serwer zwrócił stronę HTML zamiast API JSON — ten URL prawdopodobnie wymaga logowania "
                    "(użyj opublikowanego adresu aplikacji albo własnego serwera)."
                )
                b.status = "URL wymaga logowania"
            elif st == 404:
                err_msg = (
                    f"HTTP 404 na {base.rstrip('/')}/api/clients/heartbeat — aplikacja nie jest opublikowana "
                    "pod tym adresem lub URL jest nieprawidłowy."
                )
                b.status = "Błąd rej. HTTP 404"
            else:
                err_msg = f"Błąd rejestracji HTTP {st} ({base.rstrip('/')}/api/clients/heartbeat)"
                b.status = f"Błąd rej. HTTP {st}"
        except Exception as exc:
            err_msg = f"Brak połączenia z {base}: {exc}"
            b.status = f"Brak WWW: {str(exc)[:30]}"

        b.reg_retry_ts = now + 6.0
        if err_msg != b.last_reg_error:
            b.last_reg_error = err_msg
            self.log(err_msg)

    async def _disconnect_board(self, mac: str) -> None:
        client = self.ble_clients.pop(mac, None)
        if client is not None:
            try:
                if getattr(client, "is_connected", False):
                    await client.disconnect()
            except Exception:
                pass

    async def _disconnect_all(self) -> None:
        for mac in list(self.ble_clients.keys()):
            await self._disconnect_board(mac)

    async def _get_or_connect_client(self, b: DiscoveredBoard):
        client = self.ble_clients.get(b.mac)
        if client is not None and getattr(client, "is_connected", False):
            return client
        if client is not None:
            await self._disconnect_board(b.mac)

        def _on_disconnect(_c: Any) -> None:
            self.ble_clients.pop(b.mac, None)
            b.last_pkt_hash = ""

        client = BleakClient(b.mac, timeout=8.0, disconnected_callback=_on_disconnect)
        await client.connect()
        self.ble_clients[b.mac] = client
        b.last_pkt_hash = ""
        self.log(f"Połączono na stałe z tablicą BLE: {b.name} ({b.mac})")
        return client

    async def _sync_one_board(self, base: str, token: str, b: DiscoveredBoard) -> None:
        if not b.registered:
            await self._register_board(base, token, b)
            if not b.registered:
                return

        if not b.enabled:
            if b.mac in self.ble_clients:
                await self._disconnect_board(b.mac)
                b.last_pkt_hash = ""
            return

        now = time.time()
        if now < b.next_send_ts:
            return

        qs = urllib.parse.urlencode({
            "page": str(b.page),
            "kind": "python",
            "mac": b.mac,
            "bleName": b.name,
            "status": b.status,
        })
        try:
            st, hdr, pkt = await asyncio.to_thread(
                api_call,
                base,
                "GET",
                f"/api/clients/{urllib.parse.quote(b.client_id)}/packet?{qs}",
                None,
                12.0,
                token,
            )
        except Exception as exc:
            b.status = f"Błąd API: {str(exc)[:28]}"
            b.next_send_ts = now + 5
            return

        if st == 401:
            b.registered = False
            b.reg_retry_ts = now + 6.0
            b.status = "Błąd tokenu (HTTP 401)"
            self.log("HTTP 401 podczas pobierania klatki — sprawdź Token mostka.")
            return

        if st != 200 or len(pkt) <= 15:
            b.status = f"HTTP {st}"
            b.next_send_ts = now + 5
            return

        b.page_count = max(1, int(hdr.get("X-Page-Count", "1")))
        b.page_sec = max(3, min(60, int(hdr.get("X-Page-Sec", "6"))))
        fmt = hdr.get("X-Format", "bin").upper()
        frames = hdr.get("X-Frame-Count", "1")

        if not HAS_BLEAK:
            b.status = "Brak bleak"
            b.next_send_ts = now + b.page_sec
            return

        pkt_hash = hashlib.sha1(pkt).hexdigest()
        existing_client = self.ble_clients.get(b.mac)
        already_connected = existing_client is not None and getattr(existing_client, "is_connected", False)
        if already_connected and pkt_hash == b.last_pkt_hash:
            b.status = "Online · Połączono"
            b.page = (b.page + 1) % b.page_count
            b.next_send_ts = time.time() + b.page_sec
            return

        try:
            client = await self._get_or_connect_client(b)
            for i in range(0, len(pkt), BLE_CHUNK_BYTES):
                await client.write_gatt_char(BLE_WRITE_UUID, pkt[i : i + BLE_CHUNK_BYTES], response=False)
                await asyncio.sleep(0.015)
            b.last_pkt_hash = pkt_hash
            b.status = "Online · Połączono"
            b.last_frame = f"str. {b.page + 1}/{b.page_count} [{fmt}, {frames} kl., {len(pkt)} B]"
            b.page = (b.page + 1) % b.page_count
        except Exception as exc:
            await self._disconnect_board(b.mac)
            b.last_pkt_hash = ""
            b.status = f"Błąd BLE: {str(exc)[:28]}"
        b.next_send_ts = time.time() + b.page_sec

    async def _main_loop(self) -> None:
        self.log("Mostek BLE uruchomiony.")
        while not self.stop_event.is_set():
            base, token = self.get_credentials()
            if base != self.last_base_url or token != self.last_token:
                if self.last_base_url and base != self.last_base_url:
                    self.log(f"Zmieniono URL aplikacji na: {base}")
                elif self.last_base_url and token != self.last_token:
                    self.log(f"Zaktualizowano token mostka ({len(token)} znaków) — ponawiam rejestrację.")
                self.last_base_url = base
                self.last_token = token
                with self.lock:
                    for brd in self.boards.values():
                        brd.registered = False
                        brd.reg_retry_ts = 0.0
                        brd.next_send_ts = 0.0
                        brd.last_reg_error = ""
            now = time.time()
            has_connected = any(getattr(c, "is_connected", False) for c in self.ble_clients.values())
            if self.scan_now_flag or (not has_connected and now - self.last_scan_ts >= SCAN_INTERVAL_S):
                self.scan_now_flag = False
                self.last_scan_ts = now
                await self._scan_ble()

            with self.lock:
                snapshot = list(self.boards.values())

            if base:
                for board in snapshot:
                    if self.stop_event.is_set():
                        break
                    await self._sync_one_board(base, token, board)
                self.on_update()

            await asyncio.sleep(0.5)

        await self._disconnect_all()
        self.log("Mostek BLE zatrzymany.")
        self.on_update()


class BridgeWindow:
    def __init__(self, root: tk.Tk) -> None:
        self.root = root
        self.root.title("ipixel-depratures — Mostek BLE dla Windows")
        self.root.geometry("860x500")
        self.root.minsize(700, 400)

        self.log_queue: queue.Queue[str] = queue.Queue()
        saved = load_saved_config()
        env_token = (os.environ.get("IPIXEL_DEPRATURES_TOKEN") or os.environ.get("TABLICA_MPK_TOKEN") or "").strip()
        initial_url = saved.get("api_url") or DEFAULT_API_URL
        initial_token = saved["token"] if "token" in saved and saved["token"] else normalize_token(env_token)

        self._save_after_id: str | None = None
        self.api_url_var = tk.StringVar(value=initial_url)
        self.token_var = tk.StringVar(value=initial_token)
        self.show_token_var = tk.BooleanVar(value=False)
        self.state_var = tk.StringVar(
            value="Gotowy" if HAS_BLEAK else "Brak biblioteki bleak (zainstaluj: pip install bleak)"
        )

        self.engine = BleBridgeEngine(
            initial_url=self.api_url_var.get(),
            initial_token=self.token_var.get(),
            log_fn=self._enqueue_log,
            on_update=lambda: self.root.after(0, self._render_table),
        )
        self.api_url_var.trace_add("write", lambda *_: self._sync_credentials())
        self.token_var.trace_add("write", lambda *_: self._sync_credentials())
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)

        self._build_ui()
        if saved.get("api_url") or saved.get("token"):
            loaded_parts = []
            if saved.get("api_url"):
                loaded_parts.append("adres serwera")
            if saved.get("token"):
                loaded_parts.append("token")
            self._enqueue_log(f"Wczytano zapisaną konfigurację ({', '.join(loaded_parts)}).")
        self._drain_logs()

    def _sync_credentials(self) -> None:
        self.engine.set_credentials(self.api_url_var.get(), self.token_var.get())
        self._schedule_save()

    def _schedule_save(self) -> None:
        if self._save_after_id is not None:
            try:
                self.root.after_cancel(self._save_after_id)
            except tk.TclError:
                pass
        self._save_after_id = self.root.after(500, self._save_now)

    def _save_now(self) -> None:
        self._save_after_id = None
        save_config(self.api_url_var.get(), self.token_var.get())

    def _on_close(self) -> None:
        if self._save_after_id is not None:
            try:
                self.root.after_cancel(self._save_after_id)
            except tk.TclError:
                pass
            self._save_after_id = None
        save_config(self.api_url_var.get(), self.token_var.get())
        self.engine.stop()
        self.root.destroy()

    def _toggle_show_token(self) -> None:
        self.token_entry.config(show="" if self.show_token_var.get() else "*")

    def _build_ui(self) -> None:
        top = ttk.Frame(self.root, padding=(12, 10, 12, 4))
        top.pack(fill="x")
        ttk.Label(top, text="URL aplikacji webowej:").pack(side="left")
        ttk.Entry(top, textvariable=self.api_url_var).pack(side="left", fill="x", expand=True, padx=8)
        ttk.Button(top, text="Otwórz panel WWW", command=self._open_web).pack(side="left")

        tok_bar = ttk.Frame(self.root, padding=(12, 0, 12, 8))
        tok_bar.pack(fill="x")
        ttk.Label(tok_bar, text="Token mostka:").pack(side="left")
        self.token_entry = ttk.Entry(tok_bar, textvariable=self.token_var, show="*")
        self.token_entry.pack(side="left", fill="x", expand=True, padx=8)
        ttk.Checkbutton(
            tok_bar,
            text="Pokaż",
            variable=self.show_token_var,
            command=self._toggle_show_token,
        ).pack(side="left", padx=(0, 8))
        ttk.Label(tok_bar, text="(zakładka ESP32)").pack(side="left")

        bar = ttk.Frame(self.root, padding=(12, 0, 12, 8))
        bar.pack(fill="x")
        self.toggle_btn = ttk.Button(bar, text="Uruchom mostek", command=self._toggle_running)
        self.toggle_btn.pack(side="left")
        ttk.Button(bar, text="Skanuj BLE teraz", command=self.engine.request_scan).pack(side="left", padx=6)
        ttk.Button(bar, text="+ Dodaj MAC ręcznie", command=self._add_manual).pack(side="left")
        ttk.Button(bar, text="Wstrzymaj / Wznów tablicę", command=self._toggle_selected).pack(side="left", padx=6)
        ttk.Label(bar, textvariable=self.state_var).pack(side="right")

        cols = ("name", "mac", "rssi", "status", "frame")
        self.tree = ttk.Treeview(self.root, columns=cols, show="headings", selectmode="browse")
        self.tree.heading("name", text="Nazwa tablicy")
        self.tree.heading("mac", text="Adres MAC")
        self.tree.heading("rssi", text="Sygnał")
        self.tree.heading("status", text="Status")
        self.tree.heading("frame", text="Ostatnia wysłana ramka")
        self.tree.column("name", width=140)
        self.tree.column("mac", width=130)
        self.tree.column("rssi", width=75, anchor="center")
        self.tree.column("status", width=145)
        self.tree.column("frame", width=220)
        self.tree.pack(fill="both", expand=True, padx=12)

        log_frame = ttk.LabelFrame(self.root, text="Dziennik zdarzeń", padding=6)
        log_frame.pack(fill="x", padx=12, pady=10)
        self.log_text = tk.Text(log_frame, height=6, state="disabled", font=("Consolas", 9))
        self.log_text.pack(fill="x")

        hint = ttk.Label(
            self.root,
            text=(
                "Konfiguracja każdej tablicy (przystanki, pociągi PKP, linie, prędkość przewijania, czas stron i kolory) "
                "odbywa się w aplikacji webowej → zakładka ESP32. W polu URL podaj adres opublikowanej aplikacji lub własnego serwera."
            ),
            padding=(12, 0, 12, 8),
            wraplength=820,
        )
        hint.pack(fill="x")

    def _enqueue_log(self, msg: str) -> None:
        ts = time.strftime("%H:%M:%S")
        self.log_queue.put(f"[{ts}] {msg}")

    def _drain_logs(self) -> None:
        try:
            while True:
                line = self.log_queue.get_nowait()
                self.log_text.config(state="normal")
                self.log_text.insert("end", line + "\n")
                self.log_text.see("end")
                self.log_text.config(state="disabled")
        except queue.Empty:
            pass
        self.root.after(250, self._drain_logs)

    def _render_table(self) -> None:
        sel = self.tree.selection()
        keep = sel[0] if sel else None
        self.tree.delete(*self.tree.get_children())
        with self.engine.lock:
            items = list(self.engine.boards.values())
        for b in items:
            label = b.name if b.enabled else f"{b.name} (pauza)"
            self.tree.insert("", "end", iid=b.mac, values=(label, b.mac, b.rssi, b.status, b.last_frame))
        if keep and self.tree.exists(keep):
            self.tree.selection_set(keep)
        self.state_var.set(f"Mostek aktywny · tablic: {len(items)}" if self.engine.running else "Zatrzymany")

    def _toggle_running(self) -> None:
        if self.engine.running:
            self.engine.stop()
            self.toggle_btn.config(text="Uruchom mostek")
            self.state_var.set("Zatrzymywanie…")
        else:
            if not HAS_BLEAK:
                messagebox.showwarning(
                    "Brak biblioteki bleak",
                    "Do wykrywania i wysyłania danych po Bluetooth LE zainstaluj:\n\npip install bleak",
                )
            self.engine.start()
            self.toggle_btn.config(text="Zatrzymaj mostek")
            self.state_var.set("Uruchamianie…")

    def _add_manual(self) -> None:
        mac = simpledialog.askstring("Dodaj tablicę BLE", "Podaj adres MAC (np. D4:3E:4B:E8:04:54):", parent=self.root)
        if not mac:
            return
        name = simpledialog.askstring("Nazwa tablicy", "Nazwa (opcjonalnie):", parent=self.root) or ""
        self.engine.add_manual_mac(mac, name)

    def _toggle_selected(self) -> None:
        sel = self.tree.selection()
        if not sel:
            return
        self.engine.toggle_board(sel[0])

    def _open_web(self) -> None:
        url = self.api_url_var.get().strip()
        if url:
            webbrowser.open(url)


def main() -> None:
    root = tk.Tk()
    BridgeWindow(root)
    root.mainloop()


if __name__ == "__main__":
    main()
