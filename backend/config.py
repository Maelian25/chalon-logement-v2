"""Configuration and shared constants for Chalon Logement v2."""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
DATA_DIR = ROOT / "data"
LISTINGS_FILE = DATA_DIR / "listings.json"
STATE_FILE = DATA_DIR / "user_state.json"

PACKINOX_NAME = "Alfa Laval Packinox"
PACKINOX_ADDRESS = "4 rue Thomas Dumorey, 71100 Chalon-sur-Saône"
PACKINOX_LAT = 46.7748
PACKINOX_LON = 4.8569

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8780
PORT_RANGE = range(8780, 8800)

VALID_STATUSES = (
    "nouveau",
    "a_voir",
    "mail_envoye",
    "contacte",
    "visite_prevue",
    "visite",
    "dossier",
    "ecarte",
)

STATUS_LABELS = {
    "nouveau": "Nouveau",
    "a_voir": "À voir",
    "mail_envoye": "Mail envoyé",
    "contacte": "Contacté",
    "visite_prevue": "Visite prévue",
    "visite": "Visité",
    "dossier": "Dossier",
    "ecarte": "Écarté",
}

VALID_FIBER = {"confirmed", "unknown"}

VALID_FIBER_CHECKS = {
    "studies",
    "programmed",
    "on_demand",
    "on_demand_deploying",
    "deploying",
    "deployed",
}

DEFAULT_STATE = {
    "favorites": [],
    "statuses": {},
    "notes": {},
    "addresses": {},
    "coords": {},
    "fiber_checks": {},
    "history": {},
    "checklists": {},
    "follow_ups": {},
    "ratings": {},
    "tags": {},
    "manual_listings": [],
}

DEFAULT_CHECKLIST_ITEMS = (
    "id",
    "avis_imposition",
    "fiches_paie",
    "contrat_travail",
    "justificatif_domicile",
    "garant",
    "rib",
    "assurance",
)
