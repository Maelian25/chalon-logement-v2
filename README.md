# Chalon Logement v2

Nouvelle version entièrement réécrite et modulaire de l'application locale de recherche et de suivi de logements à Chalon-sur-Saône autour d'**Alfa Laval Packinox (4 rue Thomas Dumorey, Chalon Sud)**.

- **Zéro dépendance à installer** : Python 3 standard + HTML/CSS/ES Modules natifs.
- **Données préservées** : tes `data/listings.json` (142 annonces) et `data/user_state.json` (favoris, statuts, ajouts manuels) ont été copiés dans `chalon-logement-v2/data/`. Le dossier d'origine n'a pas été modifié.

## Lancer l'application

Double-clique sur `Lancer Chalon Logement v2.command` (ou dans Terminal) :

```sh
cd chalon-logement-v2
python3 server.py
```

Par défaut sur `http://127.0.0.1:8780/` (ports `8780`–`8799`).

## Architecture

- `backend/config.py` — configuration, coordonnées Packinox, statuts valides.
- `backend/store.py` — persistance atomique JSON, validation, export JSON et calendrier `.ics` (sans inclure les notes privées).
- `backend/scraper_core.py` — collecte multi-sources (Bien'ici, Gérance Jayer, Cartallier, Neyrat, Orpi BGI, Laforêt, ParuVendu, Citya, Habellis, Foncia). Ne touche jamais `data/user_state.json`.
- `backend/server.py` — serveur HTTP local et API REST (`/api/health`, `/api/listings`, `/api/state`, `/api/manual`, `/api/refresh`, `/api/refresh/status`, `/api/geocode`, `/api/ics`, `/api/export`).
- `web/` — interface responsive claire/sombre en ES Modules (`tokens.css`, `app.css`, `icons.js`, `utils.js`, `map.js`, `state.js`, `render.js`, `app.js`).

## Fonctionnalités

- **Explorer** : recherche instantanée, plafond mensuel (repère 500–600 €), filtres marche / meublé / fibre / ARCEP / type / surface / source / statut / favoris / baisse de loyer, vue **Grille**, **Liste** (tableau triable) et **Carte** (plan SVG interactif centré sur Packinox avec anneaux 20 / 30 / 40 min), `Surprends-moi`.
- **Suivi** : tableau Kanban par statut + bandeau des relances en retard / à venir (7 jours) + export `.ics`.
- **Favoris** : tableau comparatif côte à côte + `Imprimer ma sélection`.
- **Sources** : santé des sources collectées, actualisation avec barre de progression en direct, liens rapides vers Leboncoin/SeLoger/PAP/OPAC et ajout manuel.
- **Fiche détaillée** (panneau latéral) : photo, loyer / surface / €/m² / trajet, géocodage d'adresse (Base Adresse Nationale) et lien ARCEP centré uniquement pour les adresses exactes au numéro, suivi ARCEP daté, date de relance, checklist dossier, notes privées à sauvegarde automatique, historique.
- **Raccourcis clavier** : `/` recherche, `1`–`4` onglets, `R` réinitialiser les filtres, `Échap` fermer, `?` aide.

## Tests

```sh
python3 -m unittest discover -s tests -p "test_*.py" -v
node tests/test_utils.mjs
```
