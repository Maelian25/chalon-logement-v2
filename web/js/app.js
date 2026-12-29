import { hydrateIcons, icon } from "./icons.js";
import {
  renderCompareModal,
  renderDrawer,
  renderExplore,
  renderExploreResults,
  renderFavorites,
  renderLightbox,
  renderManualModal,
  renderPipeline,
  renderShortcutsModal,
  renderSources,
  updateCounts,
} from "./render.js";
import {
  apiFetch,
  appendHistory,
  applyFilterPreset,
  deleteFilterPreset,
  geocodeQuery,
  getAllListings,
  getListingById,
  importBackupState,
  loadInitialData,
  patchState,
  removeManualListing,
  resetFilters,
  saveFilterPreset,
  saveManualListing,
  setTheme,
  setViewMode,
  store,
  toast,
} from "./state.js";
import { STATUS_MAP, filterListings, getListingPhotos, isoDateOffset, writeFiltersToUrl } from "./utils.js";

let refreshTimer = null;
let notesTimer = null;
let draggingId = null;

function openDrawerFor(id) {
  if (store.selectedId !== id) {
    store.selectedId = id;
    store.drawerPhotoIdx = 0;
  }
  renderDrawer();
}

function stepDrawer(delta) {
  const ids = store.lastFilteredIds || [];
  if (!store.selectedId || ids.length < 2) return;
  const idx = ids.indexOf(store.selectedId);
  if (idx < 0) return;
  const nextIdx = idx + delta;
  if (nextIdx >= 0 && nextIdx < ids.length) {
    openDrawerFor(ids[nextIdx]);
  }
}

function renderActiveView() {
  updateCounts();
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    const active = btn.getAttribute("data-tab") === store.tab;
    btn.classList.toggle("is-active", active);
    if (active) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
  for (const name of ["explore", "pipeline", "favorites", "sources"]) {
    const sec = document.getElementById(`view-${name}`);
    if (!sec) continue;
    sec.hidden = name !== store.tab;
    sec.classList.toggle("is-active", name === store.tab);
  }
  if (store.tab === "explore") renderExplore();
  else if (store.tab === "pipeline") renderPipeline();
  else if (store.tab === "favorites") renderFavorites();
  else if (store.tab === "sources") renderSources();
  renderDrawer();
}

function updateThemeButton() {
  const btn = document.getElementById("btn-theme");
  if (!btn) return;
  btn.innerHTML = icon(store.theme === "dark" ? "sun" : "moon");
}

function switchTab(tab) {
  store.tab = tab;
  renderActiveView();
}

function openModal(id, existingListing = null) {
  const backdrop = document.getElementById("modal-backdrop");
  const modal = document.getElementById(id);
  if (!backdrop || !modal) return;
  if (id === "manual-modal") renderManualModal(existingListing);
  if (id === "shortcuts-modal") renderShortcutsModal();
  if (id === "compare-modal") renderCompareModal();
  backdrop.hidden = false;
  modal.hidden = false;
}

function closeModals() {
  const backdrop = document.getElementById("modal-backdrop");
  if (backdrop) backdrop.hidden = true;
  document.querySelectorAll(".modal").forEach((m) => (m.hidden = true));
}

async function toggleFavorite(id) {
  const set = new Set(store.userState.favorites);
  const adding = !set.has(id);
  if (adding) set.add(id);
  else set.delete(id);
  await patchState({ favorites: [...set] });
  toast(adding ? "Ajouté aux favoris" : "Retiré des favoris");
  renderActiveView();
}

async function changeStatus(id, status) {
  const label = STATUS_MAP[status]?.label || status;
  await patchState({ statuses: { [id]: status } });
  await appendHistory(id, `Statut → ${label}`);
  toast(`Statut : ${label}`);
  renderActiveView();
}

async function setRating(id, val) {
  const num = Number(val);
  await patchState({ ratings: { [id]: num > 0 ? num : null } });
  toast(num > 0 ? `Note : ${num}/5` : "Note effacée");
  renderActiveView();
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

function showRefreshBanner(job) {
  const banner = document.getElementById("refresh-banner");
  const msg = document.getElementById("refresh-message");
  const fill = document.getElementById("refresh-fill");
  const pct = document.getElementById("refresh-pct");
  if (!banner || !msg || !fill || !pct) return;
  const p = job.progress || {};
  const percent = Math.max(0, Math.min(100, Number(p.percent ?? 0)));
  banner.hidden = false;
  msg.textContent = p.message || "Actualisation en cours…";
  fill.style.width = `${percent}%`;
  pct.textContent = `${Math.round(percent)}%`;
}

function hideRefreshBanner() {
  const banner = document.getElementById("refresh-banner");
  if (banner) banner.hidden = true;
}

async function pollRefresh() {
  if (store.staticMode) return;
  try {
    const job = await apiFetch("./api/refresh/status");
    if (job.status === "running") {
      showRefreshBanner(job);
      refreshTimer = window.setTimeout(pollRefresh, 750);
    } else if (job.status === "completed") {
      hideRefreshBanner();
      const refreshBtn = document.getElementById("btn-refresh");
      if (refreshBtn) refreshBtn.disabled = false;
      await loadInitialData();
      renderActiveView();
      toast("Annonces actualisées !");
    } else if (job.status === "error") {
      hideRefreshBanner();
      const refreshBtn = document.getElementById("btn-refresh");
      if (refreshBtn) refreshBtn.disabled = false;
      toast(`Erreur d'actualisation : ${job.error || "inconnue"}`);
    } else {
      hideRefreshBanner();
    }
  } catch {
    hideRefreshBanner();
  }
}

async function triggerRefresh() {
  if (store.staticMode) {
    toast("Mode démo GitHub Pages : lance python3 server.py en local pour lancer le scraper.");
    return;
  }
  const btn = document.getElementById("btn-refresh");
  if (btn) btn.disabled = true;
  try {
    const job = await apiFetch("./api/refresh", { method: "POST", body: "{}" });
    showRefreshBanner(job);
    if (refreshTimer) window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(pollRefresh, 600);
  } catch (err) {
    if (btn) btn.disabled = false;
    toast(`Impossible de lancer l'actualisation : ${err.message}`);
  }
}

async function handleManualSubmit(form) {
  const fd = new FormData(form);
  const editId = form.getAttribute("data-edit-id") || "";
  const furnishedVal = fd.get("furnished");
  const payload = {
    title: String(fd.get("title") || "").trim(),
    url: String(fd.get("url") || "").trim(),
    price: fd.get("price") ? Number(fd.get("price")) : null,
    surface: fd.get("surface") ? Number(fd.get("surface")) : null,
    type: String(fd.get("type") || "Autre"),
    walk_min: fd.get("walk_min") ? Number(fd.get("walk_min")) : null,
    neighborhood: String(fd.get("neighborhood") || "").trim(),
    source: String(fd.get("source") || "").trim(),
    furnished: furnishedVal === "true" ? true : furnishedVal === "false" ? false : null,
    fiber: String(fd.get("fiber") || "unknown"),
    description: String(fd.get("description") || "").trim(),
  };
  try {
    const listing = await saveManualListing(payload, editId);
    closeModals();
    openDrawerFor(listing.id);
    toast(editId ? "Annonce modifiée" : "Annonce ajoutée");
    renderActiveView();
  } catch (err) {
    toast(err.message);
  }
}

async function addTagToSelected(rawTag) {
  if (!store.selectedId) return;
  const clean = String(rawTag || "").trim().slice(0, 32);
  if (!clean) return;
  const current = store.userState.tags?.[store.selectedId] || [];
  if (current.some((t) => t.toLowerCase() === clean.toLowerCase())) return;
  const next = [...current, clean].slice(0, 10);
  await patchState({ tags: { [store.selectedId]: next } });
  toast(`Tag « ${clean} » ajouté`);
  renderActiveView();
}

async function removeTagFromSelected(tag) {
  if (!store.selectedId) return;
  const current = store.userState.tags?.[store.selectedId] || [];
  const next = current.filter((t) => t !== tag);
  await patchState({ tags: { [store.selectedId]: next.length ? next : null } });
  toast(`Tag « ${tag} » retiré`);
  renderActiveView();
}

async function addCustomHistoryEntry() {
  if (!store.selectedId) return;
  const input = document.getElementById("drawer-history-input");
  const text = input?.value?.trim() || "";
  if (!text) return;
  await appendHistory(store.selectedId, text);
  if (input) input.value = "";
  toast("Événement ajouté");
  renderDrawer();
}

function downloadBlob(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildStaticExportCsv() {
  const all = getAllListings();
  const favSet = new Set(store.userState.favorites || []);
  const escCsv = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const rows = [
    ["ID", "Titre", "Type", "Loyer", "Surface", "Marche", "Quartier", "Source", "Favori", "Note", "Tags", "Statut", "URL"].join(";"),
    ...all.map((i) =>
      [
        i.id,
        i.title,
        i.type,
        i.price ?? "",
        i.surface ?? "",
        i.walk_min ?? "",
        i.neighborhood || "",
        i.source || "",
        favSet.has(i.id) ? "Oui" : "Non",
        store.userState.ratings?.[i.id] ?? "",
        (store.userState.tags?.[i.id] || []).join(", "),
        store.userState.statuses?.[i.id] || "nouveau",
        i.url || "",
      ]
        .map(escCsv)
        .join(";")
    ),
  ];
  return `\ufeff${rows.join("\r\n")}`;
}

function buildStaticIcs() {
  const byId = new Map(getAllListings().map((i) => [i.id, i]));
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Chalon Logement//FR"];
  for (const [id, iso] of Object.entries(store.userState.follow_ups || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
    const item = byId.get(id);
    const ymd = iso.replaceAll("-", "");
    lines.push("BEGIN:VEVENT", `UID:relance-${id}-${ymd}@chalon-logement`, `DTSTART;VALUE=DATE:${ymd}`, `SUMMARY:Relance logement : ${item?.title || id}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

function wireEvents() {
  document.getElementById("brand-home")?.addEventListener("click", () => switchTab("explore"));
  document.getElementById("btn-theme")?.addEventListener("click", () => {
    setTheme(store.theme === "dark" ? "light" : "dark");
    updateThemeButton();
  });
  document.getElementById("btn-refresh")?.addEventListener("click", triggerRefresh);
  document.getElementById("btn-open-manual")?.addEventListener("click", () => openModal("manual-modal"));
  document.getElementById("btn-shortcuts")?.addEventListener("click", () => openModal("shortcuts-modal"));
  document.getElementById("modal-backdrop")?.addEventListener("click", closeModals);
  document.getElementById("drawer-backdrop")?.addEventListener("click", () => {
    store.selectedId = null;
    renderDrawer();
  });

  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
  });

  // Global delegated clicks
  document.addEventListener("click", async (ev) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;

    if (store.staticMode) {
      const link = target.closest('a[href^="/api/"]');
      if (link) {
        const href = link.getAttribute("href");
        if (href === "/api/export") {
          ev.preventDefault();
          downloadBlob("chalon-logement-export.json", JSON.stringify({ exported_at: new Date().toISOString(), listings: store.listingsData, user_state: store.userState }, null, 2), "application/json");
          return;
        }
        if (href === "/api/export.csv") {
          ev.preventDefault();
          downloadBlob("chalon-logement.csv", buildStaticExportCsv(), "text/csv;charset=utf-8");
          return;
        }
        if (href === "/api/ics") {
          ev.preventDefault();
          downloadBlob("chalon-logement-relances.ics", buildStaticIcs(), "text/calendar;charset=utf-8");
          return;
        }
      }
    }

    if (target.closest("[data-close-modal]")) {
      const openAfter = target.closest("[data-open-id]");
      closeModals();
      if (openAfter) {
        openDrawerFor(openAfter.getAttribute("data-open-id"));
      }
      return;
    }
    if (target.closest("#btn-close-lightbox") || target.id === "photo-lightbox") {
      store.lightboxOpen = false;
      renderLightbox();
      return;
    }
    if (target.closest("#btn-open-lightbox") || target.closest("#btn-open-lightbox-icon")) {
      store.lightboxOpen = true;
      renderLightbox();
      return;
    }
    if (target.closest("#btn-copy-url")) {
      const btn = target.closest("#btn-copy-url");
      const url = btn.getAttribute("data-copy-url") || "";
      if (url) {
        const ok = await copyText(url);
        toast(ok ? "Lien de l'annonce copié" : "Impossible de copier le lien");
      }
      return;
    }
    const addTagBtn = target.closest("[data-add-tag]");
    if (addTagBtn) {
      await addTagToSelected(addTagBtn.getAttribute("data-add-tag"));
      return;
    }
    if (target.closest("#btn-add-tag")) {
      const inp = document.getElementById("drawer-tag-input");
      if (inp?.value?.trim()) {
        await addTagToSelected(inp.value);
      }
      return;
    }
    const remTagBtn = target.closest("[data-remove-tag]");
    if (remTagBtn) {
      await removeTagFromSelected(remTagBtn.getAttribute("data-remove-tag"));
      return;
    }
    const jumpNb = target.closest("[data-jump-neighborhood]");
    if (jumpNb) {
      store.filters.neighborhood = jumpNb.getAttribute("data-jump-neighborhood") || "all";
      store.showMoreFilters = true;
      writeFiltersToUrl(store.filters, { immediate: true });
      switchTab("explore");
      return;
    }
    if (target.closest("#btn-toggle-bulk")) {
      store.bulkMode = !store.bulkMode;
      if (!store.bulkMode) store.bulkIds = [];
      renderExplore();
      return;
    }
    if (target.closest("#btn-bulk-clear")) {
      store.bulkIds = [];
      renderExplore();
      return;
    }
    if (target.closest("#btn-bulk-compare")) {
      if (store.bulkIds.length >= 2) openModal("compare-modal");
      return;
    }
    if (target.closest("#btn-bulk-fav")) {
      const merged = [...new Set([...store.userState.favorites, ...store.bulkIds])];
      await patchState({ favorites: merged });
      toast(`${store.bulkIds.length} annonce(s) ajoutée(s) aux favoris`);
      store.bulkIds = [];
      store.bulkMode = false;
      renderActiveView();
      return;
    }
    const bulkStatusBtn = target.closest("[data-bulk-status]");
    if (bulkStatusBtn && store.bulkIds.length) {
      const st = bulkStatusBtn.getAttribute("data-bulk-status");
      const patch = {};
      for (const id of store.bulkIds) patch[id] = st;
      await patchState({ statuses: patch });
      toast(`${store.bulkIds.length} annonce(s) → ${STATUS_MAP[st]?.label || st}`);
      store.bulkIds = [];
      store.bulkMode = false;
      renderActiveView();
      return;
    }
    if (target.closest("[data-quick-hide-discarded]")) {
      store.filters.hideDiscarded = !store.filters.hideDiscarded;
      writeFiltersToUrl(store.filters);
      renderExplore();
      return;
    }
    if (target.closest("#btn-close-drawer")) {
      store.selectedId = null;
      renderDrawer();
      return;
    }
    if (target.closest("#btn-drawer-prev")) {
      stepDrawer(-1);
      return;
    }
    if (target.closest("#btn-drawer-next")) {
      stepDrawer(1);
      return;
    }
    if (target.closest("#btn-retry-load")) {
      await loadInitialData();
      renderActiveView();
      return;
    }
    if (target.closest("#btn-refresh-sources")) {
      triggerRefresh();
      return;
    }
    if (target.closest("#btn-print-favs")) {
      window.print();
      return;
    }

    const photoStep = target.closest("[data-photo-step]");
    if (photoStep && store.selectedId) {
      const item = getListingById(store.selectedId);
      const total = getListingPhotos(item).length;
      if (total > 1) {
        const delta = Number(photoStep.getAttribute("data-photo-step"));
        store.drawerPhotoIdx = (store.drawerPhotoIdx + delta + total) % total;
        renderDrawer();
        if (store.lightboxOpen) renderLightbox();
      }
      return;
    }
    const photoIdxBtn = target.closest("[data-photo-idx]");
    if (photoIdxBtn && store.selectedId) {
      store.drawerPhotoIdx = Number(photoIdxBtn.getAttribute("data-photo-idx")) || 0;
      renderDrawer();
      return;
    }

    const rateBtn = target.closest("[data-rate-id]");
    if (rateBtn) {
      ev.stopPropagation();
      await setRating(rateBtn.getAttribute("data-rate-id"), rateBtn.getAttribute("data-rate-val"));
      return;
    }

    const tmplBtn = target.closest("[data-template-kind]");
    if (tmplBtn) {
      store.contactTemplate = tmplBtn.getAttribute("data-template-kind") || "initial";
      renderDrawer();
      return;
    }

    if (target.closest("#btn-copy-template")) {
      const ta = document.getElementById("drawer-template-text");
      if (ta) {
        const ok = await copyText(ta.value);
        toast(ok ? "Message copié dans le presse-papiers" : "Impossible de copier automatiquement");
      }
      return;
    }

    const quickFu = target.closest("[data-quick-followup]");
    if (quickFu && store.selectedId) {
      const days = Number(quickFu.getAttribute("data-quick-followup")) || 1;
      const iso = isoDateOffset(days);
      await patchState({ follow_ups: { [store.selectedId]: iso } });
      await appendHistory(store.selectedId, `Relance prévue le ${iso}`);
      toast(`Relance fixée au ${iso}`);
      renderActiveView();
      return;
    }

    if (target.closest("#btn-add-history")) {
      await addCustomHistoryEntry();
      return;
    }

    const editBtn = target.closest("[data-edit-id]");
    if (editBtn) {
      const id = editBtn.getAttribute("data-edit-id");
      const item = getListingById(id);
      if (item) openModal("manual-modal", item);
      return;
    }

    const favBtn = target.closest("[data-fav-id]");
    if (favBtn) {
      ev.stopPropagation();
      await toggleFavorite(favBtn.getAttribute("data-fav-id"));
      return;
    }

    const viewBtn = target.closest("[data-view]");
    if (viewBtn) {
      setViewMode(viewBtn.getAttribute("data-view"));
      renderExplore();
      return;
    }

    const sortColBtn = target.closest("[data-sort-col]");
    if (sortColBtn) {
      store.filters.sort = sortColBtn.getAttribute("data-sort-col") || "relevance";
      writeFiltersToUrl(store.filters);
      renderExplore();
      return;
    }

    if (target.closest("#btn-map-zoom-in")) {
      store.mapZoom = Math.min(2.6, +(store.mapZoom + 0.4).toFixed(2));
      renderExploreResults();
      return;
    }
    if (target.closest("#btn-map-zoom-out")) {
      store.mapZoom = Math.max(1, +(store.mapZoom - 0.4).toFixed(2));
      renderExploreResults();
      return;
    }

    if (target.closest("#btn-save-preset")) {
      const suggestion = store.filters.budgetActive ? `≤ ${store.filters.maxPrice} €` : "Ma recherche";
      const name = window.prompt("Nom de cette recherche enregistrée :", suggestion);
      if (name && name.trim()) {
        saveFilterPreset(name.trim());
        toast(`Recherche « ${name.trim()} » enregistrée`);
        renderExplore();
      }
      return;
    }
    const applyPresetBtn = target.closest("[data-apply-preset]");
    if (applyPresetBtn) {
      if (applyFilterPreset(applyPresetBtn.getAttribute("data-apply-preset"))) {
        toast("Filtres appliqués");
        renderExplore();
      }
      return;
    }
    const delPresetBtn = target.closest("[data-del-preset]");
    if (delPresetBtn) {
      deleteFilterPreset(delPresetBtn.getAttribute("data-del-preset"));
      toast("Recherche supprimée");
      renderExplore();
      return;
    }

    const quickWalk = target.closest("[data-quick-walk]");
    if (quickWalk) {
      const val = quickWalk.getAttribute("data-quick-walk");
      store.filters.walk = store.filters.walk === val ? "all" : val;
      writeFiltersToUrl(store.filters);
      renderExplore();
      return;
    }
    const quickFurn = target.closest("[data-quick-furnished]");
    if (quickFurn) {
      const val = quickFurn.getAttribute("data-quick-furnished");
      store.filters.furnished = store.filters.furnished === val ? "all" : val;
      writeFiltersToUrl(store.filters);
      renderExplore();
      return;
    }
    const quickFiber = target.closest("[data-quick-fiber]");
    if (quickFiber) {
      const val = quickFiber.getAttribute("data-quick-fiber");
      store.filters.fiber = store.filters.fiber === val ? "all" : val;
      writeFiltersToUrl(store.filters);
      renderExplore();
      return;
    }
    if (target.closest("[data-quick-fav]")) {
      store.filters.favOnly = !store.filters.favOnly;
      writeFiltersToUrl(store.filters);
      renderExplore();
      return;
    }
    if (target.closest("[data-quick-drop]")) {
      store.filters.priceDropOnly = !store.filters.priceDropOnly;
      writeFiltersToUrl(store.filters);
      renderExplore();
      return;
    }
    if (target.closest("#btn-toggle-more-filters")) {
      store.showMoreFilters = !store.showMoreFilters;
      renderExplore();
      return;
    }
    if (target.closest("#btn-reset-filters") || target.closest("#btn-reset-filters-empty")) {
      resetFilters();
      renderExplore();
      return;
    }
    if (target.closest("#btn-surprise")) {
      const filtered = filterListings(getAllListings(), store.filters, store.userState);
      if (filtered.length) {
        const pick = filtered[Math.floor(Math.random() * filtered.length)];
        store.highlightedId = pick.id;
        openDrawerFor(pick.id);
        renderExplore();
        const el = document.querySelector(`[data-card-id="${CSS.escape(pick.id)}"]`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }
    if (target.closest("#btn-geocode") && store.selectedId) {
      const input = document.getElementById("drawer-address-input");
      const fb = document.getElementById("geocode-feedback");
      const q = input?.value?.trim() || "";
      if (!q) {
        toast("Saisis une adresse d'abord");
        return;
      }
      if (fb) fb.textContent = "Recherche de l'adresse…";
      try {
        const geo = await geocodeQuery(q);
        await patchState({
          addresses: { [store.selectedId]: geo.label },
          coords: {
            [store.selectedId]: {
              lat: geo.lat,
              lon: geo.lon,
              label: geo.label,
              exact: geo.exact,
            },
          },
        });
        await appendHistory(store.selectedId, `Adresse géolocalisée : ${geo.label}`);
        toast(geo.exact ? "Adresse exacte localisée" : "Position approximative trouvée");
        renderActiveView();
      } catch (err) {
        if (fb) fb.textContent = err.message;
      }
      return;
    }
    if (target.closest("#btn-clear-followup") && store.selectedId) {
      await patchState({ follow_ups: { [store.selectedId]: null } });
      toast("Relance supprimée");
      renderActiveView();
      return;
    }
    const delBtn = target.closest("[data-delete-id]");
    if (delBtn) {
      const id = delBtn.getAttribute("data-delete-id");
      await removeManualListing(id);
      store.selectedId = null;
      toast("Annonce manuelle supprimée");
      renderActiveView();
      return;
    }

    const opener = target.closest("[data-open-id]");
    if (opener && !target.closest("select") && !target.closest("button[data-fav-id]")) {
      openDrawerFor(opener.getAttribute("data-open-id"));
    }
  });

  // Map list hover <-> map pin highlight
  document.addEventListener("mouseover", (ev) => {
    if (store.tab !== "explore" || store.viewMode !== "map") return;
    const t = ev.target;
    if (!(t instanceof Element)) return;
    const hoverEl = t.closest("[data-map-hover], [data-pin-id]");
    const nextId = hoverEl ? hoverEl.getAttribute("data-map-hover") || hoverEl.getAttribute("data-pin-id") : null;
    if (nextId && nextId !== store.mapHoverId) {
      store.mapHoverId = nextId;
      renderExploreResults();
    }
  });

  // Kanban drag-and-drop
  document.addEventListener("dragstart", (ev) => {
    const t = ev.target;
    if (!(t instanceof Element)) return;
    const card = t.closest("[data-drag-id]");
    if (!card) return;
    draggingId = card.getAttribute("data-drag-id");
    card.classList.add("is-dragging");
    if (ev.dataTransfer && draggingId) {
      ev.dataTransfer.setData("text/plain", draggingId);
      ev.dataTransfer.effectAllowed = "move";
    }
  });

  document.addEventListener("dragend", (ev) => {
    draggingId = null;
    document.querySelectorAll(".is-dragging").forEach((el) => el.classList.remove("is-dragging"));
    document.querySelectorAll(".kanban-col.is-drop-target").forEach((el) => el.classList.remove("is-drop-target"));
  });

  document.addEventListener("dragover", (ev) => {
    if (!draggingId) return;
    const t = ev.target;
    if (!(t instanceof Element)) return;
    const col = t.closest("[data-kanban-col]");
    if (!col) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = "move";
    document.querySelectorAll(".kanban-col.is-drop-target").forEach((el) => {
      if (el !== col) el.classList.remove("is-drop-target");
    });
    col.classList.add("is-drop-target");
  });

  document.addEventListener("drop", async (ev) => {
    if (!draggingId) return;
    const t = ev.target;
    if (!(t instanceof Element)) return;
    const col = t.closest("[data-kanban-col]");
    if (!col) return;
    ev.preventDefault();
    const targetStatus = col.getAttribute("data-kanban-col");
    const id = draggingId;
    draggingId = null;
    col.classList.remove("is-drop-target");
    if (id && targetStatus && (store.userState.statuses[id] || "nouveau") !== targetStatus) {
      await changeStatus(id, targetStatus);
    }
  });

  // Delegated changes
  document.addEventListener("change", async (ev) => {
    const t = ev.target;
    if (!(t instanceof HTMLElement)) return;

    if (t.matches("#input-import-json") && t instanceof HTMLInputElement && t.files?.[0]) {
      try {
        const raw = await t.files[0].text();
        const parsed = JSON.parse(raw);
        await importBackupState(parsed);
        toast("Sauvegarde importée avec succès !");
        renderActiveView();
      } catch (err) {
        toast(`Import impossible : ${err.message}`);
      } finally {
        t.value = "";
      }
      return;
    }

    if (t.matches("[data-bulk-id]") && t instanceof HTMLInputElement) {
      const id = t.getAttribute("data-bulk-id");
      if (!id) return;
      if (t.checked) {
        if (!store.bulkIds.includes(id)) store.bulkIds = [...store.bulkIds, id];
      } else {
        store.bulkIds = store.bulkIds.filter((x) => x !== id);
      }
      renderExplore();
      return;
    }

    if (t.matches("[data-status-id]")) {
      await changeStatus(t.getAttribute("data-status-id"), t.value);
      return;
    }
    if (t.matches("#filter-budget-active")) {
      store.filters.budgetActive = t.checked;
      writeFiltersToUrl(store.filters);
      renderExplore();
      return;
    }
    if (t.matches("#filter-stale")) {
      store.filters.includeStale = t.checked;
      writeFiltersToUrl(store.filters);
      renderExplore();
      return;
    }
    const selectMap = {
      "filter-walk": "walk",
      "filter-type": "type",
      "filter-furnished": "furnished",
      "filter-fiber": "fiber",
      "filter-dpe": "dpe",
      "filter-rating": "minRating",
      "filter-source": "source",
      "filter-neighborhood": "neighborhood",
      "filter-tag": "tag",
      "filter-status": "status",
      "filter-sort": "sort",
      "filter-surface": "minSurface",
    };
    if (t.id in selectMap) {
      store.filters[selectMap[t.id]] = t.value;
      writeFiltersToUrl(store.filters);
      renderExplore();
      return;
    }
    if (t.matches("#drawer-arcep-status") && store.selectedId) {
      const val = t.value;
      if (!val) {
        await patchState({ fiber_checks: { [store.selectedId]: null } });
      } else {
        const today = new Date().toISOString().slice(0, 10);
        await patchState({ fiber_checks: { [store.selectedId]: { status: val, checked_at: today } } });
        await appendHistory(store.selectedId, `Vérification ARCEP : ${val}`);
      }
      toast("Statut ARCEP enregistré");
      renderActiveView();
      return;
    }
    if (t.matches("#drawer-followup") && store.selectedId) {
      await patchState({ follow_ups: { [store.selectedId]: t.value || null } });
      if (t.value) await appendHistory(store.selectedId, `Relance prévue le ${t.value}`);
      toast(t.value ? `Relance fixée au ${t.value}` : "Relance effacée");
      renderActiveView();
      return;
    }
    if (t.matches("[data-check-item]") && store.selectedId) {
      const key = t.getAttribute("data-check-item");
      const current = new Set(store.userState.checklists[store.selectedId] || []);
      if (t.checked) current.add(key);
      else current.delete(key);
      await patchState({ checklists: { [store.selectedId]: [...current] } });
      renderDrawer();
    }
  });

  // Live search & budget slider & auto-save notes
  document.addEventListener("input", (ev) => {
    const t = ev.target;
    if (!(t instanceof HTMLElement)) return;
    if (t.matches("#filter-q")) {
      store.filters.q = t.value;
      writeFiltersToUrl(store.filters);
      renderExploreResults();
      return;
    }
    if (t.matches("#filter-max-price")) {
      store.filters.maxPrice = Number(t.value);
      store.filters.budgetActive = true;
      const lbl = document.getElementById("filter-max-price-label");
      if (lbl) lbl.textContent = `${t.value} €`;
      const cb = document.getElementById("filter-budget-active");
      if (cb) cb.checked = true;
      writeFiltersToUrl(store.filters);
      return;
    }
    if (t.matches("#drawer-notes") && store.selectedId) {
      const id = store.selectedId;
      const statusEl = document.getElementById("notes-status");
      if (statusEl) statusEl.textContent = "Enregistrement…";
      if (notesTimer) window.clearTimeout(notesTimer);
      notesTimer = window.setTimeout(async () => {
        try {
          await patchState({ notes: { [id]: t.value } });
          if (statusEl) statusEl.textContent = "Enregistré";
        } catch {
          if (statusEl) statusEl.textContent = "Erreur de sauvegarde";
        }
      }, 380);
    }
  });

  document.addEventListener("change", (ev) => {
    if (ev.target instanceof HTMLElement && ev.target.matches("#filter-max-price")) {
      renderExploreResults();
    }
  });

  // Hide/replace broken external listing photos cleanly (avoids Safari broken-image box)
  document.addEventListener(
    "error",
    (ev) => {
      const img = ev.target;
      if (!(img instanceof HTMLImageElement)) return;
      if (img.classList.contains("drawer-photo")) {
        img.hidden = true;
        return;
      }
      const media = img.closest(".card-media");
      if (media && !media.querySelector(".card-placeholder")) {
        const placeholder = document.createElement("div");
        placeholder.className = "card-placeholder";
        placeholder.innerHTML = `${icon("home")}<span>Photo non disponible</span>`;
        img.replaceWith(placeholder);
      }
    },
    true
  );

  document.addEventListener("submit", (ev) => {
    if (ev.target instanceof HTMLFormElement && ev.target.id === "manual-form") {
      ev.preventDefault();
      handleManualSubmit(ev.target);
    }
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", async (ev) => {
    if (ev.key === "Enter" && ev.target instanceof HTMLElement && ev.target.id === "drawer-tag-input") {
      ev.preventDefault();
      await addTagToSelected(ev.target.value);
      return;
    }
    if (ev.key === "Enter" && ev.target instanceof HTMLElement && ev.target.id === "drawer-history-input") {
      ev.preventDefault();
      await addCustomHistoryEntry();
      return;
    }
    if (store.lightboxOpen && (ev.key === "ArrowLeft" || ev.key === "ArrowRight") && store.selectedId) {
      const item = getListingById(store.selectedId);
      const total = getListingPhotos(item).length;
      if (total > 1) {
        ev.preventDefault();
        store.drawerPhotoIdx = (store.drawerPhotoIdx + (ev.key === "ArrowRight" ? 1 : -1) + total) % total;
        renderDrawer();
        renderLightbox();
      }
      return;
    }
    if ((ev.key === "Enter" || ev.key === " ") && ev.target instanceof Element) {
      const pin = ev.target.closest(".map-pin[data-open-id]");
      if (pin) {
        ev.preventDefault();
        openDrawerFor(pin.getAttribute("data-open-id"));
        return;
      }
    }
    if (ev.key === "Escape") {
      if (store.lightboxOpen) {
        store.lightboxOpen = false;
        renderLightbox();
        return;
      }
      closeModals();
      if (store.selectedId) {
        store.selectedId = null;
        renderDrawer();
      }
      return;
    }
    const activeTag = document.activeElement?.tagName;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(activeTag)) return;

    if (ev.key === "/") {
      ev.preventDefault();
      if (store.tab !== "explore") switchTab("explore");
      document.getElementById("filter-q")?.focus();
    } else if (ev.key === "1") {
      switchTab("explore");
    } else if (ev.key === "2") {
      switchTab("pipeline");
    } else if (ev.key === "3") {
      switchTab("favorites");
    } else if (ev.key === "4") {
      switchTab("sources");
    } else if (ev.key.toLowerCase() === "j" && store.selectedId) {
      stepDrawer(1);
    } else if (ev.key.toLowerCase() === "k" && store.selectedId) {
      stepDrawer(-1);
    } else if (ev.key.toLowerCase() === "f" && store.selectedId) {
      await toggleFavorite(store.selectedId);
    } else if (ev.key.toLowerCase() === "r") {
      resetFilters();
      renderActiveView();
      toast("Filtres réinitialisés");
    } else if (ev.key === "?") {
      openModal("shortcuts-modal");
    }
  });
}

async function init() {
  setTheme(store.theme);
  hydrateIcons();
  updateThemeButton();
  wireEvents();
  renderActiveView();
  await loadInitialData();
  renderActiveView();
  // Check if a refresh is already running
  pollRefresh();
}

init();
