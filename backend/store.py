"""Atomic JSON persistence, validation, and ICS export for Chalon Logement v2."""

from __future__ import annotations

import csv
import io
import json
import math
import os
import re
import threading
import uuid
from copy import deepcopy
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

from .config import (
    DATA_DIR,
    DEFAULT_STATE,
    LISTINGS_FILE,
    PACKINOX_LAT,
    PACKINOX_LON,
    STATE_FILE,
    VALID_FIBER,
    VALID_FIBER_CHECKS,
    VALID_STATUSES,
)

_STATE_LOCK = threading.Lock()
_VALID_STATUS_SET = set(VALID_STATUSES)
_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def atomic_write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(f".tmp.{os.getpid()}.{uuid.uuid4().hex[:8]}")
    try:
        with tmp_path.open("w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
        os.replace(tmp_path, path)
    finally:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


def load_json(path: Path, fallback: Any) -> Any:
    if not path.exists():
        return deepcopy(fallback)
    try:
        with path.open("r", encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, json.JSONDecodeError):
        return deepcopy(fallback)


def normalize_state(raw: Any) -> dict[str, Any]:
    src = raw if isinstance(raw, dict) else {}
    state = deepcopy(DEFAULT_STATE)

    favorites = src.get("favorites")
    if isinstance(favorites, list):
        seen: set[str] = set()
        clean_favs: list[str] = []
        for item in favorites:
            if isinstance(item, str) and item.strip() and item not in seen:
                seen.add(item)
                clean_favs.append(item)
        state["favorites"] = clean_favs

    statuses = src.get("statuses")
    if isinstance(statuses, dict):
        state["statuses"] = {
            str(k): v
            for k, v in statuses.items()
            if isinstance(k, str) and isinstance(v, str) and v in _VALID_STATUS_SET
        }

    notes = src.get("notes")
    if isinstance(notes, dict):
        state["notes"] = {
            str(k): v[:4000]
            for k, v in notes.items()
            if isinstance(k, str) and isinstance(v, str) and v.strip()
        }

    addresses = src.get("addresses")
    if isinstance(addresses, dict):
        state["addresses"] = {
            str(k): v.strip()[:300]
            for k, v in addresses.items()
            if isinstance(k, str) and isinstance(v, str) and v.strip()
        }

    coords = src.get("coords")
    if isinstance(coords, dict):
        clean_coords: dict[str, dict[str, Any]] = {}
        for k, v in coords.items():
            if not isinstance(k, str) or not isinstance(v, dict):
                continue
            lat, lon = v.get("lat"), v.get("lon")
            if (
                isinstance(lat, (int, float))
                and isinstance(lon, (int, float))
                and -90 <= lat <= 90
                and -180 <= lon <= 180
            ):
                clean_coords[k] = {
                    "lat": round(float(lat), 6),
                    "lon": round(float(lon), 6),
                    "label": str(v.get("label") or "")[:300],
                    "exact": bool(v.get("exact", False)),
                }
        state["coords"] = clean_coords

    fiber_checks = src.get("fiber_checks")
    if isinstance(fiber_checks, dict):
        clean_fc: dict[str, dict[str, str]] = {}
        for k, v in fiber_checks.items():
            if not isinstance(k, str) or not isinstance(v, dict):
                continue
            status = v.get("status")
            checked_at = v.get("checked_at") or ""
            if status in VALID_FIBER_CHECKS:
                clean_fc[k] = {
                    "status": status,
                    "checked_at": str(checked_at)[:32],
                }
        state["fiber_checks"] = clean_fc

    history = src.get("history")
    if isinstance(history, dict):
        clean_hist: dict[str, list[dict[str, str]]] = {}
        for k, events in history.items():
            if not isinstance(k, str) or not isinstance(events, list):
                continue
            clean_events: list[dict[str, str]] = []
            for ev in events[-40:]:
                if isinstance(ev, dict) and isinstance(ev.get("text"), str):
                    clean_events.append(
                        {
                            "at": str(ev.get("at") or utc_now_iso())[:32],
                            "text": ev["text"][:300],
                        }
                    )
            if clean_events:
                clean_hist[k] = clean_events
        state["history"] = clean_hist

    checklists = src.get("checklists")
    if isinstance(checklists, dict):
        clean_cl: dict[str, list[str]] = {}
        for k, items in checklists.items():
            if not isinstance(k, str) or not isinstance(items, list):
                continue
            vals = [str(x)[:64] for x in items if isinstance(x, str) and x.strip()]
            if vals:
                clean_cl[k] = sorted(set(vals))
        state["checklists"] = clean_cl

    follow_ups = src.get("follow_ups")
    if isinstance(follow_ups, dict):
        clean_fu: dict[str, str] = {}
        for k, d in follow_ups.items():
            if isinstance(k, str) and isinstance(d, str) and _ISO_DATE_RE.match(d.strip()):
                clean_fu[k] = d.strip()
        state["follow_ups"] = clean_fu

    ratings = src.get("ratings")
    if isinstance(ratings, dict):
        clean_ratings: dict[str, int] = {}
        for k, val in ratings.items():
            if isinstance(k, str) and isinstance(val, (int, float)) and not isinstance(val, bool):
                iv = int(round(val))
                if 1 <= iv <= 5:
                    clean_ratings[k] = iv
        state["ratings"] = clean_ratings

    tags = src.get("tags")
    if isinstance(tags, dict):
        clean_tags: dict[str, list[str]] = {}
        for k, vals in tags.items():
            if not isinstance(k, str) or not isinstance(vals, list):
                continue
            seen_t: set[str] = set()
            cleaned: list[str] = []
            for t in vals:
                if isinstance(t, str):
                    c = t.strip()[:32]
                    if c and c.lower() not in seen_t:
                        seen_t.add(c.lower())
                        cleaned.append(c)
            if cleaned:
                clean_tags[k] = cleaned[:10]
        state["tags"] = clean_tags

    manual = src.get("manual_listings")
    if isinstance(manual, list):
        clean_manual: list[dict[str, Any]] = []
        for item in manual:
            if isinstance(item, dict) and isinstance(item.get("id"), str):
                clean_manual.append(item)
        state["manual_listings"] = clean_manual

    return state


def load_state() -> dict[str, Any]:
    with _STATE_LOCK:
        return normalize_state(load_json(STATE_FILE, DEFAULT_STATE))


def save_state(state: dict[str, Any]) -> dict[str, Any]:
    with _STATE_LOCK:
        normalized = normalize_state(state)
        atomic_write_json(STATE_FILE, normalized)
        return normalized


def update_state(patch: dict[str, Any]) -> dict[str, Any]:
    """Merge a partial patch into user_state.json safely."""
    with _STATE_LOCK:
        current = normalize_state(load_json(STATE_FILE, DEFAULT_STATE))

        if "favorites" in patch and isinstance(patch["favorites"], list):
            current["favorites"] = patch["favorites"]
        if "statuses" in patch and isinstance(patch["statuses"], dict):
            for k, v in patch["statuses"].items():
                if v is None or v == "":
                    current["statuses"].pop(k, None)
                elif v in _VALID_STATUS_SET:
                    current["statuses"][k] = v
        if "notes" in patch and isinstance(patch["notes"], dict):
            for k, v in patch["notes"].items():
                if not v or not str(v).strip():
                    current["notes"].pop(k, None)
                else:
                    current["notes"][k] = str(v)[:4000]
        if "addresses" in patch and isinstance(patch["addresses"], dict):
            for k, v in patch["addresses"].items():
                if not v or not str(v).strip():
                    current["addresses"].pop(k, None)
                else:
                    current["addresses"][k] = str(v).strip()[:300]
        if "coords" in patch and isinstance(patch["coords"], dict):
            for k, v in patch["coords"].items():
                if v is None:
                    current["coords"].pop(k, None)
                else:
                    current["coords"][k] = v
        if "fiber_checks" in patch and isinstance(patch["fiber_checks"], dict):
            for k, v in patch["fiber_checks"].items():
                if v is None:
                    current["fiber_checks"].pop(k, None)
                else:
                    current["fiber_checks"][k] = v
        if "history" in patch and isinstance(patch["history"], dict):
            for k, events in patch["history"].items():
                if events is None:
                    current["history"].pop(k, None)
                elif isinstance(events, list):
                    current["history"][k] = events[-40:]
        if "checklists" in patch and isinstance(patch["checklists"], dict):
            for k, items in patch["checklists"].items():
                if not items:
                    current["checklists"].pop(k, None)
                elif isinstance(items, list):
                    current["checklists"][k] = items
        if "follow_ups" in patch and isinstance(patch["follow_ups"], dict):
            for k, d in patch["follow_ups"].items():
                if not d or not str(d).strip():
                    current["follow_ups"].pop(k, None)
                else:
                    current["follow_ups"][k] = str(d).strip()
        if "ratings" in patch and isinstance(patch["ratings"], dict):
            for k, val in patch["ratings"].items():
                if val is None or val == "" or val == 0:
                    current["ratings"].pop(k, None)
                elif isinstance(val, (int, float)) and not isinstance(val, bool) and 1 <= int(round(val)) <= 5:
                    current["ratings"][k] = int(round(val))
        if "tags" in patch and isinstance(patch["tags"], dict):
            for k, vals in patch["tags"].items():
                if not vals:
                    current["tags"].pop(k, None)
                elif isinstance(vals, list):
                    current["tags"][k] = vals
        if "replace_manual_listings" in patch and isinstance(patch["replace_manual_listings"], list):
            current["manual_listings"] = patch["replace_manual_listings"]

        normalized = normalize_state(current)
        atomic_write_json(STATE_FILE, normalized)
        return normalized


def estimate_walk_minutes(lat: float, lon: float) -> int:
    """Estimate walking minutes to Alfa Laval Packinox (4 rue Thomas Dumorey)."""
    r_earth = 6371.0
    dlat = math.radians(lat - PACKINOX_LAT)
    dlon = math.radians(lon - PACKINOX_LON)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(PACKINOX_LAT))
        * math.cos(math.radians(lat))
        * math.sin(dlon / 2) ** 2
    )
    crow_km = 2 * r_earth * math.asin(min(1.0, math.sqrt(a)))
    road_km = crow_km * 1.28  # realistic urban detour factor
    return max(2, round(road_km / 4.8 * 60))


def add_manual_listing(payload: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    title = str(payload.get("title") or "").strip()[:180]
    url = str(payload.get("url") or "").strip()[:600]
    if not title:
        raise ValueError("Le titre est requis.")
    if url and not (url.startswith("http://") or url.startswith("https://")):
        raise ValueError("L'URL doit commencer par http:// ou https://.")

    def _opt_num(val: Any) -> float | None:
        if val in (None, ""):
            return None
        try:
            num = float(val)
            return num if num >= 0 else None
        except (TypeError, ValueError):
            return None

    price = _opt_num(payload.get("price"))
    charges = _opt_num(payload.get("charges"))
    surface = _opt_num(payload.get("surface"))
    walk_min_raw = _opt_num(payload.get("walk_min"))
    walk_min = int(round(walk_min_raw)) if walk_min_raw is not None else None

    furnished_raw = payload.get("furnished")
    furnished = furnished_raw if isinstance(furnished_raw, bool) else None
    fiber_raw = str(payload.get("fiber") or "unknown")
    fiber = fiber_raw if fiber_raw in VALID_FIBER else "unknown"

    listing_id = f"manual-{uuid.uuid4().hex[:10]}"
    today = date.today().isoformat()

    listing = {
        "id": listing_id,
        "title": title,
        "type": str(payload.get("type") or "Autre")[:24],
        "price": round(price) if price is not None else None,
        "charges": round(charges) if charges is not None else None,
        "charges_included": bool(payload.get("charges_included", True)),
        "surface": round(surface, 1) if surface is not None else None,
        "rooms": None,
        "furnished": furnished,
        "fiber": fiber,
        "fiber_note": (
            "Fibre confirmée (ajout manuel)"
            if fiber == "confirmed"
            else "Fibre non précisée — vérifier sur l'ARCEP"
        ),
        "neighborhood": str(payload.get("neighborhood") or "Chalon-sur-Saône").strip()[:100],
        "walk_min": walk_min,
        "approx_coords": None,
        "dpe": None,
        "features": [],
        "photo": None,
        "photos": [],
        "source": str(payload.get("source") or "Ajout manuel").strip()[:60] or "Ajout manuel",
        "portal": "Ajout manuel",
        "url": url,
        "description": str(payload.get("description") or "").strip()[:1500],
        "added_at": today,
        "manual": True,
        "stale": False,
        "source_links": (
            [{"source": "Ajout manuel", "url": url, "last_seen_at": utc_now_iso(), "stale": False, "active": True}]
            if url
            else []
        ),
    }

    with _STATE_LOCK:
        state = normalize_state(load_json(STATE_FILE, DEFAULT_STATE))
        state["manual_listings"].insert(0, listing)
        state["statuses"][listing_id] = "nouveau"
        state["history"][listing_id] = [{"at": utc_now_iso(), "text": "Ajouté manuellement"}]
        atomic_write_json(STATE_FILE, state)
    return listing, state


def update_manual_listing(listing_id: str, payload: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    title = str(payload.get("title") or "").strip()[:180]
    url = str(payload.get("url") or "").strip()[:600]
    if not title:
        raise ValueError("Le titre est requis.")
    if url and not (url.startswith("http://") or url.startswith("https://")):
        raise ValueError("L'URL doit commencer par http:// ou https://.")

    def _opt_num(val: Any) -> float | None:
        if val in (None, ""):
            return None
        try:
            num = float(val)
            return num if num >= 0 else None
        except (TypeError, ValueError):
            return None

    price = _opt_num(payload.get("price"))
    charges = _opt_num(payload.get("charges"))
    surface = _opt_num(payload.get("surface"))
    walk_min_raw = _opt_num(payload.get("walk_min"))
    walk_min = int(round(walk_min_raw)) if walk_min_raw is not None else None

    furnished_raw = payload.get("furnished")
    furnished = furnished_raw if isinstance(furnished_raw, bool) else None
    fiber_raw = str(payload.get("fiber") or "unknown")
    fiber = fiber_raw if fiber_raw in VALID_FIBER else "unknown"

    with _STATE_LOCK:
        state = normalize_state(load_json(STATE_FILE, DEFAULT_STATE))
        target = None
        for idx, item in enumerate(state["manual_listings"]):
            if item.get("id") == listing_id:
                updated = dict(item)
                updated.update(
                    {
                        "title": title,
                        "type": str(payload.get("type") or updated.get("type") or "Autre")[:24],
                        "price": round(price) if price is not None else None,
                        "charges": round(charges) if charges is not None else None,
                        "surface": round(surface, 1) if surface is not None else None,
                        "furnished": furnished,
                        "fiber": fiber,
                        "fiber_note": (
                            "Fibre confirmée (ajout manuel)"
                            if fiber == "confirmed"
                            else "Fibre non précisée — vérifier sur l'ARCEP"
                        ),
                        "neighborhood": str(payload.get("neighborhood") or "Chalon-sur-Saône").strip()[:100],
                        "walk_min": walk_min,
                        "source": str(payload.get("source") or "Ajout manuel").strip()[:60] or "Ajout manuel",
                        "url": url,
                        "description": str(payload.get("description") or "").strip()[:1500],
                        "source_links": (
                            [{"source": "Ajout manuel", "url": url, "last_seen_at": utc_now_iso(), "stale": False, "active": True}]
                            if url
                            else []
                        ),
                    }
                )
                state["manual_listings"][idx] = updated
                target = updated
                break
        if target is None:
            raise KeyError("Annonce manuelle introuvable.")
        hist = list(state["history"].get(listing_id) or [])
        hist.append({"at": utc_now_iso(), "text": "Annonce modifiée"})
        state["history"][listing_id] = hist[-40:]
        atomic_write_json(STATE_FILE, state)
    return target, state


def delete_manual_listing(listing_id: str) -> dict[str, Any]:
    with _STATE_LOCK:
        state = normalize_state(load_json(STATE_FILE, DEFAULT_STATE))
        state["manual_listings"] = [m for m in state["manual_listings"] if m.get("id") != listing_id]
        state["favorites"] = [fid for fid in state["favorites"] if fid != listing_id]
        for bucket in ("statuses", "notes", "addresses", "coords", "fiber_checks", "history", "checklists", "follow_ups", "ratings", "tags"):
            state[bucket].pop(listing_id, None)
        atomic_write_json(STATE_FILE, state)
        return state


def import_state_payload(payload: dict[str, Any]) -> dict[str, Any]:
    """Import a previously exported JSON backup (either full export or raw user_state)."""
    raw_state = payload.get("user_state") if isinstance(payload.get("user_state"), dict) else payload
    if not isinstance(raw_state, dict):
        raise ValueError("Format de sauvegarde invalide.")
    recognized = set(DEFAULT_STATE.keys()) & set(raw_state.keys())
    if not recognized:
        raise ValueError("Aucune donnée Chalon Logement reconnue dans ce fichier.")
    return save_state(raw_state)


def build_export_csv() -> str:
    """Build a UTF-8 CSV export (with BOM for Excel/Numbers compatibility) of all listings + user tracking."""
    payload = load_listings_payload()
    state = load_state()
    all_items = list(state["manual_listings"]) + list(payload["listings"])
    fav_set = set(state["favorites"])

    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";")
    writer.writerow(
        [
            "ID",
            "Titre",
            "Type",
            "Loyer (€)",
            "Surface (m²)",
            "€/m²",
            "Marche Packinox (min)",
            "Quartier",
            "Meublé",
            "Fibre",
            "ARCEP",
            "DPE",
            "Source",
            "Favori",
            "Note (/5)",
            "Tags",
            "Statut",
            "Relance",
            "URL",
        ]
    )
    for item in all_items:
        lid = item.get("id") or ""
        price = item.get("price")
        surface = item.get("surface")
        ppm = round(price / surface, 1) if price and surface and surface > 0 else ""
        furnished = "Oui" if item.get("furnished") is True else "Non" if item.get("furnished") is False else ""
        arcep = (state["fiber_checks"].get(lid) or {}).get("status", "")
        writer.writerow(
            [
                lid,
                item.get("title") or "",
                item.get("type") or "",
                price if price is not None else "",
                surface if surface is not None else "",
                ppm,
                item.get("walk_min") if item.get("walk_min") is not None else "",
                item.get("neighborhood") or "",
                furnished,
                item.get("fiber") or "",
                arcep,
                item.get("dpe") or "",
                item.get("source") or "",
                "Oui" if lid in fav_set else "Non",
                state["ratings"].get(lid, ""),
                ", ".join(state["tags"].get(lid, [])),
                state["statuses"].get(lid, "nouveau"),
                state["follow_ups"].get(lid, ""),
                item.get("url") or "",
            ]
        )
    return "\ufeff" + buf.getvalue()


def load_listings_payload() -> dict[str, Any]:
    default_payload = {
        "updated_at": None,
        "checked_at": None,
        "target": "Alfa Laval Packinox · 4 rue Thomas Dumorey (Chalon Sud)",
        "sources": [],
        "source_status": {},
        "listings": [],
    }
    data = load_json(LISTINGS_FILE, default_payload)
    if not isinstance(data, dict):
        data = default_payload
    if not isinstance(data.get("listings"), list):
        data["listings"] = []
    return data


def _ics_escape(value: str) -> str:
    return (
        value.replace("\\", "\\\\")
        .replace("\r\n", "\\n")
        .replace("\n", "\\n")
        .replace(";", "\\;")
        .replace(",", "\\,")
    )


def build_follow_ups_ics() -> str:
    """Build RFC 5545 calendar file for follow-up dates without private notes."""
    payload = load_listings_payload()
    state = load_state()
    by_id = {item["id"]: item for item in payload["listings"] if isinstance(item, dict) and "id" in item}
    for manual in state["manual_listings"]:
        if isinstance(manual, dict) and "id" in manual:
            by_id[manual["id"]] = manual

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Chalon Logement//Suivi Relances//FR",
        "CALSCALE:GREGORIAN",
        "X-WR-CALNAME:Chalon Logement — Relances",
    ]
    dtstamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    for listing_id, iso_date in sorted(state["follow_ups"].items(), key=lambda x: (x[1], x[0])):
        if not _ISO_DATE_RE.match(iso_date):
            continue
        item = by_id.get(listing_id, {})
        title = item.get("title") or listing_id
        url = item.get("url") or ""
        ymd = iso_date.replace("-", "")
        lines.extend(
            [
                "BEGIN:VEVENT",
                f"UID:relance-{listing_id}-{ymd}@chalon-logement.local",
                f"DTSTAMP:{dtstamp}",
                f"DTSTART;VALUE=DATE:{ymd}",
                f"SUMMARY:{_ics_escape(f'Relance logement : {title}')}",
            ]
        )
        if url:
            lines.append(f"URL:{url}")
            lines.append(f"DESCRIPTION:{_ics_escape(f'Lien annonce : {url}')}")
        lines.append("END:VEVENT")
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"


def build_export_payload() -> dict[str, Any]:
    return {
        "exported_at": utc_now_iso(),
        "listings": load_listings_payload(),
        "user_state": load_state(),
    }
