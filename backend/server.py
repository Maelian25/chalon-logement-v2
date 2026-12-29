"""Minimal stdlib HTTP server for Chalon Logement v2."""

from __future__ import annotations

import json
import mimetypes
import os
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
import uuid
from copy import deepcopy
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from .config import DEFAULT_HOST, DEFAULT_PORT, PORT_RANGE, WEB_DIR
from .store import (
    add_manual_listing,
    build_export_csv,
    build_export_payload,
    build_follow_ups_ics,
    delete_manual_listing,
    estimate_walk_minutes,
    import_state_payload,
    load_listings_payload,
    load_state,
    update_manual_listing,
    update_state,
)

_REFRESH_LOCK = threading.Lock()
_REFRESH_JOB: dict[str, Any] | None = None


def _refresh_snapshot() -> dict[str, Any] | None:
    with _REFRESH_LOCK:
        return deepcopy(_REFRESH_JOB) if _REFRESH_JOB else None


def _run_refresh(job_id: str) -> None:
    def on_progress(event: dict[str, Any]) -> None:
        with _REFRESH_LOCK:
            if _REFRESH_JOB and _REFRESH_JOB["job_id"] == job_id:
                _REFRESH_JOB["progress"] = dict(event)

    try:
        from . import scraper_core

        summary = scraper_core.refresh(progress_callback=on_progress)
    except Exception as exc:
        with _REFRESH_LOCK:
            if _REFRESH_JOB and _REFRESH_JOB["job_id"] == job_id:
                _REFRESH_JOB["status"] = "error"
                _REFRESH_JOB["error"] = str(exc)
    else:
        with _REFRESH_LOCK:
            if _REFRESH_JOB and _REFRESH_JOB["job_id"] == job_id:
                _REFRESH_JOB["status"] = "completed"
                _REFRESH_JOB["summary"] = summary


def start_refresh_job() -> tuple[dict[str, Any], bool]:
    global _REFRESH_JOB
    with _REFRESH_LOCK:
        if _REFRESH_JOB and _REFRESH_JOB["status"] == "running":
            return deepcopy(_REFRESH_JOB), False
        job_id = str(uuid.uuid4())
        _REFRESH_JOB = {
            "job_id": job_id,
            "status": "running",
            "progress": {
                "phase": "starting",
                "message": "Démarrage de l'actualisation...",
                "percent": 2,
                "completed": 0,
                "total": None,
            },
        }
        worker = threading.Thread(target=_run_refresh, args=(job_id,), daemon=True)
        worker.start()
        return deepcopy(_REFRESH_JOB), True


def geocode_address(query: str) -> dict[str, Any] | None:
    """Resolve a Chalon-sur-Saône street address using Base Adresse Nationale."""
    clean = query.strip()
    if not clean:
        return None
    full_q = clean if "chalon" in clean.lower() or "71100" in clean else f"{clean} 71100 Chalon-sur-Saône"
    params = urllib.parse.urlencode({"q": full_q, "limit": 1, "lat": 46.7748, "lon": 4.8569})
    url = f"https://api-adresse.data.gouv.fr/search/?{params}"
    req = urllib.request.Request(url, headers={"User-Agent": "ChalonLogement/2.0"})
    with urllib.request.urlopen(req, timeout=8) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    features = data.get("features") or []
    if not features:
        return None
    feat = features[0]
    props = feat.get("properties") or {}
    lon, lat = feat["geometry"]["coordinates"][:2]
    exact = props.get("type") == "housenumber" and float(props.get("score") or 0) >= 0.45
    return {
        "label": props.get("label") or full_q,
        "lat": round(float(lat), 6),
        "lon": round(float(lon), 6),
        "score": round(float(props.get("score") or 0), 3),
        "type": props.get("type") or "",
        "exact": exact,
        "walk_min": estimate_walk_minutes(float(lat), float(lon)),
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "ChalonLogement/2.0"

    def log_message(self, fmt: str, *args: Any) -> None:
        sys.stderr.write(f"[chalon-v2] {self.address_string()} {fmt % args}\n")

    def _send_json(self, code: int, payload: Any) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_text(self, code: int, text: str, content_type: str, extra_headers: dict[str, str] | None = None) -> None:
        body = text.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra_headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length") or "0")
        if length <= 0 or length > 2_000_000:
            return {}
        raw = self.rfile.read(length)
        data = json.loads(raw.decode("utf-8"))
        return data if isinstance(data, dict) else {}

    def _serve_static(self, rel_path: str) -> None:
        target = (WEB_DIR / rel_path.lstrip("/")).resolve()
        if not str(target).startswith(str(WEB_DIR.resolve())):
            self._send_json(403, {"error": "Forbidden"})
            return
        if target.is_dir():
            target = target / "index.html"
        if not target.exists():
            # SPA fallback to index.html for clean routes
            if "." not in Path(rel_path).name:
                target = WEB_DIR / "index.html"
            else:
                self._send_json(404, {"error": "Not found"})
                return
        mime, _ = mimetypes.guess_type(str(target))
        if target.suffix == ".js":
            mime = "application/javascript; charset=utf-8"
        elif target.suffix == ".css":
            mime = "text/css; charset=utf-8"
        elif target.suffix == ".html":
            mime = "text/html; charset=utf-8"
        elif not mime:
            mime = "application/octet-stream"
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path == "/api/health":
            self._send_json(200, {"app": "chalon-logement-v2", "ok": True})
            return
        if path == "/api/listings":
            self._send_json(200, {"listings_data": load_listings_payload(), "state": load_state()})
            return
        if path == "/api/state":
            self._send_json(200, load_state())
            return
        if path == "/api/export":
            self._send_json(200, build_export_payload())
            return
        if path == "/api/export.csv":
            csv_text = build_export_csv()
            self._send_text(
                200,
                csv_text,
                "text/csv; charset=utf-8",
                {"Content-Disposition": 'attachment; filename="chalon-logement.csv"'},
            )
            return
        if path == "/api/ics":
            ics = build_follow_ups_ics()
            self._send_text(
                200,
                ics,
                "text/calendar; charset=utf-8",
                {"Content-Disposition": 'attachment; filename="chalon-logement-relances.ics"'},
            )
            return
        if path == "/api/refresh/status":
            job = _refresh_snapshot()
            self._send_json(200, job or {"status": "idle"})
            return
        if path == "/api/geocode":
            q = (query.get("q") or [""])[0]
            try:
                res = geocode_address(q)
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
                self._send_json(502, {"error": f"Géocodage indisponible : {exc}"})
                return
            if not res:
                self._send_json(404, {"error": "Adresse introuvable à Chalon-sur-Saône."})
                return
            self._send_json(200, res)
            return

        self._serve_static("index.html" if path == "/" else path)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        try:
            body = self._read_json()
        except (ValueError, json.JSONDecodeError):
            self._send_json(400, {"error": "JSON invalide"})
            return

        if path == "/api/state":
            self._send_json(200, update_state(body))
            return
        if path == "/api/manual":
            try:
                listing, state = add_manual_listing(body)
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
                return
            self._send_json(201, {"listing": listing, "state": state})
            return
        if path == "/api/refresh":
            job, started = start_refresh_job()
            self._send_json(202 if started else 200, job)
            return
        if path == "/api/import":
            try:
                state = import_state_payload(body)
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
                return
            self._send_json(200, state)
            return

        self._send_json(404, {"error": "Endpoint inconnu"})

    def do_PUT(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/manual/"):
            listing_id = parsed.path[len("/api/manual/") :]
            if not listing_id:
                self._send_json(400, {"error": "Identifiant manquant"})
                return
            try:
                body = self._read_json()
            except (ValueError, json.JSONDecodeError):
                self._send_json(400, {"error": "JSON invalide"})
                return
            try:
                listing, state = update_manual_listing(listing_id, body)
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
                return
            except KeyError as exc:
                self._send_json(404, {"error": str(exc)})
                return
            self._send_json(200, {"listing": listing, "state": state})
            return
        self._send_json(404, {"error": "Endpoint inconnu"})

    def do_DELETE(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/manual/"):
            listing_id = parsed.path[len("/api/manual/") :]
            if not listing_id:
                self._send_json(400, {"error": "Identifiant manquant"})
                return
            self._send_json(200, delete_manual_listing(listing_id))
            return
        self._send_json(404, {"error": "Endpoint inconnu"})


def pick_server(host: str, preferred_port: int | None) -> ThreadingHTTPServer:
    candidates = [preferred_port] if preferred_port else list(PORT_RANGE)
    last_err: OSError | None = None
    for port in candidates:
        try:
            return ThreadingHTTPServer((host, port), Handler)
        except OSError as exc:
            last_err = exc
    raise last_err or OSError("Aucun port libre disponible")


def main() -> None:
    env_port = os.environ.get("PORT")
    preferred = int(env_port) if env_port and env_port.isdigit() else None
    httpd = pick_server(DEFAULT_HOST, preferred)
    port = httpd.server_address[1]
    print(f"Chalon Logement v2 prêt sur http://{DEFAULT_HOST}:{port}/", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nArrêt de Chalon Logement v2.", flush=True)
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
