import { defaultFilters, readFiltersFromUrl, writeFiltersToUrl } from "./utils.js";

const PREFS_KEY = "chalon-v2-prefs";
const STATIC_STATE_KEY = "chalon-v2-static-state";

function emptyUserState() {
  return {
    favorites: [],
    statuses: {},
    notes: {},
    addresses: {},
    coords: {},
    fiber_checks: {},
    history: {},
    checklists: {},
    follow_ups: {},
    ratings: {},
    tags: {},
    manual_listings: [],
  };
}

function loadStaticState() {
  try {
    const raw = JSON.parse(localStorage.getItem(STATIC_STATE_KEY) || "{}");
    return { ...emptyUserState(), ...(raw && typeof raw === "object" ? raw : {}) };
  } catch {
    return emptyUserState();
  }
}

function saveStaticState(state) {
  try {
    localStorage.setItem(STATIC_STATE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
  } catch {
    return {};
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

const initialPrefs = loadPrefs();
const PRESETS_KEY = "chalon-v2-presets";

function loadPresets() {
  try {
    const arr = JSON.parse(localStorage.getItem(PRESETS_KEY) || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function persistPresets(presets) {
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // ignore storage errors
  }
}

export const store = {
  tab: "explore",
  viewMode: initialPrefs.viewMode || "grid",
  theme: initialPrefs.theme || "light",
  showMoreFilters: false,
  filters: readFiltersFromUrl(),
  presets: loadPresets(),
  listingsData: {
    updated_at: null,
    checked_at: null,
    target: "Alfa Laval Packinox · 4 rue Thomas Dumorey (Chalon Sud)",
    sources: [],
    source_status: {},
    listings: [],
  },
  userState: emptyUserState(),
  staticMode: false,
  selectedId: null,
  drawerPhotoIdx: 0,
  lightboxOpen: false,
  contactTemplate: "initial",
  editingManualId: null,
  highlightedId: null,
  bulkMode: false,
  bulkIds: [],
  mapZoom: 1,
  mapHoverId: null,
  lastFilteredIds: [],
  loading: true,
  error: null,
};

export function saveFilterPreset(name) {
  const clean = String(name || "").trim().slice(0, 40);
  if (!clean) return null;
  const preset = {
    id: `p-${Date.now().toString(36)}`,
    name: clean,
    filters: { ...store.filters },
  };
  store.presets = [preset, ...store.presets.filter((p) => p.name.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
  persistPresets(store.presets);
  return preset;
}

export function deleteFilterPreset(id) {
  store.presets = store.presets.filter((p) => p.id !== id);
  persistPresets(store.presets);
}

export function applyFilterPreset(id) {
  const preset = store.presets.find((p) => p.id === id);
  if (!preset) return false;
  store.filters = { ...defaultFilters(), ...(preset.filters || {}) };
  writeFiltersToUrl(store.filters, { immediate: true });
  return true;
}

export function setTheme(theme) {
  store.theme = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", store.theme);
  const prefs = loadPrefs();
  prefs.theme = store.theme;
  savePrefs(prefs);
}

export function setViewMode(mode) {
  if (!["grid", "table", "map"].includes(mode)) return;
  store.viewMode = mode;
  const prefs = loadPrefs();
  prefs.viewMode = mode;
  savePrefs(prefs);
}

export function resetFilters() {
  store.filters = defaultFilters();
  writeFiltersToUrl(store.filters);
}

export function getAllListings() {
  const scraped = Array.isArray(store.listingsData.listings) ? store.listingsData.listings : [];
  const manual = Array.isArray(store.userState.manual_listings) ? store.userState.manual_listings : [];
  return [...manual, ...scraped];
}

export function getListingById(id) {
  return getAllListings().find((item) => item.id === id) || null;
}

export async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    throw new Error(payload?.error || `Erreur serveur (${res.status})`);
  }
  return payload;
}

export async function loadInitialData() {
  store.loading = true;
  store.error = null;
  try {
    const data = await apiFetch("./api/listings");
    store.staticMode = false;
    store.listingsData = data.listings_data || store.listingsData;
    store.userState = { ...emptyUserState(), ...(data.state || {}) };
  } catch {
    try {
      const res = await fetch("./data/listings.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const listingsPayload = await res.json();
      store.staticMode = true;
      store.listingsData = listingsPayload || store.listingsData;
      store.userState = loadStaticState();
    } catch (err) {
      store.error = err.message || "Impossible de charger les annonces.";
    }
  } finally {
    store.loading = false;
  }
}

function applyLocalPatch(current, patch) {
  const next = structuredClone ? structuredClone(current) : JSON.parse(JSON.stringify(current));
  if (Array.isArray(patch.favorites)) {
    next.favorites = [...new Set(patch.favorites.filter(Boolean))];
  }
  for (const dictKey of ["statuses", "notes", "addresses", "coords", "fiber_checks", "history", "checklists", "follow_ups", "ratings", "tags"]) {
    if (patch[dictKey] && typeof patch[dictKey] === "object") {
      next[dictKey] = next[dictKey] || {};
      for (const [k, v] of Object.entries(patch[dictKey])) {
        if (v === null || v === "" || (Array.isArray(v) && v.length === 0)) {
          delete next[dictKey][k];
        } else {
          next[dictKey][k] = v;
        }
      }
    }
  }
  return next;
}

export async function patchState(patch) {
  if (store.staticMode) {
    store.userState = applyLocalPatch(store.userState, patch);
    saveStaticState(store.userState);
    return store.userState;
  }
  const next = await apiFetch("./api/state", {
    method: "POST",
    body: JSON.stringify(patch),
  });
  store.userState = { ...emptyUserState(), ...next };
  return store.userState;
}

export async function saveManualListing(payload, editId = "") {
  if (!store.staticMode) {
    const endpoint = editId ? `./api/manual/${encodeURIComponent(editId)}` : "./api/manual";
    const method = editId ? "PUT" : "POST";
    const res = await apiFetch(endpoint, { method, body: JSON.stringify(payload) });
    store.userState = { ...emptyUserState(), ...res.state };
    return res.listing;
  }
  if (!payload.title) throw new Error("Le titre est requis.");
  const today = new Date().toISOString().slice(0, 10);
  const next = applyLocalPatch(store.userState, {});
  let listing;
  if (editId) {
    const idx = next.manual_listings.findIndex((m) => m.id === editId);
    if (idx < 0) throw new Error("Annonce introuvable.");
    listing = { ...next.manual_listings[idx], ...payload };
    next.manual_listings[idx] = listing;
  } else {
    const id = `manual-${Date.now().toString(36)}`;
    listing = {
      id,
      ...payload,
      added_at: today,
      manual: true,
      stale: false,
      photo: null,
      photos: [],
      features: [],
      source: payload.source || "Ajout manuel",
      neighborhood: payload.neighborhood || "Chalon-sur-Saône",
    };
    next.manual_listings.unshift(listing);
    next.statuses[id] = "nouveau";
  }
  store.userState = next;
  saveStaticState(next);
  return listing;
}

export async function removeManualListing(id) {
  if (!store.staticMode) {
    const nextState = await apiFetch(`./api/manual/${encodeURIComponent(id)}`, { method: "DELETE" });
    store.userState = { ...emptyUserState(), ...nextState };
    return store.userState;
  }
  const next = applyLocalPatch(store.userState, {});
  next.manual_listings = next.manual_listings.filter((m) => m.id !== id);
  next.favorites = next.favorites.filter((fid) => fid !== id);
  for (const k of ["statuses", "notes", "addresses", "coords", "fiber_checks", "history", "checklists", "follow_ups", "ratings", "tags"]) {
    delete next[k][id];
  }
  store.userState = next;
  saveStaticState(next);
  return next;
}

export async function importBackupState(parsed) {
  if (!store.staticMode) {
    const nextState = await apiFetch("./api/import", {
      method: "POST",
      body: JSON.stringify(parsed),
    });
    store.userState = { ...emptyUserState(), ...nextState };
    return store.userState;
  }
  const raw = parsed?.user_state && typeof parsed.user_state === "object" ? parsed.user_state : parsed;
  if (!raw || typeof raw !== "object") throw new Error("Format de sauvegarde invalide.");
  store.userState = { ...emptyUserState(), ...raw };
  saveStaticState(store.userState);
  return store.userState;
}

export async function geocodeQuery(q) {
  if (!store.staticMode) {
    return apiFetch(`./api/geocode?q=${encodeURIComponent(q)}`);
  }
  const fullQ = /chalon|71100/i.test(q) ? q : `${q} 71100 Chalon-sur-Saône`;
  const url = `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(fullQ)}&limit=1&lat=46.7748&lon=4.8569`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Géocodage indisponible");
  const data = await res.json();
  const feat = data?.features?.[0];
  if (!feat) throw new Error("Adresse introuvable à Chalon-sur-Saône.");
  const props = feat.properties || {};
  const [lon, lat] = feat.geometry.coordinates;
  return {
    label: props.label || fullQ,
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
    exact: props.type === "housenumber" && Number(props.score || 0) >= 0.45,
  };
}

export async function appendHistory(id, text) {
  const current = Array.isArray(store.userState.history?.[id]) ? store.userState.history[id] : [];
  const nextEvents = [...current, { at: new Date().toISOString().replace(/\.\d+Z$/, "Z"), text }].slice(-40);
  await patchState({ history: { [id]: nextEvents } });
}

export function toast(message) {
  const region = document.getElementById("toast-region");
  if (!region) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  region.appendChild(el);
  window.setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 200ms ease";
    window.setTimeout(() => el.remove(), 220);
  }, 2600);
}
