#!/usr/bin/env python3
"""Fetch real, direct single-listing rental ads in Chalon-sur-Saône (71100).

Stdlib-only. Never touches data/user_state.json. Skips any unreachable/403 source cleanly.
"""

from __future__ import annotations

import html
import json
import math
import os
import re
import sys
import unicodedata
import urllib.parse
import urllib.request
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
LISTINGS_FILE = DATA_DIR / "listings.json"

CITYA_SEARCH_URL = "https://www.citya.com/annonces/location/appartement/chalon-sur-saone-71100"
HABELLIS_SEARCH_URL = (
    "https://www.habellis.fr/a-louer/nos-locations-par-ville/"
    "retrouvez-toutes-nos-locations-par-villes-dans-la-saone-et-loire/"
    "louer-un-appartement-ou-une-maison-a-chalon-sur-saone-et-son-agglomeration/"
)
FONCIA_SEARCH_URL = "https://fr.foncia.com/location/chalon-sur-saone-71100"

# Alfa Laval Packinox — 4 rue Thomas Dumorey, 71100 Chalon-sur-Saône
PACKINOX_LAT = 46.7748
PACKINOX_LON = 4.8569

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
    ),
    "Accept-Language": "fr-FR,fr;q=0.9",
}

NEIGHBORHOOD_WALK = [
    ("boucicaut", "Boucicaut", 23, [46.7812, 4.8442]),
    ("saint-cosme", "Saint-Cosme", 21, [46.7785, 4.8435]),
    ("st-cosme", "Saint-Cosme", 21, [46.7785, 4.8435]),
    ("gare", "Quartier Gare", 25, [46.7814, 4.8431]),
    ("laennec", "Laennec", 27, [46.7798, 4.8365]),
    ("saint-rémy", "Saint-Rémy", 22, [46.7645, 4.8375]),
    ("saint-remy", "Saint-Rémy", 22, [46.7645, 4.8375]),
    ("citadelle", "Citadelle", 31, [46.7852, 4.8518]),
    ("saint-laurent", "Île Saint-Laurent", 35, [46.7801, 4.8615]),
    ("st-laurent", "Île Saint-Laurent", 35, [46.7801, 4.8615]),
    ("place de beaune", "Place de Beaune", 35, [46.7825, 4.8527]),
    ("châtelet", "Place du Châtelet", 33, [46.7804, 4.8583]),
    ("chatelet", "Place du Châtelet", 33, [46.7804, 4.8583]),
    ("mathias", "Place Mathias", 37, [46.7863, 4.8552]),
    ("saint-jean-des-vignes", "Saint-Jean-des-Vignes", 38, [46.7918, 4.8612]),
    ("st-jean-des-vignes", "Saint-Jean-des-Vignes", 38, [46.7918, 4.8612]),
    ("saint-jean des vignes", "Saint-Jean-des-Vignes", 38, [46.7918, 4.8612]),
    ("prés saint-jean", "Prés Saint-Jean", 19, [46.7735, 4.8380]),
    ("pres saint-jean", "Prés Saint-Jean", 19, [46.7735, 4.8380]),
    ("aubépins", "Les Aubépins", 36, [46.7905, 4.8465]),
    ("aubepins", "Les Aubépins", 36, [46.7905, 4.8465]),
    ("coeur de ville", "Centre-ville", 34, [46.7816, 4.8548]),
    ("centre", "Centre-ville", 34, [46.7816, 4.8548]),
]

PREFILTERED_SOURCES = [
    {"name": "Leboncoin (71100 · Apparts)", "url": "https://www.leboncoin.fr/recherche?category=10&locations=Chalon-sur-Sa%C3%B4ne_71100&real_estate_type=2"},
    {"name": "SeLoger (Chalon 71100)", "url": "https://www.seloger.com/annonces/locations/appartement/chalon-sur-saone-71/71100/"},
    {"name": "Bien'ici (Carte 71100)", "url": "https://www.bienici.com/recherche/location/chalon-sur-saone-71100/appartement"},
    {"name": "Gérance Jayer (Locations)", "url": "https://www.gerance-jayer.com/locations"},
    {"name": "Cabinet Cartallier (Chalon)", "url": "https://www.cartallier.com/location/1-chalon-sur-saone/appartement/1"},
    {"name": "Citya Chalon (Locations)", "url": CITYA_SEARCH_URL},
    {"name": "Orpi BGI Chalon", "url": "https://www.orpi.com/bgi/louer/biens-en-location"},
    {"name": "Neyrat Immobilier", "url": "https://www.neyrat-immobilier.fr/location.php"},
    {"name": "Laforêt Chalon / St-Rémy", "url": "https://www.laforet.com/louer/rechercher?filter%5Bcities%5D%5B0%5D=71076&filter%5Btypes%5D%5B0%5D=apartment"},
    {"name": "ParuVendu (Chalon 71100)", "url": "https://www.paruvendu.fr/immobilier/recherche/location/appartement/chalon-sur-saone-71100/"},
    {"name": "PAP (recherche de location)", "url": "https://www.pap.fr/annonce/locations-appartement"},
    {"name": "Habellis (Chalon)", "url": HABELLIS_SEARCH_URL},
    {"name": "Foncia Chalon", "url": FONCIA_SEARCH_URL},
    {"name": "OPAC Saône-et-Loire (demande de logement social)", "url": "https://www.opacsaoneetloire.fr/"},
]


def fetch_text(url: str, timeout: int = 10) -> str:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read(800_000).decode("utf-8", "ignore")


def slugify(value: str) -> str:
    norm = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", "-", norm.lower()).strip("-") or "chalon-sur-saone"


def clean_description(raw_html: str) -> str:
    with_breaks = re.sub(r"<br\s*/?>|</p>", "\n", raw_html, flags=re.I)
    no_tags = re.sub(r"<[^>]+>", "", with_breaks)
    lines = [re.sub(r"[ \t]+", " ", html.unescape(ln)).strip() for ln in no_tags.splitlines()]
    return "\n".join(ln for ln in lines if ln).strip()
def strip_tags(raw_html: str) -> str:
    cleaned = re.sub(r"<script\b[^>]*>.*?</script>", " ", raw_html, flags=re.I | re.S)
    cleaned = re.sub(r"<style\b[^>]*>.*?</style>", " ", cleaned, flags=re.I | re.S)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    return re.sub(r"\s+", " ", html.unescape(cleaned)).strip()


def walk_minutes_from_coords(lat: float, lon: float) -> int:
    # Haversine * 1.32 urban street detour factor at 80 m/min (4.8 km/h)
    r = 6_371_000
    p1, p2 = math.radians(PACKINOX_LAT), math.radians(lat)
    dp = math.radians(lat - PACKINOX_LAT)
    dl = math.radians(lon - PACKINOX_LON)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    meters = 2 * r * math.asin(math.sqrt(a)) * 1.32
    return max(3, round(meters / 80))


def detect_fiber(text: str, explicit_flag: bool | None = None) -> tuple[str, str]:
    low = text.lower()
    if explicit_flag is True or re.search(r"\b(fibre|ftth|tr[eè]s haut d[eé]bit)\b", low):
        if not re.search(r"sans fibre|pas de fibre", low):
            return "confirmed", "Fibre mentionnée explicitement dans l'annonce"
    return "unknown", "Fibre non précisée dans l'annonce — vérifier l'éligibilité à l'adresse sur l'ARCEP"


def infer_neighborhood(text: str) -> tuple[str, int, list[float] | None]:
    low = text.lower()
    for needle, label, mins, coords in NEIGHBORHOOD_WALK:
        if needle in low:
            return label, mins, coords
    return "Chalon-sur-Saône", 32, None


AGENCY_ALIASES = {
    "cabinet cartallier": "Cabinet Cartallier",
    "collier immobilier chalon": "Collier Immobilier",
    "collier immobilier chalon sur saone": "Collier Immobilier",
    "century 21 immobilière jaurès": "Century 21 Jaurès",
    "century 21 immobiliere jaures": "Century 21 Jaurès",
    "cabinet charollois": "Cabinet Charollois",
    "immolys": "Immolys",
    "re/max performance": "RE/MAX Performance",
    "l'adresse - guy et bernard immobilier": "L'Adresse Immobilier",
    "citya boucicaut immobilier": "Citya Boucicaut",
    "la regie collier": "Collier Immobilier",
    "valority administration de biens": "Valority Immobilier",
}


def normalize_agency(raw_name: str) -> str:
    cleaned = re.sub(r"\s+", " ", raw_name).strip()
    return AGENCY_ALIASES.get(cleaned.lower(), cleaned)


def clean_display_title(raw_title: str, apt_type: str, furnished: bool | None, surface: float | None, neighborhood: str) -> str:
    t = re.sub(r"\s+", " ", raw_title).strip()
    # Replace ugly auto-generated SEO titles ("APPARTEMENT T3 A LOUER CHALON SUR SAONE 81 m 2 - 676 €" or "Appartement 2 pièce(s)...")
    if (
        not t
        or "pièce(s)" in t.lower()
        or "m 2" in t.lower()
        or re.match(r"^appartement\s+[tf]?\d?\s*(?:à|a)\s*louer", t, re.I)
        or re.match(r"^appartement\s+[tf]\d\s+chalon", t, re.I)
    ):
        parts = [apt_type]
        if furnished is True:
            parts.append("meublé")
        if surface:
            parts.append(f"{surface:g} m²")
        if neighborhood and neighborhood != "Chalon-sur-Saône":
            parts.append(f"— {neighborhood}")
        return " ".join(parts)
    if t.isupper():
        t = t.capitalize()
        t = re.sub(r"\b(t[1-5]|st|sncf|rdc)\b", lambda m: m.group(1).upper(), t, flags=re.I)
    return t


def format_type(rooms: int | None, surface: float | None = None, title: str = "") -> str:
    low = title.lower()
    if "colocation" in low or "coloc " in low or "chambre en coloc" in low:
        return "Colocation"
    if "studio" in low or (rooms == 1 and surface and surface < 23):
        return "Studio"
    if rooms == 1:
        return "T1"
    if rooms == 2:
        return "T2"
    if rooms == 3:
        return "T3"
    if rooms and rooms >= 4:
        return "T4+"
    return "Appartement"


def is_direct_ad_url(url: str) -> bool:
    if not url.startswith(("http://", "https://")):
        return False
    if "vertexaisearch.cloud.google.com" in url:
        return False
    parsed = urllib.parse.urlparse(url)
    path = parsed.path.rstrip("/")
    if not path or path in ("/locations", "/location.php", "/bgi/louer/biens-en-location"):
        return False
    if "/recherche/" in path:
        return False
    return True


def parse_paruvendu_listing_urls(raw_html: str) -> list[str]:
    urls = []
    seen = set()
    for path in re.findall(
        r'href=["\'](/immobilier/location/appartement/[^"\']+)["\']',
        raw_html,
        re.I,
    ):
        url = urllib.parse.urljoin("https://www.paruvendu.fr", html.unescape(path))
        if is_direct_ad_url(url) and url not in seen:
            seen.add(url)
            urls.append(url)
    return urls


def parse_citya_listing_urls(raw_html: str) -> list[str]:
    base = f"{CITYA_SEARCH_URL}/"
    urls = []
    seen = set()
    for item_id in re.findall(r'data-itemId=["\'](GES[0-9A-Z-]+)["\']', raw_html, re.I):
        url = f"{base}{item_id}"
        if url not in seen:
            seen.add(url)
            urls.append(url)
    return urls


def parse_habellis_listing_urls(raw_html: str) -> list[str]:
    urls = []
    seen = set()
    for href in re.findall(r'href=["\']([^"\']*/properties/\d+-[^"\']*)["\']', raw_html, re.I):
        url = urllib.parse.urljoin("https://www.habellis.fr", html.unescape(href))
        parsed = urllib.parse.urlsplit(url)
        if (
            parsed.hostname not in {"habellis.fr", "www.habellis.fr"}
            or not re.search(r"/properties/\d+-[^/]*71100-chalon-sur-saone", parsed.path, re.I)
        ):
            continue
        url = urllib.parse.urlunsplit(
            (parsed.scheme, parsed.netloc, parsed.path, parsed.query, "")
        )
        if url not in seen:
            seen.add(url)
            urls.append(url)
    return urls


def parse_foncia_listing_urls(raw_html: str) -> list[str]:
    urls = []
    seen = set()
    for path in re.findall(
        r'href=["\'](/location/chalon-sur-saone-71100/[^"\']+/\d+\.htm)["\']',
        raw_html,
        re.I,
    ):
        url = urllib.parse.urljoin("https://fr.foncia.com", html.unescape(path))
        if url not in seen:
            seen.add(url)
            urls.append(url)
    return urls


# --- SOURCE 1: BIEN'ICI JSON FEED (aggregates ~15 local Chalon agencies) ---

def scrape_bienici() -> list[dict]:
    results = []
    # Zone IDs for 71100 (Chalon-sur-Saône + Saint-Rémy + immediate 71100 communes)
    filters = {
        "size": 100,
        "from": 0,
        "filterType": "rent",
        "propertyType": ["flat"],
        "page": 1,
        "sortBy": "relevance",
        "sortOrder": "desc",
        "onTheMarket": [True],
        "zoneIdsByTypes": {"zoneIds": ["-2078971", "-74092"]},
    }
    q = urllib.parse.quote(json.dumps(filters, separators=(",", ":")))
    raw = fetch_text(f"https://www.bienici.com/realEstateAds.json?filters={q}", timeout=12)
    data = json.loads(raw)

    for ad in data.get("realEstateAds", []):
        ad_id = ad.get("id")
        city = ad.get("city", "Chalon-sur-Saône")
        postal = str(ad.get("postalCode", ""))
        if not ad_id or not postal.startswith("71100"):
            continue
        if city.lower() not in ("chalon-sur-saône", "chalon-sur-saone", "saint-rémy", "saint-remy"):
            continue

        rooms = ad.get("roomsQuantity")
        surface = ad.get("surfaceArea")
        surface = round(float(surface), 1) if surface else None
        price = ad.get("price")
        price = int(round(float(price))) if price else None
        charges = ad.get("charges")
        charges = int(round(float(charges))) if charges else None
        furnished = ad.get("isFurnished")
        desc = clean_description(str(ad.get("description") or ""))
        agency = normalize_agency(str(ad.get("accountDisplayName") or "Agence (Bien'ici)"))

        district_obj = ad.get("district") or {}
        district_name = district_obj.get("libelle") or ad.get("displayDistrictName") or ""
        if district_name.lower().startswith("chalon-sur-saône - "):
            district_name = district_name.split(" - ", 1)[1]

        centroid = (ad.get("blurInfo") or {}).get("centroid") or {}
        lat, lon = centroid.get("lat"), centroid.get("lon")
        if isinstance(lat, (int, float)) and isinstance(lon, (int, float)):
            walk_min = walk_minutes_from_coords(float(lat), float(lon))
            approx_coords = [round(float(lat), 5), round(float(lon), 5)]
        else:
            _, walk_min, approx_coords = infer_neighborhood(f"{district_name} {desc}")

        if not district_name:
            inferred_name, _, _ = infer_neighborhood(desc)
            district_name = city if city.lower() != "chalon-sur-saône" else inferred_name
        elif city.lower() in ("saint-rémy", "saint-remy") and "saint-rémy" not in district_name.lower():
            district_name = f"Saint-Rémy ({district_name})"

        apt_type = format_type(rooms, surface, f"{ad.get('title', '')} {desc[:120]}")
        rooms_slug = f"{rooms}pieces" if rooms else "appartement"
        city_slug = slugify(f"{city}-{postal}")
        direct_url = f"https://www.bienici.com/annonce/location/{city_slug}/appartement/{rooms_slug}/{ad_id}"

        photos = [p.get("url") for p in (ad.get("photos") or []) if isinstance(p, dict) and p.get("url")]
        fiber, fiber_note = detect_fiber(desc, ad.get("hasOpticalFiber") or ad.get("opticalFiber"))

        features = []
        if ad.get("floor") is not None:
            fl = ad.get("floor")
            features.append("RDC" if fl == 0 else f"{fl}e étage")
        if ad.get("hasElevator"):
            features.append("Ascenseur")
        if (ad.get("balconyQuantity") or 0) > 0:
            features.append("Balcon")
        if (ad.get("terracesQuantity") or 0) > 0:
            features.append("Terrasse")
        if (ad.get("parkingPlacesQuantity") or 0) > 0:
            features.append("Parking")

        dpe = ad.get("energyClassification")
        dpe = dpe if dpe in ("A", "B", "C", "D", "E", "F", "G") else None

        title_parts = [apt_type]
        if furnished is True:
            title_parts.append("meublé")
        if surface:
            title_parts.append(f"{surface:g} m²")
        if district_name and district_name != "Chalon-sur-Saône":
            title_parts.append(f"— {district_name}")
        clean_title = " ".join(title_parts)

        results.append({
            "id": f"bi-{ad_id}",
            "title": clean_title,
            "type": apt_type,
            "price": price,
            "charges": charges,
            "charges_included": True,
            "surface": surface,
            "rooms": rooms,
            "furnished": furnished if isinstance(furnished, bool) else ("meublé" in desc.lower() or None),
            "fiber": fiber,
            "fiber_note": fiber_note,
            "neighborhood": district_name or city,
            "walk_min": walk_min,
            "approx_coords": approx_coords,
            "dpe": dpe,
            "features": features,
            "photo": photos[0] if photos else None,
            "photos": photos[:5],
            "source": agency,
            "portal": "Bien'ici",
            "url": direct_url,
            "description": desc[:600] + ("…" if len(desc) > 600 else ""),
            "published_at": str(ad.get("publicationDate") or "")[:10] or None,
            "added_at": str(ad.get("publicationDate") or datetime.now(timezone.utc).strftime("%Y-%m-%d"))[:10],
        })
    return results


# --- GENERIC DETAIL PARSER FOR DIRECT LOCAL AGENCY PAGES ---

def parse_agency_detail_page(url: str, source_name: str, id_prefix: str) -> dict | None:
    raw = fetch_text(url, timeout=9)

    title_m = re.search(r"<h1[^>]*>(.*?)</h1>", raw, re.I | re.S) or re.search(r"<title>([^<]+)</title>", raw, re.I)
    raw_title = strip_tags(title_m.group(1)) if title_m else ""
    raw_title = re.sub(r"\s*\|\s*.*$", "", raw_title).strip()

    text = strip_tags(raw)
    low = f"{raw_title} {text}".lower()
    if any(bad in low[:300] for bad in ("parking", "garage", "local commercial", "bureaux", "entrepôt")):
        if not any(ok in low[:180] for ok in ("appartement", "studio", "pièce", "piece", "t1", "t2", "t3", "t4", "f1", "f2", "f3")):
            return None
    if "chalon" not in low and "saint-rémy" not in low and "saint-remy" not in low and "71100" not in low:
        return None

    total_rent_match = re.search(
        r"\bTotal mensuel\s*:\s*([\d\s.,]+?)\s*€",
        text,
        re.I,
    )
    price = (
        round(float(re.sub(r"\s+", "", total_rent_match.group(1)).replace(",", ".")))
        if total_rent_match
        else None
    )

    # Price: look for loyer / € CC / €/mois between 220 and 1800
    if price is None:
        for pat in (
            r"loyer[^0-9]{0,35}(\d{3,4})\s*(?:€|euros?)",
            r"(\d{3,4})\s*(?:€|euros?)\s*(?:/\s*mois|cc|charges comprises|mensuel)",
            r"(\d{3,4})\s*(?:[.,]\d{2})?\s*€",
        ):
            for pm in re.finditer(pat, text, re.I):
                val = int(pm.group(1))
                if 230 <= val <= 1700:
                    price = val
                    break
            if price:
                break

    foncia_page = urllib.parse.urlsplit(url).hostname == "fr.foncia.com"
    charges_match = re.search(
        r"(?<!hors )\bCharges(?:\s+g[eé]n[eé]rales)?(?:\s*\*)?\s*:\s*"
        r"([\d\s.,]+?)\s*(?:€|euros?)",
        text,
        re.I,
    )
    if not charges_match and foncia_page:
        charges_match = re.search(
            r"provision sur charges.{0,80}?(\d{1,4}(?:[.,]\d{1,2})?)\s*€\s*/\s*mois",
            text,
            re.I,
        )
    charges = (
        round(float(re.sub(r"\s+", "", charges_match.group(1)).replace(",", ".")))
        if charges_match
        else None
    )
    address_match = re.search(
        r"\bCode postal\s*:\s*71100\s+Num[eé]ro\s*:\s*(\d+[A-Za-z]?)"
        r"\s+Rue/Voie\s*:\s*(.+?)(?=\s+(?:Google map|Partager|Appartement qui)|$)",
        text,
        re.I,
    )
    address = (
        f"{address_match.group(1)} {address_match.group(2).strip(' ,')}, "
        "71100 CHALON SUR SAONE"
        if address_match
        else None
    )
    if not address and foncia_page:
        foncia_address = re.search(
            r'"streetAddress"\s*:\s*"(\d{1,4}\s+[^"]+?)\s+APT\s*\d+[^"]*"',
            raw,
            re.I,
        )
        if not foncia_address:
            foncia_address = re.search(
                r'"address"\s*:\s*"(\d{1,4}\s+[^"]+?)\s+APT\s*\d+[^"]*"',
                raw,
                re.I,
            )
        if foncia_address:
            address = (
                f"{foncia_address.group(1).strip(' ,')}, "
                "71100 CHALON SUR SAONE"
            )

    # Surface m²
    surface = None
    for sm in re.finditer(r"(\d{2,3}(?:[.,]\d{1,2})?)\s*m(?:²|2)\b", f"{raw_title} {text}", re.I):
        sval = float(sm.group(1).replace(",", "."))
        if 11 <= sval <= 180:
            surface = round(sval, 1)
            break
    if urllib.parse.urlsplit(url).hostname in {"habellis.fr", "www.habellis.fr"}:
        habellis_surface = re.search(r"(\d{2,3}(?:[.,]\d{1,2})?)\s*Sqft\b", text, re.I)
        if habellis_surface:
            surface = round(float(habellis_surface.group(1).replace(",", ".")), 1)

    # Rooms
    rooms = None
    rm = re.search(r"\b(?:[tf](\d)|(\d)\s*pi[eè]ces?)\b", f"{raw_title} {text[:600]}", re.I)
    if rm:
        rooms = int(rm.group(1) or rm.group(2))
    elif "studio" in raw_title.lower():
        rooms = 1

    furnished = True if re.search(r"\bmeubl[eé]\b", f"{raw_title} {text[:1200]}", re.I) else (
        False if re.search(r"\b(non meubl[eé]|lou[eé] vide)\b", text[:1200], re.I) else None
    )

    # Photo: check og:image first, then body/lightbox images, skipping icons/pictos/social
    photos = []
    og_matches = re.findall(
        r'property=["\']og:image["\'][^>]*content=["\']([^"\']+)["\']|content=["\']([^"\']+)["\'][^>]*property=["\']og:image["\']',
        raw,
        re.I,
    )
    candidates = [m[0] or m[1] for m in og_matches] + re.findall(
        r'(?:src|data-src|data-lazy|href)=["\']([^"\']+\.(?:jpg|jpeg|png|webp)(?:\?[^"\']*)?)["\']',
        raw,
        re.I,
    )
    for img in candidates:
        low_img = img.lower()
        if any(
            skip in low_img
            for skip in (
                "logo",
                "favicon",
                "facebook",
                "twitter",
                "instagram",
                "linkedin",
                "youtube",
                "avatar",
                "icon",
                "picto",
                "imgs/",
                "bandeau",
                "cookie",
                "dpe",
                "ges",
                "sprite",
                "loader",
                "blank",
                "honoraires",
            )
        ):
            continue
        full_img = urllib.parse.urljoin(url, html.unescape(img))
        if full_img not in photos:
            photos.append(full_img)

    # Description snippet from meta description or paragraphs
    desc = ""
    meta_d = re.search(r'name=["\']description["\']\s+content=["\']([^"\']+)["\']', raw, re.I) or re.search(
        r'content=["\']([^"\']+)["\']\s+name=["\']description["\']', raw, re.I
    )
    if meta_d:
        desc = html.unescape(meta_d.group(1)).strip()
    if len(desc) < 60:
        paras = [strip_tags(p) for p in re.findall(r"<p[^>]*>(.*?)</p>", raw, re.I | re.S)]
        good_p = [p for p in paras if len(p) > 65 and "cookie" not in p.lower() and "mentions" not in p.lower()]
        if good_p:
            desc = " ".join(good_p[:2])[:550]

    neighborhood, walk_min, approx_coords = infer_neighborhood(f"{raw_title} {desc}")
    if foncia_page:
        coordinates = re.search(
            r'"latitude"\s*:\s*(-?\d+(?:\.\d+)?)\s*,\s*'
            r'"longitude"\s*:\s*(-?\d+(?:\.\d+)?)',
            raw,
            re.I,
        )
        if coordinates:
            lat, lon = float(coordinates.group(1)), float(coordinates.group(2))
            if 45 <= lat <= 48 and 3 <= lon <= 7:
                approx_coords = [round(lat, 5), round(lon, 5)]
                walk_min = walk_minutes_from_coords(lat, lon)
    fiber, fiber_note = detect_fiber(f"{raw_title} {desc} {text[:2500]}")
    apt_type = format_type(rooms, surface, raw_title)
    listing_source = source_name
    if foncia_page:
        agency_match = re.search(r"\bCONTACT\s*:\s*(.+?)(?=\s+\d{2}\b|$)", text, re.I)
        if agency_match:
            listing_source = normalize_agency(agency_match.group(1))

    features = []
    if re.search(r"\bascenseur\b", desc, re.I):
        features.append("Ascenseur")
    if re.search(r"\bbalcon\b", desc, re.I):
        features.append("Balcon")
    if re.search(r"\bterrasse\b", desc, re.I):
        features.append("Terrasse")
    if re.search(r"\b(parking|stationnement|garage)\b", desc, re.I):
        features.append("Parking")

    slug_tail = slugify(url.rstrip("/").split("/")[-1])[:36]
    clean_title = clean_display_title(raw_title, apt_type, furnished, surface, neighborhood)

    item = {
        "id": f"{id_prefix}-{slug_tail}",
        "title": clean_title,
        "type": apt_type,
        "price": price,
        "charges": charges,
        "charges_included": True,
        "surface": surface,
        "rooms": rooms,
        "furnished": furnished,
        "fiber": fiber,
        "fiber_note": fiber_note,
        "neighborhood": neighborhood,
        "walk_min": walk_min,
        "approx_coords": approx_coords,
        "dpe": None,
        "features": features,
        "photo": photos[0] if photos else None,
        "photos": photos[:4],
        "source": listing_source,
        "portal": source_name,
        "url": url,
        "description": desc[:600],
        "added_at": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
    }
    if address:
        item["address"] = address
    return item


def _canonical_listing_url(url: str) -> str:
    parsed = urllib.parse.urlsplit(str(url or "").strip())
    return urllib.parse.urlunsplit(
        (parsed.scheme.lower(), parsed.netloc.lower(), parsed.path.rstrip("/"), parsed.query, "")
    )


def _listing_source_links(item: dict, fallback_seen_at: str | None = None) -> list[dict]:
    links = item.get("source_links")
    if isinstance(links, list):
        return [dict(link) for link in links if isinstance(link, dict)]
    if item.get("url"):
        source = item.get("portal") or item.get("source") or "Source inconnue"
        return [{
            "source": source,
            "agency": item.get("source") if source != item.get("source") else None,
            "url": item["url"],
            "last_seen_at": item.get("last_seen_at") or fallback_seen_at or item.get("added_at"),
            "stale": bool(item.get("stale", False)),
        }]
    return []


def merge_refresh_results(
    previous: dict,
    successful: dict[str, list[dict]],
    failed: dict[str, str],
    checked_at: str,
) -> dict:
    """Merge per-source results while retaining listings from failed sources."""
    doc = dict(previous)
    old_updated_at = previous.get("updated_at")
    merged: list[dict] = []
    by_url: dict[str, dict] = {}
    previous_entries: set[int] = set()
    previous_prices: dict[int, object] = {}
    previous_charge_basis: dict[int, object] = {}
    primary_prices_seen: dict[int, object] = {}

    def source_listing_urls(source: str, items: list[dict]) -> set[str]:
        urls = set()
        for item in items:
            matching_links = [
                link for link in _listing_source_links(item)
                if link.get("source") == source
            ]
            if matching_links:
                urls.update(
                    key for key in (
                        _canonical_listing_url(link.get("url", ""))
                        for link in matching_links
                    )
                    if key
                )
            elif source in {item.get("source"), item.get("portal")}:
                key = _canonical_listing_url(item.get("url", ""))
                if key:
                    urls.add(key)
        return urls

    successful_urls = {
        source: source_listing_urls(source, items)
        for source, items in successful.items()
    }
    source_status = {
        name: dict(status)
        for name, status in (previous.get("source_status") or {}).items()
        if isinstance(status, dict)
    }

    for item in previous.get("listings", []):
        entry = dict(item)
        links = _listing_source_links(entry, old_updated_at)
        retained = []
        for link in links:
            source = link.get("source")
            key = _canonical_listing_url(link.get("url", ""))
            if key:
                by_url.setdefault(key, entry)
            if source in successful and source not in failed:
                link["active"] = key in successful_urls[source]
                link["stale"] = False
                if link["active"]:
                    link["last_seen_at"] = checked_at
            elif source in failed:
                link["active"] = True
                link["stale"] = True
            else:
                link["active"] = bool(link.get("active", True))
            retained.append(link)
        entry["source_links"] = retained
        active_links = [link for link in retained if link.get("active", True)]
        entry["stale"] = bool(active_links) and all(link.get("stale", False) for link in active_links)
        entry["availability"] = "active" if active_links else "archived"
        merged.append(entry)
        previous_entries.add(id(entry))
        previous_prices[id(entry)] = entry.get("price")
        previous_charge_basis[id(entry)] = entry.get("charges_included")
        for link in retained:
            key = _canonical_listing_url(link.get("url", ""))
            if key:
                by_url[key] = entry

    for source, items in successful.items():
        source_status[source] = {
            "status": "partial" if source in failed else "ok",
            "checked_at": checked_at,
            "error": str(failed[source]) if source in failed else None,
            "count": len(items),
        }
        source_urls = successful_urls[source]

        # A successful snapshot marks absent links inactive but keeps their URLs
        # available in the archive for later reference.
        for entry in merged:
            for link in entry.get("source_links", []):
                if link.get("source") != source:
                    continue
                key = _canonical_listing_url(link.get("url", ""))
                if key in source_urls:
                    link["active"] = True
                    link["stale"] = False
                    link["last_seen_at"] = checked_at
                elif source in failed:
                    link["active"] = True
                    link["stale"] = True
                else:
                    link["active"] = False
                    link["stale"] = False
            active_links = [
                link for link in entry.get("source_links", [])
                if link.get("active", True)
            ]
            entry["availability"] = "active" if active_links else "archived"
            entry["stale"] = bool(active_links) and all(
                link.get("stale", False) for link in active_links
            )

        for item in items:
            incoming = dict(item)
            url = str(incoming.get("url", ""))
            item_key = _canonical_listing_url(url)
            incoming_links = _listing_source_links(incoming, old_updated_at)
            source_link = next(
                (link for link in incoming_links if link.get("source") == source),
                None,
            )
            source_url = str(source_link.get("url") or url) if source_link else url
            source_key = _canonical_listing_url(source_url)
            existing = (by_url.get(item_key) if item_key else None) or (
                by_url.get(source_key) if source_key else None
            )
            if existing is None and incoming.get("id"):
                existing = next(
                    (entry for entry in merged if entry.get("id") == incoming["id"]),
                    None,
                )
            if existing is None:
                existing = incoming
                merged.append(existing)
                if item_key:
                    by_url[item_key] = existing
            else:
                primary_url = _canonical_listing_url(existing.get("url", ""))
                primary_link = next(
                    (
                        link for link in _listing_source_links(existing, old_updated_at)
                        if _canonical_listing_url(link.get("url", "")) == primary_url
                    ),
                    None,
                )
                source_prices = incoming.get("_source_prices")
                source_price = (
                    source_prices.get(source, incoming.get("price"))
                    if isinstance(source_prices, dict)
                    else incoming.get("price")
                )
                if (
                    id(existing) in previous_entries
                    and primary_link
                    and source == primary_link.get("source")
                    and source_key == primary_url
                    and isinstance(source_price, (int, float))
                    and not isinstance(source_price, bool)
                ):
                    primary_prices_seen[id(existing)] = source_price
                for field, value in incoming.items():
                    if field in {
                        "id", "added_at", "source_links", "stale", "availability",
                        "_source_prices", "price_drop_from", "price_drop_amount",
                    }:
                        continue
                    if value is not None:
                        existing[field] = value
            links = _listing_source_links(existing, old_updated_at)
            matching = next(
                (
                    link for link in links
                    if link.get("source") == source
                    and _canonical_listing_url(link.get("url", "")) == source_key
                ),
                None,
            )
            if matching:
                matching["last_seen_at"] = checked_at
                matching["stale"] = False
                matching["active"] = True
            else:
                links.append({
                    "source": source,
                    "url": source_url,
                    "last_seen_at": checked_at,
                    "stale": False,
                    "active": True,
                })
            existing["source_links"] = links
            active_links = [link for link in links if link.get("active", True)]
            existing["stale"] = bool(active_links) and all(
                link.get("stale", False) for link in active_links
            )
            existing["availability"] = "active" if active_links else "archived"
            if item_key:
                by_url.setdefault(item_key, existing)
            if source_key:
                by_url[source_key] = existing

    for source, error in failed.items():
        source_status[source] = {
            "status": "partial" if source in successful else "stale",
            "checked_at": checked_at,
            "error": str(error),
            "count": sum(
                1 for item in merged
                if any(link.get("source") == source for link in item.get("source_links", []))
            ),
        }

    doc["updated_at"] = checked_at[:10]
    doc["checked_at"] = checked_at
    for item in merged:
        entry_id = id(item)
        old_price = previous_prices.get(entry_id)
        new_price = primary_prices_seen.get(entry_id)
        if (
            new_price is not None
            and isinstance(old_price, (int, float))
            and not isinstance(old_price, bool)
            and item.get("price") == new_price
            and item.get("charges_included") == previous_charge_basis.get(entry_id)
        ):
            if new_price < old_price:
                item["price_drop_from"] = old_price
                item["price_drop_amount"] = old_price - new_price
            elif new_price > old_price:
                item.pop("price_drop_from", None)
                item.pop("price_drop_amount", None)
        item.pop("_source_prices", None)
    doc["listings"] = merged
    doc["source_status"] = source_status
    return doc


def collect_local_agency_urls(
    progress_callback: Callable[[dict], None] | None = None,
) -> tuple[list[tuple[str, str, str]], dict[str, dict]]:
    """Return (direct_ad_url, agency_name, id_prefix) across independent local agencies."""
    targets: list[tuple[str, str, str]] = []
    seen: set[str] = set()
    source_states: dict[str, dict] = {}
    source_total = 9
    sources_completed = 0

    def add(u: str, agency: str, prefix: str):
        if u not in seen and is_direct_ad_url(u):
            seen.add(u)
            targets.append((u, agency, prefix))

    def report_source_complete(name: str) -> None:
        nonlocal sources_completed
        sources_completed += 1
        if progress_callback:
            progress_callback({
                "phase": "sources",
                "message": f"Sources : {name}",
                "percent": 5 + round(30 * sources_completed / source_total),
                "completed": sources_completed,
                "total": source_total,
            })

    # 1. Gérance Jayer (pages 1..4)
    pages_ok = 0
    for page in range(1, 5):
        try:
            b = fetch_text(f"https://www.gerance-jayer.com/index.php?page=locations&numPage={page}")
            pages_ok += 1
            for rel in re.findall(r'href=["\'](locations-annonce-\d+-[^"\']+)["\']', b, re.I):
                if not any(skip in rel.lower() for skip in ("parking", "garage", "bureaux", "local", "commerce", "maison-a-")):
                    add(f"https://www.gerance-jayer.com/{rel.lstrip('/')}", "Gérance Jayer", "jayer")
        except Exception as exc:
            source_states["Gérance Jayer"] = {
                "status": "partial" if pages_ok else "error",
                "error": str(exc),
            }
            break
    else:
        source_states["Gérance Jayer"] = {"status": "ok", "error": None}
    report_source_complete("Gérance Jayer")

    # 2. Cabinet Cartallier
    pages_ok = 0
    for page in (1, 2):
        try:
            b = fetch_text(f"https://www.cartallier.com/location/1-chalon-sur-saone/appartement/{page}")
            pages_ok += 1
            for rel in re.findall(r'href=["\'](/location/1-chalon-sur-saone/appartement/\d+-[^"\']+)["\']', b, re.I):
                add(f"https://www.cartallier.com{rel}", "Cabinet Cartallier", "cartallier")
        except Exception as exc:
            source_states["Cabinet Cartallier"] = {
                "status": "partial" if pages_ok else "error",
                "error": str(exc),
            }
            break
    else:
        source_states["Cabinet Cartallier"] = {"status": "ok", "error": None}
    report_source_complete("Cabinet Cartallier")

    # 3. Neyrat Immobilier (pages 1..5)
    pages_ok = 0
    for page in range(1, 6):
        try:
            b = fetch_text(f"https://www.neyrat-immobilier.fr/location.php?Page={page}")
            pages_ok += 1
            for rel in re.findall(r'href=["\'](/fiche-[^"\']*chalon-sur-saone[^"\']*\.php)["\']', b, re.I):
                if not any(skip in rel.lower() for skip in ("garage", "parking", "local", "bureau", "commerce")):
                    add(f"https://www.neyrat-immobilier.fr{rel}", "Neyrat Immobilier", "neyrat")
        except Exception as exc:
            source_states["Neyrat Immobilier"] = {
                "status": "partial" if pages_ok else "error",
                "error": str(exc),
            }
            break
    else:
        source_states["Neyrat Immobilier"] = {"status": "ok", "error": None}
    report_source_complete("Neyrat Immobilier")

    # 4. Orpi BGI Chalon
    try:
        b = fetch_text("https://www.orpi.com/bgi/louer/biens-en-location")
        source_states["Orpi Chalon BGI"] = {"status": "ok", "error": None}
        for rel in re.findall(r'href=["\'](/annonce-location-appartement-[^"\']*chalon-sur-saone[^"\']+)["\']', b, re.I):
            add(f"https://www.orpi.com{rel}", "Orpi Chalon BGI", "orpi")
    except Exception as exc:
        source_states["Orpi Chalon BGI"] = {"status": "error", "error": str(exc)}
    report_source_complete("Orpi Chalon BGI")

    # 5. Laforêt Saint-Rémy / Chalon
    try:
        b = fetch_text("https://www.laforet.com/louer/rechercher?filter%5Bcities%5D%5B0%5D=71076&filter%5Btypes%5D%5B0%5D=apartment")
        source_states["Laforêt Chalon / St-Rémy"] = {"status": "ok", "error": None}
        for u in re.findall(r'href=["\'](https://www\.laforet\.com/agence-immobiliere/[^"\']+/louer/chalon-sur-saone/appartement-[^"\']+)["\']', b, re.I):
            add(u, "Laforêt Chalon / St-Rémy", "laforet")
    except Exception as exc:
        source_states["Laforêt Chalon / St-Rémy"] = {"status": "error", "error": str(exc)}
    report_source_complete("Laforêt Chalon / St-Rémy")

    # 6. ParuVendu search results
    try:
        b = fetch_text(
            "https://www.paruvendu.fr/immobilier/recherche/location/appartement/chalon-sur-saone-71100/"
        )
        source_states["ParuVendu"] = {"status": "ok", "error": None}
        for url in parse_paruvendu_listing_urls(b):
            add(url, "ParuVendu", "paruvendu")
    except Exception as exc:
        source_states["ParuVendu"] = {"status": "error", "error": str(exc)}
    report_source_complete("ParuVendu")

    # 7. Citya Chalon (public listing cards expose the detail IDs)
    try:
        b = fetch_text(CITYA_SEARCH_URL)
        source_states["Citya Chalon"] = {"status": "ok", "error": None}
        for url in parse_citya_listing_urls(b):
            add(url, "Citya Chalon", "citya")
    except Exception as exc:
        source_states["Citya Chalon"] = {"status": "error", "error": str(exc)}
    report_source_complete("Citya Chalon")

    # 8. Habellis Chalon (public listings include unique social and unrestricted rentals)
    try:
        b = fetch_text(HABELLIS_SEARCH_URL)
        source_states["Habellis"] = {"status": "ok", "error": None}
        for url in parse_habellis_listing_urls(b):
            add(url, "Habellis", "habellis")
    except Exception as exc:
        source_states["Habellis"] = {"status": "error", "error": str(exc)}
    report_source_complete("Habellis")

    # 9. Foncia Chalon (public listing pages; avoid query-string URLs)
    try:
        page = fetch_text(FONCIA_SEARCH_URL)
        source_states["Foncia Chalon"] = {"status": "ok", "error": None}
        for url in parse_foncia_listing_urls(page):
            add(url, "Foncia Chalon", "foncia")
    except Exception as exc:
        source_states["Foncia Chalon"] = {"status": "error", "error": str(exc)}
    report_source_complete("Foncia Chalon")

    return targets, source_states


def _record_source_link(item: dict, source_item: dict | None = None) -> None:
    source_item = source_item or item
    source = source_item.get("portal") or source_item.get("source") or "Source inconnue"
    link = {
        "source": source,
        "agency": source_item.get("source") if source != source_item.get("source") else None,
        "url": source_item.get("url", ""),
        "last_seen_at": source_item.get("last_seen_at") or source_item.get("added_at"),
        "stale": False,
    }
    links = item.setdefault("source_links", [])
    if not any(
        existing.get("source") == link["source"]
        and _canonical_listing_url(existing.get("url", "")) == _canonical_listing_url(link["url"])
        for existing in links
    ):
        links.append(link)
    item.setdefault("stale", False)
    item.setdefault("availability", "active")


def _record_source_price(item: dict, source_item: dict) -> None:
    source = source_item.get("portal") or source_item.get("source") or "Source inconnue"
    price = source_item.get("price")
    if isinstance(price, (int, float)) and not isinstance(price, bool):
        item.setdefault("_source_prices", {}).setdefault(source, price)


def _same_listing(left: dict, right: dict) -> bool:
    if _canonical_listing_url(left.get("url", "")) == _canonical_listing_url(right.get("url", "")):
        return bool(left.get("url") and right.get("url"))

    left_address = slugify(str(left.get("address") or ""))
    right_address = slugify(str(right.get("address") or ""))
    if left_address != "chalon-sur-saone" and left_address == right_address:
        return True

    left_price, right_price = left.get("price"), right.get("price")
    left_surface, right_surface = left.get("surface"), right.get("surface")
    if (
        left_price is None
        or right_price is None
        or abs(left_price - right_price) > 3
        or left_surface is None
        or right_surface is None
        or abs(left_surface - right_surface) > 1.2
    ):
        return False

    left_coords, right_coords = left.get("approx_coords"), right.get("approx_coords")
    if (
        isinstance(left_coords, list)
        and len(left_coords) == 2
        and isinstance(right_coords, list)
        and len(right_coords) == 2
    ):
        lat_delta = math.radians(float(left_coords[0]) - float(right_coords[0]))
        lon_delta = math.radians(float(left_coords[1]) - float(right_coords[1]))
        mean_lat = math.radians((float(left_coords[0]) + float(right_coords[0])) / 2)
        distance = 6_371_000 * math.sqrt(lat_delta**2 + (math.cos(mean_lat) * lon_delta) ** 2)
        if distance <= 100:
            return True

    left_title = slugify(str(left.get("title") or ""))
    left_area = slugify(str(left.get("neighborhood") or ""))
    return (
        left_title != "chalon-sur-saone"
        and left_title == slugify(str(right.get("title") or ""))
        and left_area != "chalon-sur-saone"
        and left_area == slugify(str(right.get("neighborhood") or ""))
    )


def _enrich_listing(existing: dict, incoming: dict) -> None:
    if not existing.get("address") and incoming.get("address"):
        existing["address"] = incoming["address"]
    if existing.get("charges") is None and incoming.get("charges") is not None:
        existing["price"] = incoming.get("price", existing.get("price"))
        existing["charges"] = incoming["charges"]
        existing["charges_included"] = incoming.get("charges_included", True)
    for key in ("approx_coords", "walk_min", "dpe", "photo"):
        if not existing.get(key) and incoming.get(key):
            existing[key] = incoming[key]
    if not existing.get("photos") and incoming.get("photos"):
        existing["photos"] = incoming["photos"]


def deduplicate(direct_agency_ads: list[dict], portal_ads: list[dict]) -> list[dict]:
    """Keep direct agency permalinks first, then add portal ads that aren't duplicates."""
    kept: list[dict] = []
    seen_urls: dict[str, dict] = {}

    for item in direct_agency_ads:
        if not item or not is_direct_ad_url(item.get("url", "")) or item.get("price") is None:
            continue
        key = _canonical_listing_url(item["url"])
        if key in seen_urls:
            _record_source_price(seen_urls[key], item)
            _record_source_link(seen_urls[key], item)
            continue
        item = dict(item)
        duplicate = next((existing for existing in kept if _same_listing(existing, item)), None)
        if duplicate:
            _record_source_price(duplicate, item)
            _record_source_link(duplicate, item)
            _enrich_listing(duplicate, item)
            seen_urls[key] = duplicate
            continue
        _record_source_price(item, item)
        _record_source_link(item)
        seen_urls[key] = item
        kept.append(item)

    for p_ad in portal_ads:
        if not p_ad or not is_direct_ad_url(p_ad.get("url", "")) or p_ad.get("price") is None:
            continue
        key = _canonical_listing_url(p_ad["url"])
        if key in seen_urls:
            _record_source_price(seen_urls[key], p_ad)
            _record_source_link(seen_urls[key], p_ad)
            continue

        # Check if same apartment already exists via direct agency page (price ±3€ and surface ±1.2m²)
        dup_of = None
        for existing in kept:
            if _same_listing(existing, p_ad):
                dup_of = existing
                break

        if dup_of:
            _record_source_price(dup_of, p_ad)
            _record_source_link(dup_of, p_ad)
            _enrich_listing(dup_of, p_ad)
            continue

        p_ad = dict(p_ad)
        _record_source_price(p_ad, p_ad)
        _record_source_link(p_ad)
        seen_urls[key] = p_ad
        kept.append(p_ad)

    return kept


def refresh(
    progress_callback: Callable[[dict], None] | None = None,
) -> dict:
    def report_progress(
        phase: str,
        message: str,
        percent: int,
        completed: int | None = None,
        total: int | None = None,
    ) -> None:
        if progress_callback:
            progress_callback({
                "phase": phase,
                "message": message,
                "percent": percent,
                "completed": completed,
                "total": total,
            })

    report_progress("sources", "Recherche des annonces", 5, 0, 9)
    agency_targets, agency_states = collect_local_agency_urls(progress_callback)
    direct_ads: list[dict] = []
    successful: dict[str, list[dict]] = {
        source: []
        for source, state in agency_states.items()
        if state.get("status") in {"ok", "partial"}
    }
    failed: dict[str, str] = {
        source: str(state["error"])
        for source, state in agency_states.items()
        if state.get("error")
    }
    detail_total = len(agency_targets)
    details_completed = 0
    if detail_total == 0:
        report_progress("details", "Aucune fiche détaillée à traiter", 80, 0, 0)
    with ThreadPoolExecutor(max_workers=8) as pool:
        futs = {
            pool.submit(parse_agency_detail_page, url, agency, prefix): (url, agency, prefix)
            for url, agency, prefix in agency_targets
        }
        for fut in as_completed(futs):
            url, agency, _ = futs[fut]
            try:
                item = fut.result()
            except Exception as exc:
                sys.stderr.write(f"[refresh] {agency} warning: {exc}\n")
                failed[agency] = str(exc)
                successful.setdefault(agency, [])
            else:
                if item:
                    direct_ads.append(item)
            finally:
                details_completed += 1
                report_progress(
                    "details",
                    f"Fiches d'annonce : {details_completed}/{detail_total}",
                    35 + round(45 * details_completed / detail_total),
                    details_completed,
                    detail_total,
                )

    report_progress("aggregation", "Agrégation Bien'ici", 82)
    try:
        bienici_ads = scrape_bienici()
        successful["Bien'ici"] = bienici_ads
    except Exception as exc:
        sys.stderr.write(f"[refresh] Bien'ici warning: {exc}\n")
        bienici_ads = []
        failed["Bien'ici"] = str(exc)

    report_progress("aggregation", "Annonces agrégées", 90)
    report_progress("finalizing", "Fusion des doublons", 94)
    merged = deduplicate(direct_ads, bienici_ads)
    for item in merged:
        links = _listing_source_links(item)
        if not links:
            links = [{
                "source": item.get("portal") or item.get("source") or "Source inconnue",
                "url": item.get("url", ""),
            }]
        for link in links:
            source = str(link["source"])
            successful.setdefault(source, []).append(item)

    previous = json.loads(LISTINGS_FILE.read_text(encoding="utf-8")) if LISTINGS_FILE.exists() else {}
    checked_at = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    doc = merge_refresh_results(previous, successful, failed, checked_at)
    if not doc.get("listings"):
        raise RuntimeError("Aucune annonce récupérée (vérifie la connexion réseau).")

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    doc["updated_at"] = today
    doc["target"] = "Alfa Laval Packinox · 4 rue Thomas Dumorey (Chalon Sud)"
    doc["sources"] = PREFILTERED_SOURCES
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = LISTINGS_FILE.with_suffix(".tmp")
    report_progress("finalizing", "Enregistrement du catalogue", 98)
    tmp.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, LISTINGS_FILE)
    report_progress("complete", "Actualisation terminée", 100)
    active = [item for item in doc["listings"] if item.get("availability") != "archived"]
    aggregator_portals = {"Bien'ici", "ParuVendu"}
    return {
        "total": len(active),
        "direct_agency_count": len([x for x in active if x.get("portal") not in aggregator_portals]),
        "bienici_count": len([x for x in active if x.get("portal") == "Bien'ici"]),
        "agencies": sorted({
            x["source"] for x in active
            if x.get("source") and x.get("portal") not in aggregator_portals
        }),
        "fiber_confirmed": len([x for x in active if x.get("fiber") == "confirmed"]),
        "source_status": doc["source_status"],
    }


if __name__ == "__main__":
    summary = refresh()
    print(json.dumps(summary, ensure_ascii=False, indent=2))
