import { icon } from "./icons.js";
import { renderChalonMap } from "./map.js";
import { getAllListings, store } from "./state.js";
import {
  ARCEP_MAP,
  ARCEP_STATES,
  CHECKLIST_ITEMS,
  STATUSES,
  STATUS_MAP,
  SUGGESTED_TAGS,
  arcepMapUrl,
  buildContactTemplate,
  computeMarketStats,
  computeMatchScore,
  computeNeighborhoodStats,
  directionsUrl,
  dpeClass,
  esc,
  estimateRealBudget,
  filterListings,
  findPotentialDuplicates,
  formatPpm,
  formatPrice,
  formatSurface,
  formatWalk,
  getListingCoords,
  getListingPhotos,
  getUpcomingFollowUps,
  hasValidPriceDrop,
  isFreshListing,
  normalizeDpe,
  pricePerSqm,
  safeUrl,
  sortListings,
  walkBadgeTone,
} from "./utils.js";

function statusOptionsHtml(current) {
  return STATUSES.map(
    (s) => `<option value="${esc(s.id)}"${s.id === current ? " selected" : ""}>${esc(s.label)}</option>`
  ).join("");
}

function fiberBadge(item, userState) {
  const arcep = userState.fiber_checks?.[item.id];
  if (arcep?.status && ARCEP_MAP[arcep.status]) {
    const info = ARCEP_MAP[arcep.status];
    return `<span class="badge badge-${info.tone}" title="Vérifié sur ARCEP${arcep.checked_at ? ` le ${esc(arcep.checked_at)}` : ""}">${icon("wifi")}ARCEP : ${esc(info.label)}</span>`;
  }
  if (item.fiber === "confirmed") {
    return `<span class="badge badge-ok" title="Fibre mentionnée dans l'annonce">${icon("wifi")}Fibre annoncée</span>`;
  }
  return "";
}

function dpeBadge(item) {
  const letter = normalizeDpe(item.dpe);
  if (!letter) return "";
  return `<span class="badge dpe-badge ${dpeClass(letter)}" title="Diagnostic de performance énergétique : ${letter}">DPE ${letter}</span>`;
}

function starsInline(rating) {
  if (!rating) return "";
  return `<span class="stars-inline" title="Ta note : ${rating}/5" aria-label="${rating} étoiles sur 5">${icon("starFilled")}${rating}</span>`;
}

function renderStarPicker(itemId, current) {
  const cur = Number(current || 0);
  return `
    <div class="star-picker" role="group" aria-label="Noter ce logement sur 5">
      ${[1, 2, 3, 4, 5]
        .map(
          (n) => `
          <button type="button" class="star-btn${n <= cur ? " is-on" : ""}" data-rate-id="${esc(itemId)}" data-rate-val="${n}" aria-label="${n} étoile${n > 1 ? "s" : ""}" aria-pressed="${n === cur}">
            ${icon(n <= cur ? "starFilled" : "star")}
          </button>
        `
        )
        .join("")}
      ${cur ? `<button type="button" class="star-clear" data-rate-id="${esc(itemId)}" data-rate-val="0" title="Effacer la note" aria-label="Effacer la note">×</button>` : ""}
    </div>
  `;
}

function renderCard(item) {
  const fav = store.userState.favorites.includes(item.id);
  const status = store.userState.statuses[item.id] || "nouveau";
  const rating = store.userState.ratings?.[item.id] || 0;
  const ppm = formatPpm(item);
  const drop = hasValidPriceDrop(item);
  const photos = getListingPhotos(item);
  const photoUrl = photos[0] || "";
  const walkTone = walkBadgeTone(item.walk_min);
  const isDiscarded = status === "ecarte";
  const isHighlighted = store.highlightedId === item.id;
  const match = computeMatchScore(item, store.userState);
  const fresh = isFreshListing(item);
  const tags = store.userState.tags?.[item.id] || [];
  const isBulkSelected = store.bulkIds.includes(item.id);

  return `
    <article class="card${isDiscarded ? " is-discarded" : ""}${isHighlighted ? " is-highlighted" : ""}${isBulkSelected ? " is-bulk-selected" : ""}" data-card-id="${esc(item.id)}">
      <div class="card-media" data-open-id="${esc(item.id)}">
        ${
          photoUrl
            ? `<img src="${esc(photoUrl)}" alt="${esc(item.title)}" loading="lazy" referrerpolicy="no-referrer">`
            : `<div class="card-placeholder">${icon("home")}<span>Photo non disponible</span></div>`
        }
        <div class="card-media-top">
          <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
            ${
              store.bulkMode
                ? `<label class="bulk-check-pill" onclick="event.stopPropagation()"><input type="checkbox" data-bulk-id="${esc(item.id)}"${isBulkSelected ? " checked" : ""}><span>Sélect.</span></label>`
                : ""
            }
            ${item.type ? `<span class="badge badge-neutral">${esc(item.type)}</span>` : ""}
            ${drop ? `<span class="badge badge-ok">${icon("trendDown")}-${Math.round(drop)} €</span>` : ""}
            ${fresh ? `<span class="badge badge-info">Récent</span>` : ""}
            ${item.manual ? `<span class="badge badge-accent">Manuel</span>` : ""}
            ${item.stale ? `<span class="badge badge-warn">Inactive</span>` : ""}
          </div>
          <button type="button" class="fav-btn${fav ? " is-fav" : ""}" data-fav-id="${esc(item.id)}" aria-label="${fav ? "Retirer des favoris" : "Ajouter aux favoris"}" aria-pressed="${fav}">
            ${icon(fav ? "heartFilled" : "heart")}
          </button>
        </div>
        <div class="card-media-bottom">
          <span class="score-pill score-${match.tone}" title="Score Packinox (${match.score}/100)">${icon("spark")}${match.score}</span>
          ${photos.length > 1 ? `<span class="photo-count-pill">${photos.length} photos</span>` : ""}
        </div>
      </div>

      <div class="card-body">
        <div class="card-price-row">
          <div class="card-price">${esc(formatPrice(item.price))}<span>/mois${item.charges_included ? " CC" : ""}</span></div>
          <div style="display:flex;align-items:center;gap:6px;">
            ${starsInline(rating)}
            ${ppm ? `<div class="card-ppm">${esc(ppm)}</div>` : ""}
          </div>
        </div>

        <h3 class="card-title" data-open-id="${esc(item.id)}">${esc(item.title)}</h3>

        <div class="card-location">
          ${icon("mapPin")}
          <span>${esc(item.neighborhood || "Chalon-sur-Saône")}</span>
        </div>

        <div class="card-specs">
          <span class="badge badge-${walkTone}">${icon("walk")}${esc(formatWalk(item.walk_min))}</span>
          ${item.surface ? `<span class="badge badge-neutral tabular">${esc(formatSurface(item.surface))}</span>` : ""}
          ${item.furnished === true ? `<span class="badge badge-info">${icon("sofa")}Meublé</span>` : ""}
          ${item.furnished === false ? `<span class="badge badge-neutral">Non meublé</span>` : ""}
          ${dpeBadge(item)}
          ${fiberBadge(item, store.userState)}
          ${tags.slice(0, 3).map((t) => `<span class="badge badge-tag">${icon("tag")}${esc(t)}</span>`).join("")}
        </div>

        <div class="card-footer">
          <span class="card-source" title="${esc(item.source || "")}">${esc(item.source || "Source inconnue")}</span>
          <select class="card-status-select" data-status-id="${esc(item.id)}" aria-label="Statut de ${esc(item.title)}">
            ${statusOptionsHtml(status)}
          </select>
        </div>
      </div>
    </article>
  `;
}

function tableSortHeader(label, ascKey, descKey) {
  const cur = store.filters.sort;
  const isAsc = cur === ascKey;
  const isDesc = cur === descKey;
  const next = isAsc ? descKey : ascKey;
  const arrow = isAsc ? " ↑" : isDesc ? " ↓" : "";
  return `<th><button type="button" class="th-sort-btn${isAsc || isDesc ? " is-sorted" : ""}" data-sort-col="${next}">${esc(label)}${arrow}</button></th>`;
}

function renderTable(items) {
  return `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th></th>
            <th>Logement</th>
            ${tableSortHeader("Score", "score_desc", "score_desc")}
            ${tableSortHeader("Loyer", "price_asc", "price_desc")}
            ${tableSortHeader("Surface", "surface_desc", "surface_asc")}
            ${tableSortHeader("€/m²", "ppm_asc", "ppm_desc")}
            ${tableSortHeader("Marche", "walk_asc", "walk_desc")}
            <th>DPE / Fibre</th>
            ${tableSortHeader("Note", "rating_desc", "rating_desc")}
            <th>Source</th>
            <th>Statut</th>
          </tr>
        </thead>
        <tbody>
          ${items
            .map((item) => {
              const fav = store.userState.favorites.includes(item.id);
              const status = store.userState.statuses[item.id] || "nouveau";
              const rating = store.userState.ratings?.[item.id] || 0;
              const ppm = formatPpm(item);
              const fb = fiberBadge(item, store.userState);
              const dpe = dpeBadge(item);
              const match = computeMatchScore(item, store.userState);
              return `
                <tr data-card-id="${esc(item.id)}">
                  <td style="width:42px;">
                    <button type="button" class="fav-btn${fav ? " is-fav" : ""}" style="width:28px;height:28px;box-shadow:none;" data-fav-id="${esc(item.id)}" aria-label="${fav ? "Retirer des favoris" : "Ajouter aux favoris"}">
                      ${icon(fav ? "heartFilled" : "heart")}
                    </button>
                  </td>
                  <td style="min-width:210px;">
                    <button type="button" class="table-title-btn" data-open-id="${esc(item.id)}">${esc(item.title)}</button>
                    <div style="font-size:var(--text-xs);color:var(--ink-muted);">${esc(item.neighborhood || "Chalon-sur-Saône")}${item.furnished === true ? " · Meublé" : ""}</div>
                  </td>
                  <td><span class="badge badge-${match.tone} tabular">${match.score}</span></td>
                  <td class="tabular" style="font-weight:700;white-space:nowrap;">${esc(formatPrice(item.price))}</td>
                  <td class="tabular" style="white-space:nowrap;">${esc(formatSurface(item.surface))}</td>
                  <td class="tabular" style="color:var(--ink-muted);white-space:nowrap;">${esc(ppm || "—")}</td>
                  <td style="white-space:nowrap;"><span class="badge badge-${walkBadgeTone(item.walk_min)}">${esc(formatWalk(item.walk_min))}</span></td>
                  <td><div style="display:flex;gap:4px;flex-wrap:wrap;">${dpe}${fb || (!dpe ? `<span style="color:var(--ink-muted);font-size:var(--text-xs);">—</span>` : "")}</div></td>
                  <td style="white-space:nowrap;">${rating ? starsInline(rating) : `<span style="color:var(--ink-muted);font-size:var(--text-xs);">—</span>`}</td>
                  <td style="font-size:var(--text-xs);color:var(--ink-secondary);white-space:nowrap;">${esc(item.source || "—")}</td>
                  <td>
                    <select class="card-status-select" data-status-id="${esc(item.id)}" aria-label="Statut de ${esc(item.title)}">
                      ${statusOptionsHtml(status)}
                    </select>
                  </td>
                </tr>
              `;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderMapView(items) {
  const { svg, plottedCount } = renderChalonMap(items, store.userState, store.selectedId, {
    zoom: store.mapZoom,
    hoverId: store.mapHoverId,
  });
  const hoveredItem = store.mapHoverId ? items.find((i) => i.id === store.mapHoverId) : null;
  return `
    <div class="map-split">
      <div class="map-card">
        <div class="map-header">
          <strong>${plottedCount} annonce${plottedCount > 1 ? "s" : ""} localisée${plottedCount > 1 ? "s" : ""} sur ${items.length}</strong>
          <div class="map-zoom-controls">
            <button type="button" class="btn btn-subtle btn-icon btn-sm" id="btn-map-zoom-out" title="Dézoomer" aria-label="Dézoomer" ${store.mapZoom <= 1 ? "disabled" : ""}>${icon("zoomOut")}</button>
            <span class="tabular" style="font-size:var(--text-xs);min-width:34px;text-align:center;">${Math.round(store.mapZoom * 100)}%</span>
            <button type="button" class="btn btn-subtle btn-icon btn-sm" id="btn-map-zoom-in" title="Zoomer autour de Packinox" aria-label="Zoomer" ${store.mapZoom >= 2.5 ? "disabled" : ""}>${icon("zoomIn")}</button>
          </div>
        </div>
        <div class="map-svg-wrap">
          ${svg}
          ${
            hoveredItem
              ? `
            <div class="map-hover-card">
              <div style="font-weight:700;font-size:var(--text-xs);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(hoveredItem.title)}</div>
              <div style="font-size:var(--text-xs);color:var(--ink-secondary);display:flex;gap:8px;margin-top:2px;">
                <strong class="tabular">${esc(formatPrice(hoveredItem.price))}</strong>
                <span>${esc(formatWalk(hoveredItem.walk_min))}</span>
                ${hoveredItem.surface ? `<span>${esc(formatSurface(hoveredItem.surface))}</span>` : ""}
              </div>
            </div>
          `
              : ""
          }
        </div>
        <div class="map-legend">
          <span><span class="legend-dot" style="background:#C23636"></span>Favori</span>
          <span><span class="legend-dot" style="background:#1A5E3B"></span>≤ 25 min à pied</span>
          <span><span class="legend-dot" style="background:#1A4B80"></span>26–32 min</span>
          <span><span class="legend-dot" style="background:#5A6B66"></span>&gt; 32 min</span>
        </div>
      </div>

      <div class="map-list">
        ${items
          .map((item) => {
            const isFav = store.userState.favorites.includes(item.id);
            const hasCoords = Boolean(getListingCoords(item, store.userState));
            const match = computeMatchScore(item, store.userState);
            return `
              <button type="button" class="map-list-item${store.selectedId === item.id || store.mapHoverId === item.id ? " is-active" : ""}" data-open-id="${esc(item.id)}" data-map-hover="${esc(item.id)}">
                <div style="min-width:0;">
                  <div style="font-weight:650;font-size:var(--text-sm);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.title)}</div>
                  <div style="font-size:var(--text-xs);color:var(--ink-muted);">
                    ${esc(item.neighborhood || "Chalon-sur-Saône")} · ${esc(formatWalk(item.walk_min))}${hasCoords ? "" : " · sans point carte"}
                  </div>
                </div>
                <div style="text-align:right;flex-shrink:0;">
                  <div class="tabular" style="font-weight:750;font-size:var(--text-sm);">${esc(formatPrice(item.price))}</div>
                  <div style="display:flex;gap:5px;justify-content:flex-end;align-items:center;margin-top:2px;">
                    <span class="badge badge-${match.tone}" style="padding:1px 6px;">${match.score}</span>
                    ${isFav ? `<span style="color:#C23636;font-size:var(--text-xs);">♥</span>` : ""}
                  </div>
                </div>
              </button>
            `;
          })
          .join("")}
      </div>
    </div>
  `;
}

function getActiveFilterCount(f) {
  return [
    Boolean(f.q),
    f.budgetActive,
    f.walk !== "all",
    f.furnished !== "all",
    f.fiber !== "all",
    f.type !== "all",
    f.minSurface !== "",
    f.source !== "all",
    f.neighborhood && f.neighborhood !== "all",
    f.tag && f.tag !== "all",
    f.status !== "all",
    f.dpe && f.dpe !== "all",
    f.minRating && f.minRating !== "all",
    f.favOnly,
    f.priceDropOnly,
    f.hideDiscarded,
    f.includeStale,
  ].filter(Boolean).length;
}

function buildMarketStripHtml(filtered) {
  const stats = computeMarketStats(filtered);
  if (stats.count === 0) return "";
  return `
    <div class="kpi-strip">
      <div class="kpi-pill">
        <span class="kpi-label">Loyer médian</span>
        <strong class="kpi-val tabular">${stats.medianPrice ? esc(formatPrice(stats.medianPrice)) : "—"}</strong>
      </div>
      <div class="kpi-pill">
        <span class="kpi-label">Prix mini</span>
        <strong class="kpi-val tabular">${stats.minPrice ? esc(formatPrice(stats.minPrice)) : "—"}</strong>
      </div>
      <div class="kpi-pill">
        <span class="kpi-label">Moyenne €/m²</span>
        <strong class="kpi-val tabular">${stats.avgPpm ? `${stats.avgPpm.toFixed(1).replace(".", ",")} €/m²` : "—"}</strong>
      </div>
      <div class="kpi-pill">
        <span class="kpi-label">≤ 25 min Packinox</span>
        <strong class="kpi-val tabular">${stats.under25Count}</strong>
      </div>
      <div class="kpi-pill">
        <span class="kpi-label">Fibre annoncée</span>
        <strong class="kpi-val tabular">${stats.fiberCount}</strong>
      </div>
      ${
        stats.dropCount
          ? `<div class="kpi-pill kpi-pill-ok"><span class="kpi-label">Baisses détectées</span><strong class="kpi-val tabular">${stats.dropCount}</strong></div>`
          : ""
      }
    </div>
  `;
}

function buildExploreResultsHtml(filtered) {
  if (filtered.length === 0) {
    return `
      <div class="empty-state">
        ${icon("search")}
        <h3>Aucune annonce ne correspond à ces critères</h3>
        <p>Élargis ton plafond de loyer ou réinitialise les filtres pour retrouver toutes les offres à Chalon-sur-Saône.</p>
        <button type="button" class="btn btn-primary" id="btn-reset-filters-empty">Réinitialiser les filtres</button>
      </div>
    `;
  }
  if (store.viewMode === "table") return renderTable(filtered);
  if (store.viewMode === "map") return renderMapView(filtered);
  return `<div class="listing-grid">${filtered.map(renderCard).join("")}</div>`;
}

export function renderExploreResults() {
  const resultsHost = document.getElementById("explore-results");
  if (!resultsHost) {
    renderExplore();
    return;
  }
  const f = store.filters;
  const all = getAllListings();
  const filtered = sortListings(filterListings(all, f, store.userState), f.sort, store.userState);
  store.lastFilteredIds = filtered.map((i) => i.id);
  const activeFilterCount = getActiveFilterCount(f);

  const countEl = document.getElementById("results-count");
  if (countEl) {
    countEl.textContent = `${filtered.length} annonce${filtered.length > 1 ? "s" : ""}`;
  }
  const filterBadgeBtn = document.getElementById("btn-toggle-more-filters-label");
  if (filterBadgeBtn) {
    filterBadgeBtn.textContent = `Filtres${activeFilterCount ? ` (${activeFilterCount})` : ""}`;
  }
  const resetBtn = document.getElementById("btn-reset-filters");
  if (resetBtn) {
    resetBtn.hidden = activeFilterCount === 0;
  }
  const surpriseBtn = document.getElementById("btn-surprise");
  if (surpriseBtn) {
    surpriseBtn.disabled = filtered.length === 0;
  }
  const kpiHost = document.getElementById("explore-kpi");
  if (kpiHost) {
    kpiHost.innerHTML = buildMarketStripHtml(filtered);
  }
  resultsHost.innerHTML = buildExploreResultsHtml(filtered);
}

export function renderExplore() {
  const host = document.getElementById("view-explore");
  if (!host) return;

  if (store.loading) {
    host.innerHTML = `<div class="empty-state"><h3>Chargement des annonces…</h3><p>Lecture de la base locale Chalon Logement.</p></div>`;
    return;
  }
  if (store.error) {
    host.innerHTML = `
      <div class="empty-state">
        <h3>Impossible de charger les annonces</h3>
        <p>${esc(store.error)}</p>
        <button type="button" class="btn btn-primary" id="btn-retry-load">Réessayer</button>
      </div>
    `;
    return;
  }

  const all = getAllListings();
  const sources = [...new Set(all.map((i) => i.source).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const neighborhoods = [...new Set(all.map((i) => i.neighborhood).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const allTags = [...new Set(Object.values(store.userState.tags || {}).flat().filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const f = store.filters;
  const filtered = sortListings(filterListings(all, f, store.userState), f.sort, store.userState);
  store.lastFilteredIds = filtered.map((i) => i.id);
  const activeFilterCount = getActiveFilterCount(f);

  const updatedLabel = store.listingsData.updated_at ? `Mis à jour le ${esc(store.listingsData.updated_at)}` : "Aucune date de mise à jour";

  host.innerHTML = `
    <div class="filter-panel">
      <div class="filter-row">
        <div class="search-box">
          <span class="search-box-icon">${icon("search")}</span>
          <input type="search" id="filter-q" value="${esc(f.q)}" placeholder="Rechercher un quartier, un mot-clé, une note…" aria-label="Rechercher">
        </div>

        <label class="budget-inline" title="Filtrer par plafond mensuel (cible recommandée : 500–600 €)">
          <input type="checkbox" id="filter-budget-active"${f.budgetActive ? " checked" : ""} style="accent-color:var(--accent);">
          <span>Max</span>
          <input type="range" id="filter-max-price" min="350" max="1400" step="25" value="${esc(f.maxPrice)}" aria-label="Loyer maximum">
          <strong id="filter-max-price-label">${esc(f.maxPrice)} €</strong>
        </label>

        <button type="button" class="chip-toggle${f.walk === "25" ? " is-active" : ""}" data-quick-walk="25">
          ${icon("walk")}≤ 25 min
        </button>
        <button type="button" class="chip-toggle${f.furnished === "yes" ? " is-active" : ""}" data-quick-furnished="yes">
          ${icon("sofa")}Meublé
        </button>
        <button type="button" class="chip-toggle${f.fiber === "confirmed" ? " is-active" : ""}" data-quick-fiber="confirmed">
          ${icon("wifi")}Fibre
        </button>
        <button type="button" class="chip-toggle${f.favOnly ? " is-active" : ""}" data-quick-fav="1">
          ${icon("heart")}Favoris
        </button>
        <button type="button" class="chip-toggle${f.priceDropOnly ? " is-active" : ""}" data-quick-drop="1">
          ${icon("trendDown")}Baisse
        </button>
        <button type="button" class="chip-toggle${f.hideDiscarded ? " is-active" : ""}" data-quick-hide-discarded="1" title="Masquer les annonces au statut Écarté">
          ${icon("eyeOff")}Sans écartées
        </button>
        <button type="button" class="btn btn-subtle btn-sm" id="btn-toggle-more-filters" aria-expanded="${store.showMoreFilters}">
          ${icon("sliders")}
          <span id="btn-toggle-more-filters-label">Filtres${activeFilterCount ? ` (${activeFilterCount})` : ""}</span>
        </button>
      </div>

      ${
        store.presets.length || activeFilterCount > 0
          ? `
        <div class="presets-row">
          <span class="presets-label">${icon("bookmark")}Recherches :</span>
          ${store.presets
            .map(
              (p) => `
            <span class="preset-pill">
              <button type="button" class="preset-apply" data-apply-preset="${esc(p.id)}">${esc(p.name)}</button>
              <button type="button" class="preset-del" data-del-preset="${esc(p.id)}" aria-label="Supprimer ${esc(p.name)}">×</button>
            </span>
          `
            )
            .join("")}
          ${
            activeFilterCount > 0
              ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-save-preset">${icon("plus")}Enregistrer ces filtres</button>`
              : ""
          }
        </div>
      `
          : ""
      }

      ${
        store.showMoreFilters
          ? `
        <div class="filter-more">
          <div class="field">
            <label for="filter-walk">Trajet à pied (Packinox)</label>
            <select id="filter-walk" class="select-ctrl">
              <option value="all"${f.walk === "all" ? " selected" : ""}>Toutes distances</option>
              <option value="25"${f.walk === "25" ? " selected" : ""}>≤ 25 min (idéal)</option>
              <option value="30"${f.walk === "30" ? " selected" : ""}>≤ 30 min</option>
              <option value="40"${f.walk === "40" ? " selected" : ""}>≤ 40 min (inclut centre)</option>
            </select>
          </div>
          <div class="field">
            <label for="filter-type">Type de bien</label>
            <select id="filter-type" class="select-ctrl">
              <option value="all"${f.type === "all" ? " selected" : ""}>Tous types</option>
              <option value="STUDIO"${f.type === "STUDIO" ? " selected" : ""}>Studio / T1</option>
              <option value="T2"${f.type === "T2" ? " selected" : ""}>T2</option>
              <option value="T3"${f.type === "T3" ? " selected" : ""}>T3</option>
              <option value="T4"${f.type === "T4" ? " selected" : ""}>T4+</option>
            </select>
          </div>
          <div class="field">
            <label for="filter-surface">Surface min (m²)</label>
            <input id="filter-surface" type="number" min="0" step="5" class="input-ctrl tabular" value="${esc(f.minSurface)}" placeholder="ex. 25">
          </div>
          <div class="field">
            <label for="filter-furnished">Ameublement</label>
            <select id="filter-furnished" class="select-ctrl">
              <option value="all"${f.furnished === "all" ? " selected" : ""}>Indifférent</option>
              <option value="yes"${f.furnished === "yes" ? " selected" : ""}>Meublé uniquement</option>
              <option value="no"${f.furnished === "no" ? " selected" : ""}>Non meublé</option>
            </select>
          </div>
          <div class="field">
            <label for="filter-fiber">Fibre optique</label>
            <select id="filter-fiber" class="select-ctrl">
              <option value="all"${f.fiber === "all" ? " selected" : ""}>Tous statuts</option>
              <option value="confirmed"${f.fiber === "confirmed" ? " selected" : ""}>Annoncée dans l'offre</option>
              <option value="arcep_deployed"${f.fiber === "arcep_deployed" ? " selected" : ""}>ARCEP : déployée</option>
              <option value="arcep_checked"${f.fiber === "arcep_checked" ? " selected" : ""}>ARCEP : déjà vérifiée</option>
            </select>
          </div>
          <div class="field">
            <label for="filter-dpe">Classe énergie (DPE)</label>
            <select id="filter-dpe" class="select-ctrl">
              <option value="all"${(f.dpe || "all") === "all" ? " selected" : ""}>Tous DPE</option>
              <option value="A-C"${f.dpe === "A-C" ? " selected" : ""}>Performant (A–C)</option>
              <option value="A-D"${f.dpe === "A-D" ? " selected" : ""}>Correct (A–D)</option>
            </select>
          </div>
          <div class="field">
            <label for="filter-rating">Note personnelle</label>
            <select id="filter-rating" class="select-ctrl">
              <option value="all"${(f.minRating || "all") === "all" ? " selected" : ""}>Toutes notes</option>
              <option value="3"${f.minRating === "3" ? " selected" : ""}>≥ 3 étoiles</option>
              <option value="4"${f.minRating === "4" ? " selected" : ""}>≥ 4 étoiles</option>
            </select>
          </div>
          <div class="field">
            <label for="filter-source">Source / agence</label>
            <select id="filter-source" class="select-ctrl">
              <option value="all"${f.source === "all" ? " selected" : ""}>Toutes les sources</option>
              ${sources.map((s) => `<option value="${esc(s)}"${f.source === s ? " selected" : ""}>${esc(s)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label for="filter-neighborhood">Quartier</label>
            <select id="filter-neighborhood" class="select-ctrl">
              <option value="all"${(f.neighborhood || "all") === "all" ? " selected" : ""}>Tous les quartiers</option>
              ${neighborhoods.map((n) => `<option value="${esc(n)}"${f.neighborhood === n ? " selected" : ""}>${esc(n)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label for="filter-tag">Tag personnalisé</label>
            <select id="filter-tag" class="select-ctrl">
              <option value="all"${(f.tag || "all") === "all" ? " selected" : ""}>Tous les tags</option>
              ${allTags.map((t) => `<option value="${esc(t)}"${f.tag === t ? " selected" : ""}>${esc(t)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label for="filter-status">Statut de suivi</label>
            <select id="filter-status" class="select-ctrl">
              <option value="all"${f.status === "all" ? " selected" : ""}>Tous les statuts</option>
              ${statusOptionsHtml(f.status)}
            </select>
          </div>
          <div class="field" style="justify-content:flex-end;">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;height:38px;">
              <input type="checkbox" id="filter-stale"${f.includeStale ? " checked" : ""} style="accent-color:var(--accent);">
              <span>Inclure les annonces inactives</span>
            </label>
          </div>
        </div>
      `
          : ""
      }
    </div>

    <div id="explore-kpi">${buildMarketStripHtml(filtered)}</div>

    <div class="results-bar">
      <div class="results-meta">
        <span class="results-count" id="results-count">${filtered.length} annonce${filtered.length > 1 ? "s" : ""}</span>
        <span class="results-sub">${updatedLabel} · cible budget 500–600 €</span>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-reset-filters"${activeFilterCount ? "" : " hidden"}>Réinitialiser</button>
      </div>

      <div class="results-controls">
        <button type="button" class="btn ${store.bulkMode ? "btn-primary" : "btn-subtle"} btn-sm" id="btn-toggle-bulk" title="Sélectionner plusieurs annonces pour les comparer ou changer leur statut">
          ${icon("checkSquare")}
          <span>Sélection${store.bulkIds.length ? ` (${store.bulkIds.length})` : ""}</span>
        </button>

        <button type="button" class="btn btn-subtle btn-sm" id="btn-surprise" ${filtered.length ? "" : "disabled"}>
          ${icon("shuffle")}
          <span>Surprends-moi</span>
        </button>

        <select id="filter-sort" class="select-ctrl" style="height:34px;font-size:var(--text-xs);" aria-label="Trier les annonces">
          <option value="relevance"${f.sort === "relevance" ? " selected" : ""}>Pertinence Packinox</option>
          <option value="score_desc"${f.sort === "score_desc" ? " selected" : ""}>Meilleur score</option>
          <option value="price_asc"${f.sort === "price_asc" ? " selected" : ""}>Loyer croissant</option>
          <option value="price_desc"${f.sort === "price_desc" ? " selected" : ""}>Loyer décroissant</option>
          <option value="walk_asc"${f.sort === "walk_asc" ? " selected" : ""}>Marche la plus courte</option>
          <option value="surface_desc"${f.sort === "surface_desc" ? " selected" : ""}>Surface décroissante</option>
          <option value="ppm_asc"${f.sort === "ppm_asc" ? " selected" : ""}>Meilleur €/m²</option>
          <option value="rating_desc"${f.sort === "rating_desc" ? " selected" : ""}>Mieux notés</option>
          <option value="recent"${f.sort === "recent" ? " selected" : ""}>Plus récentes</option>
        </select>

        <div class="segmented" role="group" aria-label="Mode d'affichage">
          <button type="button" class="${store.viewMode === "grid" ? "is-active" : ""}" data-view="grid" aria-label="Vue grille">${icon("grid")}<span>Grille</span></button>
          <button type="button" class="${store.viewMode === "table" ? "is-active" : ""}" data-view="table" aria-label="Vue liste">${icon("list")}<span>Liste</span></button>
          <button type="button" class="${store.viewMode === "map" ? "is-active" : ""}" data-view="map" aria-label="Vue carte">${icon("map")}<span>Carte</span></button>
        </div>
      </div>
    </div>

    ${
      store.bulkMode
        ? `
      <div class="bulk-bar">
        <strong class="tabular">${store.bulkIds.length} annonce${store.bulkIds.length > 1 ? "s" : ""} sélectionnée${store.bulkIds.length > 1 ? "s" : ""}</strong>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="btn btn-primary btn-sm" id="btn-bulk-compare" ${store.bulkIds.length < 2 ? "disabled" : ""}>Comparer (${store.bulkIds.length})</button>
          <button type="button" class="btn btn-subtle btn-sm" id="btn-bulk-fav" ${store.bulkIds.length === 0 ? "disabled" : ""}>${icon("heart")} + Favoris</button>
          <button type="button" class="btn btn-subtle btn-sm" data-bulk-status="a_voir" ${store.bulkIds.length === 0 ? "disabled" : ""}>→ À voir</button>
          <button type="button" class="btn btn-danger btn-sm" data-bulk-status="ecarte" ${store.bulkIds.length === 0 ? "disabled" : ""}>→ Écarter</button>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-bulk-clear" ${store.bulkIds.length === 0 ? "disabled" : ""}>Vider</button>
        </div>
      </div>
    `
        : ""
    }

    <div id="explore-results">
      ${buildExploreResultsHtml(filtered)}
    </div>
  `;
}

export function renderPipeline() {
  const host = document.getElementById("view-pipeline");
  if (!host) return;

  const all = getAllListings();
  const byId = new Map(all.map((i) => [i.id, i]));
  const statuses = store.userState.statuses || {};
  const upcoming = getUpcomingFollowUps(store.userState.follow_ups, byId);

  const trackedCols = STATUSES.filter((s) => s.id !== "nouveau");
  const activePipelineCount = all.filter((i) => {
    const st = statuses[i.id] || "nouveau";
    return st !== "nouveau" && st !== "ecarte";
  }).length;
  const visitedOrDossier = all.filter((i) => ["visite_prevue", "visite", "dossier"].includes(statuses[i.id])).length;

  host.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Suivi des candidatures</h1>
        <p class="page-desc">Glisse-dépose une carte d'une colonne à l'autre pour faire avancer tes démarches.</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <a class="btn btn-subtle" href="/api/ics" download="chalon-logement-relances.ics">
          ${icon("calendar")}
          <span>Calendrier (.ics)</span>
        </a>
        <a class="btn btn-subtle" href="/api/export.csv" download="chalon-logement.csv">
          ${icon("download")}
          <span>Export CSV</span>
        </a>
        <a class="btn btn-subtle" href="/api/export" download="chalon-logement-export.json">
          ${icon("download")}
          <span>Backup JSON</span>
        </a>
      </div>
    </div>

    <div class="kpi-strip" style="margin-bottom:var(--space-4);">
      <div class="kpi-pill">
        <span class="kpi-label">Pistes actives</span>
        <strong class="kpi-val tabular">${activePipelineCount}</strong>
      </div>
      <div class="kpi-pill">
        <span class="kpi-label">Visites / Dossiers</span>
        <strong class="kpi-val tabular">${visitedOrDossier}</strong>
      </div>
      <div class="kpi-pill">
        <span class="kpi-label">Relances (7 j)</span>
        <strong class="kpi-val tabular">${upcoming.length}</strong>
      </div>
      <div class="kpi-pill">
        <span class="kpi-label">Favoris</span>
        <strong class="kpi-val tabular">${store.userState.favorites.length}</strong>
      </div>
    </div>

    <div class="followup-strip">
      <div class="followup-head">
        <strong>Relances urgentes et à venir (7 jours)</strong>
        <span class="badge badge-${upcoming.some((u) => u.overdue) ? "warn" : "neutral"}">${upcoming.length} échéance${upcoming.length > 1 ? "s" : ""}</span>
      </div>
      ${
        upcoming.length
          ? `<div class="followup-list">
              ${upcoming
                .map(
                  (u) => `
                <button type="button" class="followup-item${u.overdue ? " is-overdue" : ""}" data-open-id="${esc(u.id)}" style="text-align:left;">
                  <div style="min-width:0;">
                    <div style="font-weight:650;font-size:var(--text-sm);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(u.listing?.title || u.id)}</div>
                    <div style="font-size:var(--text-xs);color:var(--ink-secondary);">${esc(u.listing?.neighborhood || "")}</div>
                  </div>
                  <span class="badge badge-${u.overdue ? "warn" : u.today ? "accent" : "info"}">${u.overdue ? "En retard" : u.today ? "Aujourd'hui" : esc(u.date)}</span>
                </button>
              `
                )
                .join("")}
            </div>`
          : `<p style="margin:0;font-size:var(--text-sm);color:var(--ink-muted);">Aucune relance prévue cette semaine. Ajoute une date de relance dans la fiche d'une annonce.</p>`
      }
    </div>

    <div class="kanban">
      ${trackedCols
        .map((col) => {
          const cards = all.filter((item) => (statuses[item.id] || "nouveau") === col.id);
          return `
            <div class="kanban-col" data-kanban-col="${esc(col.id)}">
              <div class="kanban-col-head">
                <span>${esc(col.label)}</span>
                <span class="badge badge-${col.tone}">${cards.length}</span>
              </div>
              ${
                cards.length
                  ? cards
                      .map((item) => {
                        const fu = store.userState.follow_ups?.[item.id];
                        const rating = store.userState.ratings?.[item.id] || 0;
                        return `
                          <article class="kanban-card" draggable="true" data-drag-id="${esc(item.id)}" data-open-id="${esc(item.id)}">
                            <h3 class="kanban-card-title">${esc(item.title)}</h3>
                            <div class="kanban-card-meta">
                              <span class="tabular" style="font-weight:700;color:var(--ink-primary);">${esc(formatPrice(item.price))}</span>
                              <span>${esc(formatWalk(item.walk_min))}</span>
                              ${starsInline(rating)}
                              ${fu ? `<span class="badge badge-warn">${icon("calendar")}${esc(fu)}</span>` : ""}
                            </div>
                          </article>
                        `;
                      })
                      .join("")
                  : `<div class="kanban-empty">Déposer une annonce ici</div>`
              }
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

export function renderFavorites() {
  const host = document.getElementById("view-favorites");
  if (!host) return;

  const all = getAllListings();
  const byId = new Map(all.map((i) => [i.id, i]));
  const favItems = store.userState.favorites.map((id) => byId.get(id)).filter(Boolean);

  const minPrice = favItems.length ? Math.min(...favItems.map((i) => i.price ?? Infinity)) : Infinity;
  const minWalk = favItems.length ? Math.min(...favItems.map((i) => i.walk_min ?? Infinity)) : Infinity;
  const minPpm = favItems.length ? Math.min(...favItems.map((i) => pricePerSqm(i) ?? Infinity)) : Infinity;
  const maxScore = favItems.length ? Math.max(...favItems.map((i) => computeMatchScore(i, store.userState).score)) : -1;

  host.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Favoris et comparatif</h1>
        <p class="page-desc">Les meilleures valeurs (loyer, €/m², marche, score) sont mises en avant automatiquement.</p>
      </div>
      <div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;">
        <a class="btn btn-subtle" href="/api/export.csv" download="chalon-logement.csv">
          ${icon("download")}
          <span>Export CSV</span>
        </a>
        <button type="button" class="btn btn-subtle" id="btn-print-favs" ${favItems.length ? "" : "disabled"}>
          ${icon("printer")}
          <span>Imprimer ma sélection</span>
        </button>
      </div>
    </div>

    ${
      favItems.length === 0
        ? `
      <div class="empty-state">
        ${icon("heart")}
        <h3>Aucun favori pour l'instant</h3>
        <p>Clique sur le cœur d'une annonce dans Explorer pour la retrouver ici et comparer tes meilleures pistes.</p>
      </div>
    `
        : `
      <div class="compare-wrap">
        <table class="compare-table">
          <thead>
            <tr>
              <th>Logement</th>
              <th>Score</th>
              <th>Note</th>
              <th>Loyer</th>
              <th>Surface</th>
              <th>€/m²</th>
              <th>Marche</th>
              <th>Meublé</th>
              <th>Fibre / DPE</th>
              <th>Dossier</th>
              <th>Statut</th>
              <th>Notes</th>
              <th class="no-print"></th>
            </tr>
          </thead>
          <tbody>
            ${favItems
              .map((item) => {
                const status = store.userState.statuses[item.id] || "nouveau";
                const statusInfo = STATUS_MAP[status] || STATUS_MAP.nouveau;
                const checkedCount = (store.userState.checklists?.[item.id] || []).length;
                const note = store.userState.notes?.[item.id] || "";
                const rating = store.userState.ratings?.[item.id] || 0;
                const fb = fiberBadge(item, store.userState);
                const dpe = dpeBadge(item);
                const ppmVal = pricePerSqm(item);
                const match = computeMatchScore(item, store.userState);
                const bestPrice = favItems.length > 1 && item.price != null && item.price === minPrice;
                const bestWalk = favItems.length > 1 && item.walk_min != null && item.walk_min === minWalk;
                const bestPpm = favItems.length > 1 && ppmVal != null && ppmVal === minPpm;
                const bestScore = favItems.length > 1 && match.score === maxScore;

                return `
                  <tr>
                    <td style="min-width:200px;">
                      <button type="button" class="table-title-btn" data-open-id="${esc(item.id)}">${esc(item.title)}</button>
                      <div style="font-size:var(--text-xs);color:var(--ink-muted);">${esc(item.neighborhood || "Chalon-sur-Saône")} · ${esc(item.source || "")}</div>
                    </td>
                    <td class="${bestScore ? "best-cell" : ""}"><span class="badge badge-${match.tone} tabular">${match.score}/100</span></td>
                    <td style="white-space:nowrap;">${rating ? starsInline(rating) : "—"}</td>
                    <td class="tabular${bestPrice ? " best-cell" : ""}" style="font-weight:750;white-space:nowrap;">${esc(formatPrice(item.price))}</td>
                    <td class="tabular" style="white-space:nowrap;">${esc(formatSurface(item.surface))}</td>
                    <td class="tabular${bestPpm ? " best-cell" : ""}" style="white-space:nowrap;">${esc(formatPpm(item) || "—")}</td>
                    <td class="${bestWalk ? " best-cell" : ""}" style="white-space:nowrap;"><span class="badge badge-${walkBadgeTone(item.walk_min)}">${esc(formatWalk(item.walk_min))}</span></td>
                    <td>${item.furnished === true ? "Oui" : item.furnished === false ? "Non" : "—"}</td>
                    <td><div style="display:flex;gap:4px;flex-wrap:wrap;">${dpe}${fb || (!dpe ? `<span style="color:var(--ink-muted);font-size:var(--text-xs);">—</span>` : "")}</div></td>
                    <td class="tabular">${checkedCount}/${CHECKLIST_ITEMS.length}</td>
                    <td><span class="badge badge-${statusInfo.tone}">${esc(statusInfo.label)}</span></td>
                    <td style="max-width:210px;font-size:var(--text-xs);color:var(--ink-secondary);">${esc(note || "—")}</td>
                    <td class="no-print">
                      <button type="button" class="btn btn-ghost btn-icon btn-sm" data-fav-id="${esc(item.id)}" aria-label="Retirer des favoris">
                        ${icon("x")}
                      </button>
                    </td>
                  </tr>
                `;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    `
    }
  `;
}

function buildPriceHistogram(listings) {
  const buckets = [
    { label: "< 450 €", min: 0, max: 449, count: 0 },
    { label: "450–550 €", min: 450, max: 550, count: 0 },
    { label: "551–650 €", min: 551, max: 650, count: 0 },
    { label: "651–800 €", min: 651, max: 800, count: 0 },
    { label: "> 800 €", min: 801, max: Infinity, count: 0 },
  ];
  for (const item of listings) {
    if (item.stale || item.price == null) continue;
    const b = buckets.find((x) => item.price >= x.min && item.price <= x.max);
    if (b) b.count += 1;
  }
  const maxCount = Math.max(1, ...buckets.map((b) => b.count));
  return `
    <div class="histogram">
      ${buckets
        .map(
          (b) => `
        <div class="hist-row">
          <span class="hist-label">${b.label}</span>
          <div class="hist-track">
            <div class="hist-bar" style="width:${Math.round((b.count / maxCount) * 100)}%;"></div>
          </div>
          <span class="hist-count tabular">${b.count}</span>
        </div>
      `
        )
        .join("")}
    </div>
  `;
}

export function renderSources() {
  const host = document.getElementById("view-sources");
  if (!host) return;

  const statusMap = store.listingsData.source_status || {};
  const entries = Object.entries(statusMap);
  const portals = store.listingsData.sources || [];
  const all = getAllListings().filter((i) => !i.stale);

  host.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Sources, sauvegarde et marché</h1>
        <p class="page-desc">État des sources agrégées, répartition des loyers et import/export de tes données.</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-primary" id="btn-refresh-sources">
          ${icon("refresh")}
          <span>Actualiser</span>
        </button>
        <a class="btn btn-subtle" href="/api/export.csv" download="chalon-logement.csv">
          ${icon("download")}
          <span>Export CSV</span>
        </a>
        <a class="btn btn-subtle" href="/api/export" download="chalon-logement-export.json">
          ${icon("download")}
          <span>Sauvegarde JSON</span>
        </a>
        <label class="btn btn-subtle" style="cursor:pointer;">
          ${icon("upload")}
          <span>Importer JSON</span>
          <input type="file" id="input-import-json" accept="application/json,.json" hidden>
        </label>
      </div>
    </div>

    <div class="sources-grid">
      ${
        entries.length
          ? entries
              .map(([name, info]) => {
                const st = info?.status || "unknown";
                const tone = st === "ok" ? "ok" : st === "partial" ? "warn" : "danger";
                const label = st === "ok" ? "OK" : st === "partial" ? "Partiel" : "Erreur";
                return `
                  <div class="source-card">
                    <div class="source-card-top">
                      <span class="source-name">${esc(name)}</span>
                      <span class="badge badge-${tone}">${label}</span>
                    </div>
                    <div class="source-meta tabular">${info?.count ?? 0} annonce${(info?.count ?? 0) > 1 ? "s" : ""} relevée${(info?.count ?? 0) > 1 ? "s" : ""}</div>
                    ${info?.error ? `<div style="font-size:var(--text-xs);color:var(--warn-ink);">${esc(info.error)}</div>` : ""}
                  </div>
                `;
              })
              .join("")
          : `<div class="source-card"><span class="source-meta">Aucun rapport d'actualisation disponible.</span></div>`
      }
    </div>

    <div class="panel" style="margin-bottom:var(--space-5);">
      <h2>Répartition des loyers actifs (${all.length} annonces)</h2>
      <p class="muted">Vue rapide du marché chalonnais par tranche de loyer mensuel.</p>
      ${buildPriceHistogram(all)}
    </div>

    <div class="panel" style="margin-bottom:var(--space-5);">
      <h2>Quartiers les plus actifs</h2>
      <p class="muted">Clique sur un quartier pour filtrer directement dans Explorer.</p>
      <div class="neighborhood-grid">
        ${computeNeighborhoodStats(all)
          .map(
            (n) => `
          <button type="button" class="neighborhood-card" data-jump-neighborhood="${esc(n.name)}">
            <div class="neighborhood-name">${esc(n.name)}</div>
            <div class="neighborhood-meta tabular">
              <span>${n.count} annonce${n.count > 1 ? "s" : ""}</span>
              ${n.avgPrice ? `<span>moy. ${esc(formatPrice(n.avgPrice))}</span>` : ""}
              ${n.avgWalk ? `<span>~${n.avgWalk} min</span>` : ""}
            </div>
          </button>
        `
          )
          .join("")}
      </div>
    </div>

    <div class="panel" style="margin-bottom:var(--space-5);">
      <h2>Raccourcis de recherche manuelle</h2>
      <p class="muted">Leboncoin, SeLoger, PAP et l'OPAC ne sont pas importés automatiquement : ouvre-les en un clic puis ajoute tes trouvailles avec le bouton Ajouter.</p>
      <div class="portal-links">
        ${portals
          .map((p) => {
            const href = safeUrl(p.url);
            if (!href) return "";
            return `<a class="btn btn-subtle btn-sm" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(p.name)}${icon("external")}</a>`;
          })
          .join("")}
      </div>
    </div>
  `;
}

export function renderDrawer() {
  const drawer = document.getElementById("detail-drawer");
  const backdrop = document.getElementById("drawer-backdrop");
  if (!drawer || !backdrop) return;

  const item = store.selectedId ? getAllListings().find((i) => i.id === store.selectedId) : null;
  if (!item) {
    drawer.hidden = true;
    backdrop.hidden = true;
    return;
  }

  const fav = store.userState.favorites.includes(item.id);
  const status = store.userState.statuses[item.id] || "nouveau";
  const rating = store.userState.ratings?.[item.id] || 0;
  const note = store.userState.notes[item.id] || "";
  const address = store.userState.addresses[item.id] || "";
  const coord = store.userState.coords[item.id] || null;
  const fiberCheck = store.userState.fiber_checks[item.id] || null;
  const checkedList = new Set(store.userState.checklists[item.id] || []);
  const followUp = store.userState.follow_ups[item.id] || "";
  const history = store.userState.history[item.id] || [];
  const arcepUrl = arcepMapUrl(coord);
  const walkMapsUrl = directionsUrl(item, store.userState);
  const photos = getListingPhotos(item);
  const photoIdx = Math.max(0, Math.min(photos.length - 1, store.drawerPhotoIdx || 0));
  const currentPhoto = photos[photoIdx] || "";
  const listingUrl = safeUrl(item.url);
  const match = computeMatchScore(item, store.userState);
  const dpe = dpeBadge(item);
  const features = Array.isArray(item.features) ? item.features.filter(Boolean) : [];
  const sourceLinks = Array.isArray(item.source_links)
    ? item.source_links.filter((sl) => safeUrl(sl?.url))
    : [];
  const templateKind = store.contactTemplate || "initial";
  const templateText = buildContactTemplate(item, templateKind);
  const tags = store.userState.tags?.[item.id] || [];
  const budget = estimateRealBudget(item);
  const duplicates = findPotentialDuplicates(item, getAllListings());

  const navIds = store.lastFilteredIds || [];
  const curNavIdx = navIds.indexOf(item.id);
  const hasPrev = curNavIdx > 0;
  const hasNext = curNavIdx >= 0 && curNavIdx < navIds.length - 1;

  drawer.hidden = false;
  backdrop.hidden = false;

  drawer.innerHTML = `
    <div class="drawer-head">
      <div style="min-width:0;">
        <h2 class="drawer-title" id="drawer-title">${esc(item.title)}</h2>
        <div style="font-size:var(--text-xs);color:var(--ink-muted);margin-top:4px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
          <span>${esc(item.neighborhood || "Chalon-sur-Saône")} · ${esc(item.source || "Source inconnue")}</span>
          ${dpe}
          <span class="badge badge-${match.tone}">${icon("spark")}Score ${match.score}/100</span>
        </div>
      </div>
      <div style="display:flex;gap:4px;flex-shrink:0;align-items:center;">
        ${
          navIds.length > 1
            ? `
          <button type="button" class="btn btn-ghost btn-icon btn-sm" id="btn-drawer-prev" title="Annonce précédente (K)" aria-label="Annonce précédente" ${hasPrev ? "" : "disabled"}>${icon("chevronLeft")}</button>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" id="btn-drawer-next" title="Annonce suivante (J)" aria-label="Annonce suivante" ${hasNext ? "" : "disabled"}>${icon("chevronRight")}</button>
        `
            : ""
        }
        <button type="button" class="fav-btn${fav ? " is-fav" : ""}" data-fav-id="${esc(item.id)}" aria-label="${fav ? "Retirer des favoris" : "Ajouter aux favoris"}">
          ${icon(fav ? "heartFilled" : "heart")}
        </button>
        <button type="button" class="btn btn-ghost btn-icon" id="btn-close-drawer" aria-label="Fermer la fiche">
          ${icon("x")}
        </button>
      </div>
    </div>

    <div class="drawer-body">
      ${
        currentPhoto
          ? `
        <div class="drawer-gallery">
          <div class="drawer-photo-wrap">
            <img class="drawer-photo" src="${esc(currentPhoto)}" alt="${esc(item.title)}" referrerpolicy="no-referrer" id="btn-open-lightbox" style="cursor:zoom-in;" title="Cliquer pour agrandir">
            <button type="button" class="gallery-expand" id="btn-open-lightbox-icon" aria-label="Agrandir la photo" title="Plein écran">${icon("maximize")}</button>
            ${
              photos.length > 1
                ? `
              <button type="button" class="gallery-nav gallery-prev" data-photo-step="-1" aria-label="Photo précédente">${icon("chevronLeft")}</button>
              <button type="button" class="gallery-nav gallery-next" data-photo-step="1" aria-label="Photo suivante">${icon("chevronRight")}</button>
              <span class="gallery-counter tabular">${photoIdx + 1} / ${photos.length}</span>
            `
                : ""
            }
          </div>
          ${
            photos.length > 1
              ? `
            <div class="gallery-thumbs">
              ${photos
                .slice(0, 10)
                .map(
                  (url, i) => `
                <button type="button" class="gallery-thumb${i === photoIdx ? " is-active" : ""}" data-photo-idx="${i}" aria-label="Photo ${i + 1}">
                  <img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">
                </button>
              `
                )
                .join("")}
            </div>
          `
              : ""
          }
        </div>
      `
          : ""
      }

      <div class="stat-row">
        <div class="stat-box">
          <div class="stat-label">Loyer</div>
          <div class="stat-value">${esc(formatPrice(item.price))}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">Surface</div>
          <div class="stat-value">${esc(formatSurface(item.surface))}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">€/m²</div>
          <div class="stat-value">${esc(formatPpm(item) || "—")}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">Packinox</div>
          <div class="stat-value">${esc(item.walk_min != null ? `${Math.round(item.walk_min)} min` : "NC")}</div>
        </div>
      </div>

      ${
        match.reasons.length
          ? `<div class="score-reasons">${match.reasons.map((r) => `<span class="badge badge-neutral">${esc(r)}</span>`).join("")}</div>`
          : ""
      }

      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;">
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <select id="drawer-status" class="select-ctrl" data-status-id="${esc(item.id)}" style="height:36px;font-weight:600;">
            ${statusOptionsHtml(status)}
          </select>
          ${listingUrl ? `<a class="btn btn-primary" href="${esc(listingUrl)}" target="_blank" rel="noopener noreferrer">Ouvrir l'annonce ${icon("external")}</a>` : ""}
          ${listingUrl ? `<button type="button" class="btn btn-subtle btn-icon btn-sm" id="btn-copy-url" data-copy-url="${esc(listingUrl)}" title="Copier le lien de l'annonce" aria-label="Copier le lien">${icon("link")}</button>` : ""}
          <a class="btn btn-subtle btn-sm" href="${esc(walkMapsUrl)}" target="_blank" rel="noopener noreferrer" title="Itinéraire à pied vers Alfa Laval Packinox">${icon("navigation")} Itinéraire</a>
          ${item.manual ? `<button type="button" class="btn btn-subtle btn-sm" id="btn-edit-manual" data-edit-id="${esc(item.id)}">${icon("edit")} Modifier</button>` : ""}
          ${item.manual ? `<button type="button" class="btn btn-danger btn-sm" id="btn-delete-manual" data-delete-id="${esc(item.id)}">${icon("trash")} Supprimer</button>` : ""}
        </div>
        ${renderStarPicker(item.id, rating)}
      </div>

      ${
        features.length
          ? `<div style="display:flex;flex-wrap:wrap;gap:6px;">${features.map((ft) => `<span class="badge badge-neutral">${esc(ft)}</span>`).join("")}</div>`
          : ""
      }

      ${item.description ? `<p style="margin:0;font-size:var(--text-sm);color:var(--ink-secondary);line-height:1.55;">${esc(item.description)}</p>` : ""}

      ${
        sourceLinks.length > 1
          ? `
        <section class="drawer-section">
          <h3 class="drawer-section-title">Liens multi-portails (${sourceLinks.length})</h3>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            ${sourceLinks
              .map(
                (sl) => `<a class="btn btn-subtle btn-sm" href="${esc(safeUrl(sl.url))}" target="_blank" rel="noopener noreferrer">${esc(sl.source || "Annonce")}${icon("external")}</a>`
              )
              .join("")}
          </div>
        </section>
      `
          : ""
      }

      ${
        duplicates.length
          ? `
        <section class="duplicate-banner">
          <strong>Doublon potentiel détecté (${duplicates.length})</strong>
          <div style="font-size:var(--text-xs);color:var(--ink-secondary);margin-top:2px;">Annonce similaire par prix/surface sur une autre agence :</div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
            ${duplicates
              .slice(0, 3)
              .map(
                (d) => `<button type="button" class="btn btn-subtle btn-sm" data-open-id="${esc(d.id)}">${esc(d.source || "Autre")} · ${esc(formatPrice(d.price))} (${esc(formatSurface(d.surface))})</button>`
              )
              .join("")}
          </div>
        </section>
      `
          : ""
      }

      ${
        budget
          ? `
        <section class="drawer-section">
          <h3 class="drawer-section-title">${icon("calculator")} Coût réel estimé & frais d'entrée</h3>
          <div class="budget-calc-grid">
            <div class="budget-calc-box">
              <div class="stat-label">Coût mensuel réel estimé</div>
              <div class="stat-value tabular" style="color:var(--accent);">${esc(formatPrice(budget.monthlyTotal))}/mois</div>
              <div class="budget-calc-sub tabular">Loyer ${budget.rent} € + Énergie ~${budget.energy} € + Fibre ${budget.internet} € + Assur. ${budget.insurance} €</div>
            </div>
            <div class="budget-calc-box">
              <div class="stat-label">Budget à prévoir à l'entrée</div>
              <div class="stat-value tabular">${esc(formatPrice(budget.moveInTotal))}</div>
              <div class="budget-calc-sub tabular">1er mois ${budget.rent} € + Caution (${budget.depositMonths} mois) ${budget.deposit} €${budget.agencyFee ? ` + Hon. ALUR ~${budget.agencyFee} €` : ""}</div>
            </div>
          </div>
        </section>
      `
          : ""
      }

      <section class="drawer-section">
        <h3 class="drawer-section-title">${icon("tag")} Tags personnalisés</h3>
        <div class="tags-wrap">
          ${
            tags.length
              ? tags
                  .map(
                    (t) => `<span class="tag-chip">${esc(t)}<button type="button" data-remove-tag="${esc(t)}" aria-label="Retirer ${esc(t)}">×</button></span>`
                  )
                  .join("")
              : `<span style="font-size:var(--text-xs);color:var(--ink-muted);">Aucun tag.</span>`
          }
        </div>
        <div style="display:flex;gap:6px;">
          <input type="text" id="drawer-tag-input" class="input-ctrl" style="flex:1;height:34px;" placeholder="Ajouter un tag personnalisé…">
          <button type="button" class="btn btn-subtle btn-sm" id="btn-add-tag" style="height:34px;">Ajouter</button>
        </div>
        <div class="suggested-tags">
          ${SUGGESTED_TAGS.filter((st) => !tags.includes(st))
            .map((st) => `<button type="button" class="tag-suggest" data-add-tag="${esc(st)}">+ ${esc(st)}</button>`)
            .join("")}
        </div>
      </section>

      <section class="drawer-section">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <h3 class="drawer-section-title">${icon("message")} Message de contact prêt à copier</h3>
          <div class="segmented" role="group" aria-label="Modèle de message">
            <button type="button" class="${templateKind === "initial" ? "is-active" : ""}" data-template-kind="initial">1er contact</button>
            <button type="button" class="${templateKind === "visit" ? "is-active" : ""}" data-template-kind="visit">Visite</button>
            <button type="button" class="${templateKind === "followup" ? "is-active" : ""}" data-template-kind="followup">Relance</button>
          </div>
        </div>
        <textarea id="drawer-template-text" class="textarea-ctrl" style="min-height:110px;font-size:var(--text-xs);" readonly>${esc(templateText)}</textarea>
        <div style="display:flex;gap:8px;align-items:center;">
          <button type="button" class="btn btn-subtle btn-sm" id="btn-copy-template">${icon("copy")} Copier le message</button>
          <span style="font-size:var(--text-xs);color:var(--ink-muted);">Adapté au profil Alfa Laval Packinox</span>
        </div>
      </section>

      <section class="drawer-section">
        <h3 class="drawer-section-title">Adresse et fibre ARCEP</h3>
        <div style="display:flex;gap:8px;">
          <input type="text" id="drawer-address-input" class="input-ctrl" style="flex:1;" value="${esc(address)}" placeholder="Ex. 12 rue de la République, Chalon-sur-Saône">
          <button type="button" class="btn btn-subtle" id="btn-geocode">Localiser</button>
        </div>
        <div id="geocode-feedback" style="font-size:var(--text-xs);color:var(--ink-secondary);">
          ${
            coord
              ? coord.exact
                ? `Adresse exacte géolocalisée : ${esc(coord.label || address)}`
                : `Position approximative : ${esc(coord.label || address)} — renseigne le numéro pour centrer la carte ARCEP.`
              : `Déclaration de l'annonce : ${item.fiber === "confirmed" ? "Fibre annoncée" : "Non précisée"}.`
          }
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          ${
            arcepUrl
              ? `<a class="btn btn-subtle btn-sm" href="${esc(arcepUrl)}" target="_blank" rel="noopener noreferrer">${icon("wifi")} Ouvrir la carte ARCEP ${icon("external")}</a>`
              : `<span class="badge badge-neutral">ARCEP centrée disponible après numéro exact</span>`
          }
          <select id="drawer-arcep-status" class="select-ctrl" style="height:32px;font-size:var(--text-xs);">
            <option value="">État ARCEP non renseigné</option>
            ${ARCEP_STATES.map((s) => `<option value="${esc(s.id)}"${fiberCheck?.status === s.id ? " selected" : ""}>${esc(s.label)}</option>`).join("")}
          </select>
        </div>
        ${fiberCheck?.checked_at ? `<div style="font-size:var(--text-xs);color:var(--ink-muted);">Dernière vérification ARCEP : ${esc(fiberCheck.checked_at)}</div>` : ""}
      </section>

      <section class="drawer-section">
        <h3 class="drawer-section-title">Date de relance</h3>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <input type="date" id="drawer-followup" class="input-ctrl" value="${esc(followUp)}">
          <button type="button" class="btn btn-subtle btn-sm" data-quick-followup="1">Demain</button>
          <button type="button" class="btn btn-subtle btn-sm" data-quick-followup="3">+3 j</button>
          <button type="button" class="btn btn-subtle btn-sm" data-quick-followup="7">+1 sem</button>
          ${followUp ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-clear-followup">Effacer</button>` : ""}
        </div>
      </section>

      <section class="drawer-section">
        <h3 class="drawer-section-title">Préparation du dossier (${checkedList.size}/${CHECKLIST_ITEMS.length})</h3>
        <div class="checklist">
          ${CHECKLIST_ITEMS.map(
            (c) => `
            <label class="check-item">
              <input type="checkbox" data-check-item="${esc(c.id)}"${checkedList.has(c.id) ? " checked" : ""}>
              <span>${esc(c.label)}</span>
            </label>
          `
          ).join("")}
        </div>
      </section>

      <section class="drawer-section">
        <h3 class="drawer-section-title">Notes privées</h3>
        <textarea id="drawer-notes" class="textarea-ctrl" placeholder="Contact agence, défauts repérés, questions pour la visite…">${esc(note)}</textarea>
        <div id="notes-status" style="font-size:var(--text-xs);color:var(--ink-muted);">Sauvegarde automatique</div>
      </section>

      <section class="drawer-section">
        <h3 class="drawer-section-title">Historique d'activité</h3>
        <div style="display:flex;gap:8px;">
          <input type="text" id="drawer-history-input" class="input-ctrl" style="flex:1;height:34px;" placeholder="Ex. Appelé l'agence, visite mardi 18h…">
          <button type="button" class="btn btn-subtle btn-sm" id="btn-add-history" style="height:34px;">Ajouter</button>
        </div>
        ${
          history.length
            ? `
          <div class="history-list">
            ${[...history]
              .reverse()
              .slice(0, 10)
              .map(
                (ev) => `
              <div class="history-item">
                <span>${esc(ev.text)}</span>
                <span class="tabular" style="color:var(--ink-muted);white-space:nowrap;">${esc(String(ev.at || "").slice(0, 10))}</span>
              </div>
            `
              )
              .join("")}
          </div>
        `
            : `<div style="font-size:var(--text-xs);color:var(--ink-muted);">Aucun événement enregistré.</div>`
        }
      </section>
    </div>
  `;
}

export function renderManualModal(existing = null) {
  const modal = document.getElementById("manual-modal");
  if (!modal) return;
  const isEdit = Boolean(existing);
  const furn = existing?.furnished === true ? "true" : existing?.furnished === false ? "false" : "";
  const fiber = existing?.fiber === "confirmed" ? "confirmed" : "unknown";
  const typeVal = existing?.type || "T2";

  modal.innerHTML = `
    <div class="modal-head">
      <h2 id="manual-modal-title">${isEdit ? "Modifier l'annonce manuelle" : "Ajouter une annonce manuellement"}</h2>
      <button type="button" class="btn btn-ghost btn-icon" data-close-modal aria-label="Fermer">${icon("x")}</button>
    </div>
    <form id="manual-form" class="form-grid" data-edit-id="${esc(existing?.id || "")}">
      <div class="field form-span-2">
        <label for="m-title">Titre *</label>
        <input id="m-title" name="title" type="text" class="input-ctrl" required value="${esc(existing?.title || "")}" placeholder="Ex. T2 lumineux proche gare / Saint-Cosme">
      </div>
      <div class="field form-span-2">
        <label for="m-url">Lien de l'annonce</label>
        <input id="m-url" name="url" type="url" class="input-ctrl" value="${esc(existing?.url || "")}" placeholder="https://www.leboncoin.fr/...">
      </div>
      <div class="field">
        <label for="m-price">Loyer mensuel (€)</label>
        <input id="m-price" name="price" type="number" min="0" class="input-ctrl tabular" value="${esc(existing?.price ?? "")}" placeholder="550">
      </div>
      <div class="field">
        <label for="m-surface">Surface (m²)</label>
        <input id="m-surface" name="surface" type="number" min="0" step="0.5" class="input-ctrl tabular" value="${esc(existing?.surface ?? "")}" placeholder="38">
      </div>
      <div class="field">
        <label for="m-type">Type</label>
        <select id="m-type" name="type" class="select-ctrl">
          ${["Studio", "T1", "T2", "T3", "T4", "Autre"].map((t) => `<option value="${t}"${typeVal === t ? " selected" : ""}>${t}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label for="m-walk">Temps à pied Packinox (min)</label>
        <input id="m-walk" name="walk_min" type="number" min="1" class="input-ctrl tabular" value="${esc(existing?.walk_min ?? "")}" placeholder="22">
      </div>
      <div class="field">
        <label for="m-neighborhood">Quartier</label>
        <input id="m-neighborhood" name="neighborhood" type="text" class="input-ctrl" value="${esc(existing?.neighborhood || "")}" placeholder="Saint-Cosme, Gare…">
      </div>
      <div class="field">
        <label for="m-source">Source</label>
        <input id="m-source" name="source" type="text" class="input-ctrl" value="${esc(existing?.source || "")}" placeholder="Leboncoin, PAP…">
      </div>
      <div class="field">
        <label for="m-furnished">Meublé</label>
        <select id="m-furnished" name="furnished" class="select-ctrl">
          <option value=""${furn === "" ? " selected" : ""}>Non précisé</option>
          <option value="true"${furn === "true" ? " selected" : ""}>Oui</option>
          <option value="false"${furn === "false" ? " selected" : ""}>Non</option>
        </select>
      </div>
      <div class="field">
        <label for="m-fiber">Fibre</label>
        <select id="m-fiber" name="fiber" class="select-ctrl">
          <option value="unknown"${fiber === "unknown" ? " selected" : ""}>Non précisée</option>
          <option value="confirmed"${fiber === "confirmed" ? " selected" : ""}>Confirmée</option>
        </select>
      </div>
      <div class="field form-span-2">
        <label for="m-desc">Notes / description</label>
        <textarea id="m-desc" name="description" class="textarea-ctrl" placeholder="Détails utiles repérés sur l'annonce…">${esc(existing?.description || "")}</textarea>
      </div>
      <div class="form-span-2 modal-actions">
        <button type="button" class="btn btn-subtle" data-close-modal>Annuler</button>
        <button type="submit" class="btn btn-primary">${isEdit ? "Enregistrer les modifications" : "Ajouter à ma liste"}</button>
      </div>
    </form>
  `;
}

export function renderShortcutsModal() {
  const modal = document.getElementById("shortcuts-modal");
  if (!modal) return;
  modal.innerHTML = `
    <div class="modal-head">
      <h2 id="shortcuts-title">Raccourcis clavier</h2>
      <button type="button" class="btn btn-ghost btn-icon" data-close-modal aria-label="Fermer">${icon("x")}</button>
    </div>
    <div class="kbd-list">
      <div class="kbd-row"><span>Rechercher</span><kbd>/</kbd></div>
      <div class="kbd-row"><span>Onglets Explorer / Suivi / Favoris / Sources</span><span><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd></span></div>
      <div class="kbd-row"><span>Annonce suivante / précédente (fiche ouverte)</span><span><kbd>J</kbd> <kbd>K</kbd></span></div>
      <div class="kbd-row"><span>Ajouter / retirer des favoris (fiche ouverte)</span><kbd>F</kbd></div>
      <div class="kbd-row"><span>Réinitialiser les filtres</span><kbd>R</kbd></div>
      <div class="kbd-row"><span>Fermer la fiche ou fenêtre</span><kbd>Échap</kbd></div>
      <div class="kbd-row"><span>Afficher ce guide</span><kbd>?</kbd></div>
    </div>
  `;
}

export function renderCompareModal() {
  const modal = document.getElementById("compare-modal");
  if (!modal) return;
  const all = getAllListings();
  const byId = new Map(all.map((i) => [i.id, i]));
  const items = store.bulkIds.map((id) => byId.get(id)).filter(Boolean).slice(0, 4);
  if (!items.length) {
    modal.innerHTML = "";
    return;
  }
  const minPrice = Math.min(...items.map((i) => i.price ?? Infinity));
  const minWalk = Math.min(...items.map((i) => i.walk_min ?? Infinity));
  const maxScore = Math.max(...items.map((i) => computeMatchScore(i, store.userState).score));

  modal.innerHTML = `
    <div class="modal-head">
      <h2 id="compare-modal-title">Comparateur rapide (${items.length} annonces)</h2>
      <button type="button" class="btn btn-ghost btn-icon" data-close-modal aria-label="Fermer">${icon("x")}</button>
    </div>
    <div class="compare-cards-grid">
      ${items
        .map((item) => {
          const match = computeMatchScore(item, store.userState);
          const budget = estimateRealBudget(item);
          const photo = getListingPhotos(item)[0] || "";
          return `
            <div class="compare-col-card">
              ${photo ? `<img class="compare-col-photo" src="${esc(photo)}" alt="${esc(item.title)}" referrerpolicy="no-referrer">` : `<div class="compare-col-photo card-placeholder">${icon("home")}</div>`}
              <div class="compare-col-title">${esc(item.title)}</div>
              <div class="compare-col-row${match.score === maxScore ? " is-best" : ""}"><span>Score Packinox</span><strong class="tabular">${match.score}/100</strong></div>
              <div class="compare-col-row${item.price === minPrice ? " is-best" : ""}"><span>Loyer</span><strong class="tabular">${esc(formatPrice(item.price))}</strong></div>
              <div class="compare-col-row"><span>Coût mensuel réel</span><strong class="tabular">${budget ? esc(formatPrice(budget.monthlyTotal)) : "—"}</strong></div>
              <div class="compare-col-row"><span>Surface / €/m²</span><strong class="tabular">${esc(formatSurface(item.surface))} · ${esc(formatPpm(item) || "—")}</strong></div>
              <div class="compare-col-row${item.walk_min === minWalk ? " is-best" : ""}"><span>Marche Packinox</span><strong>${esc(formatWalk(item.walk_min))}</strong></div>
              <div class="compare-col-row"><span>Meublé</span><strong>${item.furnished === true ? "Oui" : item.furnished === false ? "Non" : "NC"}</strong></div>
              <div class="compare-col-row"><span>DPE</span><strong>${esc(normalizeDpe(item.dpe) || "NC")}</strong></div>
              <div class="compare-col-row"><span>Fibre</span><strong>${item.fiber === "confirmed" ? "Annoncée" : "NC"}</strong></div>
              <button type="button" class="btn btn-subtle btn-sm" style="width:100%;margin-top:8px;" data-open-id="${esc(item.id)}" data-close-modal="1">Ouvrir la fiche</button>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

export function renderLightbox() {
  const lb = document.getElementById("photo-lightbox");
  if (!lb) return;
  const item = store.selectedId ? getAllListings().find((i) => i.id === store.selectedId) : null;
  const photos = item ? getListingPhotos(item) : [];
  if (!store.lightboxOpen || !item || !photos.length) {
    lb.hidden = true;
    lb.innerHTML = "";
    return;
  }
  const idx = Math.max(0, Math.min(photos.length - 1, store.drawerPhotoIdx || 0));
  lb.hidden = false;
  lb.innerHTML = `
    <div class="lightbox-inner">
      <button type="button" class="lightbox-close" id="btn-close-lightbox" aria-label="Fermer">${icon("x")}</button>
      ${photos.length > 1 ? `<button type="button" class="lightbox-nav lightbox-prev" data-photo-step="-1" aria-label="Photo précédente">${icon("chevronLeft")}</button>` : ""}
      <img class="lightbox-img" src="${esc(photos[idx])}" alt="${esc(item.title)}" referrerpolicy="no-referrer">
      ${photos.length > 1 ? `<button type="button" class="lightbox-nav lightbox-next" data-photo-step="1" aria-label="Photo suivante">${icon("chevronRight")}</button>` : ""}
      <div class="lightbox-caption">${esc(item.title)} ${photos.length > 1 ? `(${idx + 1}/${photos.length})` : ""}</div>
    </div>
  `;
}

export function updateCounts() {
  const all = getAllListings();
  const byId = new Map(all.map((i) => [i.id, i]));
  const activeCount = all.filter((i) => !i.stale).length;
  const trackedCount = all.filter((i) => {
    const st = store.userState.statuses?.[i.id];
    return st && st !== "nouveau" && st !== "ecarte";
  }).length;
  const favCount = store.userState.favorites.length;
  const urgentFollowUps = getUpcomingFollowUps(store.userState.follow_ups, byId).filter((u) => u.overdue || u.today).length;

  const e = document.getElementById("count-explore");
  const p = document.getElementById("count-pipeline");
  const f = document.getElementById("count-favorites");
  const alertDot = document.getElementById("alert-pipeline");
  if (e) e.textContent = String(activeCount);
  if (p) p.textContent = String(trackedCount);
  if (f) f.textContent = String(favCount);
  if (alertDot) {
    alertDot.hidden = urgentFollowUps === 0;
    alertDot.title = `${urgentFollowUps} relance${urgentFollowUps > 1 ? "s" : ""} urgente${urgentFollowUps > 1 ? "s" : ""} ou du jour`;
  }
}
