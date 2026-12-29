export const STATUSES = [
  { id: "nouveau", label: "Nouveau", tone: "neutral" },
  { id: "a_voir", label: "À voir", tone: "info" },
  { id: "mail_envoye", label: "Mail envoyé", tone: "info" },
  { id: "contacte", label: "Contacté", tone: "accent" },
  { id: "visite_prevue", label: "Visite prévue", tone: "warn" },
  { id: "visite", label: "Visité", tone: "ok" },
  { id: "dossier", label: "Dossier", tone: "ok" },
  { id: "ecarte", label: "Écarté", tone: "danger" },
];

export const STATUS_MAP = Object.fromEntries(STATUSES.map((s) => [s.id, s]));

export const ARCEP_STATES = [
  { id: "deployed", label: "Fibre déployée", tone: "ok" },
  { id: "deploying", label: "Déploiement en cours", tone: "info" },
  { id: "on_demand_deploying", label: "Sur demande (en cours)", tone: "info" },
  { id: "on_demand", label: "Sur demande", tone: "warn" },
  { id: "programmed", label: "Programmée", tone: "warn" },
  { id: "studies", label: "Études", tone: "neutral" },
];

export const ARCEP_MAP = Object.fromEntries(ARCEP_STATES.map((s) => [s.id, s]));

export const CHECKLIST_ITEMS = [
  { id: "id", label: "Pièce d'identité" },
  { id: "avis_imposition", label: "Avis d'imposition" },
  { id: "fiches_paie", label: "3 dernières fiches de paie" },
  { id: "contrat_travail", label: "Contrat / attestation Packinox" },
  { id: "justificatif_domicile", label: "Justificatif de domicile" },
  { id: "garant", label: "Dossier garant / Visale" },
  { id: "rib", label: "RIB" },
  { id: "assurance", label: "Assurance habitation" },
];

export const SUGGESTED_TAGS = [
  "Coup de cœur",
  "Calme",
  "Lumineux",
  "Balcon",
  "Parking",
  "À rappeler",
  "Bruyant",
  "RDC",
];

export const PACKINOX = { lat: 46.7748, lon: 4.8569, label: "Alfa Laval Packinox · 4 rue Thomas Dumorey" };

export function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function safeUrl(raw) {
  if (!raw || typeof raw !== "string") return "";
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : "";
  } catch {
    return "";
  }
}

export function formatPrice(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return "Prix NC";
  return `${Math.round(Number(val)).toLocaleString("fr-FR")} €`;
}

export function formatSurface(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return "—";
  const n = Number(val);
  return `${Number.isInteger(n) ? n : n.toFixed(1).replace(".", ",")} m²`;
}

export function pricePerSqm(listing) {
  if (!listing?.price || !listing?.surface || listing.surface <= 0) return null;
  return listing.price / listing.surface;
}

export function formatPpm(listing) {
  const ppm = pricePerSqm(listing);
  return ppm ? `${ppm.toFixed(1).replace(".", ",")} €/m²` : null;
}

export function hasValidPriceDrop(listing) {
  if (!listing || listing.stale) return 0;
  const current = Number(listing.price);
  const prev = Number(listing.previous_price ?? listing.old_price ?? listing.price_drop_from ?? 0);
  if (Number.isFinite(current) && current > 0 && Number.isFinite(prev) && prev > current) {
    return prev - current;
  }
  const drop = Number(listing.price_drop ?? listing.price_drop_amount ?? 0);
  if (Number.isFinite(drop) && drop > 0 && Number.isFinite(current) && current > 0) {
    return drop;
  }
  return 0;
}

export function getListingPhotos(listing) {
  const seen = new Set();
  const list = [];
  const push = (raw) => {
    const clean = safeUrl(raw);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      list.push(clean);
    }
  };
  if (listing?.photo) push(listing.photo);
  if (Array.isArray(listing?.photos)) {
    for (const p of listing.photos) push(p);
  }
  return list;
}

export function normalizeDpe(raw) {
  if (!raw || typeof raw !== "string") return null;
  const m = raw.trim().toUpperCase().match(/^([A-G])\b/);
  return m ? m[1] : null;
}

export function dpeClass(letter) {
  const d = normalizeDpe(letter);
  return d ? `dpe-${d.toLowerCase()}` : "";
}

export function isFreshListing(listing, days = 3) {
  const raw = listing?.added_at || listing?.published_at;
  if (!raw || typeof raw !== "string") return false;
  const iso = raw.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  const diffDays = (Date.now() - d.getTime()) / 86400_000;
  return diffDays >= -1 && diffDays <= days;
}

export function isoDateOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function directionsUrl(listing, userState) {
  const coord = getListingCoords(listing, userState);
  const savedAddr = userState?.addresses?.[listing?.id];
  const origin = coord
    ? `${coord.lat.toFixed(6)},${coord.lon.toFixed(6)}`
    : savedAddr || `${listing?.neighborhood || "Chalon-sur-Saône"}, 71100 Chalon-sur-Saône`;
  const dest = `${PACKINOX.lat},${PACKINOX.lon}`;
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(dest)}&travelmode=walking`;
}

export function computeMatchScore(item, userState) {
  let score = 35;
  const reasons = [];

  if (item.price != null) {
    if (item.price <= 560) {
      score += 26;
      reasons.push("Loyer dans la cible idéale (≤ 560 €)");
    } else if (item.price <= 620) {
      score += 20;
      reasons.push("Loyer proche de la cible (≤ 620 €)");
    } else if (item.price <= 700) {
      score += 10;
    } else if (item.price > 850) {
      score -= 14;
    }
  }

  if (item.walk_min != null) {
    if (item.walk_min <= 20) {
      score += 22;
      reasons.push(`Très proche de Packinox (${Math.round(item.walk_min)} min)`);
    } else if (item.walk_min <= 26) {
      score += 17;
      reasons.push(`Proche de Packinox (${Math.round(item.walk_min)} min)`);
    } else if (item.walk_min <= 34) {
      score += 9;
    } else if (item.walk_min > 42) {
      score -= 8;
    }
  }

  const arcep = userState?.fiber_checks?.[item.id]?.status;
  if (arcep === "deployed") {
    score += 12;
    reasons.push("Fibre vérifiée déployée (ARCEP)");
  } else if (item.fiber === "confirmed") {
    score += 8;
    reasons.push("Fibre annoncée");
  }

  if (item.furnished === true) {
    score += 6;
    reasons.push("Meublé");
  }

  const ppm = pricePerSqm(item);
  if (ppm !== null && ppm <= 14.5) {
    score += 6;
    reasons.push(`Bon rapport €/m² (${ppm.toFixed(1).replace(".", ",")} €/m²)`);
  }

  const dpe = normalizeDpe(item.dpe);
  if (dpe && ["A", "B", "C"].includes(dpe)) {
    score += 5;
    reasons.push(`Bon DPE (${dpe})`);
  } else if (dpe && ["F", "G"].includes(dpe)) {
    score -= 6;
  }

  if (hasValidPriceDrop(item)) {
    score += 5;
    reasons.push("Baisse de loyer récente");
  }

  const rating = userState?.ratings?.[item.id] || 0;
  if (rating >= 4) score += 6;

  const clamped = Math.max(5, Math.min(99, Math.round(score)));
  const tone = clamped >= 78 ? "ok" : clamped >= 58 ? "info" : "neutral";
  return { score: clamped, tone, reasons };
}

export function computeMarketStats(listings) {
  const prices = listings.map((i) => i.price).filter((p) => typeof p === "number" && Number.isFinite(p) && p > 0).sort((a, b) => a - b);
  const ppms = listings.map((i) => pricePerSqm(i)).filter((p) => typeof p === "number" && Number.isFinite(p));
  const medianPrice = prices.length
    ? prices.length % 2 === 1
      ? prices[(prices.length - 1) / 2]
      : Math.round((prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2)
    : null;
  const avgPpm = ppms.length ? ppms.reduce((a, b) => a + b, 0) / ppms.length : null;
  const minPrice = prices.length ? prices[0] : null;
  const under25Count = listings.filter((i) => i.walk_min != null && i.walk_min <= 25).length;
  const dropCount = listings.filter((i) => hasValidPriceDrop(i) > 0).length;
  const fiberCount = listings.filter((i) => i.fiber === "confirmed").length;
  return {
    count: listings.length,
    medianPrice,
    avgPpm,
    minPrice,
    under25Count,
    dropCount,
    fiberCount,
  };
}

export function buildContactTemplate(item, kind = "initial") {
  const title = item?.title || "votre logement";
  const price = item?.price ? `${Math.round(item.price)} €/mois` : "";
  const surface = item?.surface ? `${item.surface} m²` : "";
  const details = [price, surface].filter(Boolean).join(" · ");
  const headerRef = details ? `« ${title} » (${details})` : `« ${title} »`;

  if (kind === "visit") {
    return [
      "Bonjour,",
      "",
      `Je suis très intéressé(e) par le logement ${headerRef} à Chalon-sur-Saône.`,
      "Mon dossier de location est déjà complet (pièce d'identité, fiches de paie, contrat de travail chez Alfa Laval Packinox, avis d'imposition et garant / Visale).",
      "",
      "Quels seraient vos créneaux disponibles cette semaine pour organiser une visite ?",
      "Pourriez-vous également me confirmer si le logement est raccordable à la fibre optique ?",
      "",
      "Bien cordialement,",
    ].join("\n");
  }
  if (kind === "followup") {
    return [
      "Bonjour,",
      "",
      `Je me permets de vous relancer concernant mon précédent message pour le logement ${headerRef}.`,
      "Le bien est-il toujours disponible à la location ? Mon dossier est prêt et je peux me rendre disponible rapidement pour une visite.",
      "",
      "Dans l'attente de votre retour,",
      "Bien cordialement,",
    ].join("\n");
  }
  return [
    "Bonjour,",
    "",
    `Je vous contacte au sujet de votre annonce ${headerRef} située à Chalon-sur-Saône.`,
    "Je travaille chez Alfa Laval Packinox (Chalon Sud) et je recherche un logement disponible rapidement avec un dossier complet.",
    "",
    "Le logement est-il toujours disponible ? Si oui, pourriez-vous me préciser :",
    "- les disponibilités pour une visite,",
    "- si la fibre optique est installée / éligible à cette adresse,",
    "- le montant exact des charges et ce qu'elles incluent.",
    "",
    "Merci d'avance et bonne journée,",
    "Bien cordialement,",
  ].join("\n");
}

export function walkBadgeTone(minutes) {
  if (minutes === null || minutes === undefined) return "neutral";
  if (minutes <= 25) return "ok";
  if (minutes <= 32) return "info";
  if (minutes <= 42) return "warn";
  return "neutral";
}

export function formatWalk(minutes) {
  if (minutes === null || minutes === undefined) return "Trajet NC";
  return `${Math.round(minutes)} min à pied`;
}

export function arcepMapUrl(coord) {
  if (!coord || !coord.exact || typeof coord.lat !== "number" || typeof coord.lon !== "number") {
    return null;
  }
  return `https://macartefibre.arcep.fr/?lat=${coord.lat.toFixed(6)}&lng=${coord.lon.toFixed(6)}&zoom=17`;
}

export function getListingCoords(listing, userState) {
  const saved = userState?.coords?.[listing.id];
  if (saved && typeof saved.lat === "number" && typeof saved.lon === "number") {
    return saved;
  }
  if (Array.isArray(listing.approx_coords) && listing.approx_coords.length === 2) {
    const [lat, lon] = listing.approx_coords;
    if (typeof lat === "number" && typeof lon === "number") {
      return { lat, lon, exact: false, label: listing.neighborhood || "Position approximative" };
    }
  }
  return null;
}

export function estimateRealBudget(item) {
  const rent = Number(item?.price);
  if (!Number.isFinite(rent) || rent <= 0) return null;
  const surface = Number(item?.surface);
  const dpe = normalizeDpe(item?.dpe);
  const energyByDpe = { A: 45, B: 55, C: 65, D: 80, E: 105, F: 130, G: 155 };
  const energy = dpe ? energyByDpe[dpe] : 75;
  const internet = 30;
  const insurance = 15;
  const monthlyTotal = Math.round(rent + energy + internet + insurance);

  const depositMonths = item?.furnished === true ? 2 : 1;
  const deposit = Math.round(rent * depositMonths);
  // Plafond loi ALUR zone non tendue (Chalon-sur-Saône) : 8 €/m² + 3 €/m² état des lieux = 11 €/m²
  const agencyFee = Number.isFinite(surface) && surface > 0 ? Math.min(Math.round(surface * 11), Math.round(rent)) : null;
  const moveInTotal = Math.round(rent + deposit + (agencyFee || 0));

  return {
    rent: Math.round(rent),
    energy,
    internet,
    insurance,
    monthlyTotal,
    depositMonths,
    deposit,
    agencyFee,
    moveInTotal,
  };
}

export function findPotentialDuplicates(item, allListings) {
  if (!item || !item.id || item.price == null || item.surface == null) return [];
  const price = Number(item.price);
  const surface = Number(item.surface);
  if (!Number.isFinite(price) || !Number.isFinite(surface) || price <= 0 || surface <= 0) return [];
  return allListings.filter((other) => {
    if (!other || other.id === item.id || other.stale) return false;
    if (other.price == null || other.surface == null) return false;
    const priceDiff = Math.abs(Number(other.price) - price) / price;
    const surfDiff = Math.abs(Number(other.surface) - surface);
    return priceDiff <= 0.06 && surfDiff <= 2.2;
  });
}

export function computeNeighborhoodStats(listings) {
  const map = new Map();
  for (const item of listings) {
    if (item.stale) continue;
    const name = (item.neighborhood || "Chalon-sur-Saône").trim() || "Chalon-sur-Saône";
    if (!map.has(name)) map.set(name, { name, count: 0, prices: [], walks: [] });
    const entry = map.get(name);
    entry.count += 1;
    if (typeof item.price === "number" && item.price > 0) entry.prices.push(item.price);
    if (typeof item.walk_min === "number" && item.walk_min > 0) entry.walks.push(item.walk_min);
  }
  return [...map.values()]
    .map((e) => ({
      name: e.name,
      count: e.count,
      avgPrice: e.prices.length ? Math.round(e.prices.reduce((a, b) => a + b, 0) / e.prices.length) : null,
      avgWalk: e.walks.length ? Math.round(e.walks.reduce((a, b) => a + b, 0) / e.walks.length) : null,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
}

export function defaultFilters() {
  return {
    q: "",
    maxPrice: 1200,
    budgetActive: false,
    walk: "all",
    furnished: "all",
    fiber: "all",
    type: "all",
    minSurface: "",
    source: "all",
    neighborhood: "all",
    tag: "all",
    status: "all",
    dpe: "all",
    minRating: "all",
    favOnly: false,
    priceDropOnly: false,
    hideDiscarded: false,
    includeStale: false,
    sort: "relevance",
  };
}

export function readFiltersFromUrl() {
  const f = defaultFilters();
  const params = new URLSearchParams(window.location.search);
  if (params.get("q")) f.q = params.get("q");
  if (params.get("maxPrice")) {
    const n = Number(params.get("maxPrice"));
    if (Number.isFinite(n) && n >= 200) {
      f.maxPrice = n;
      f.budgetActive = params.get("budget") === "1";
    }
  }
  for (const key of ["walk", "furnished", "fiber", "type", "source", "neighborhood", "tag", "status", "dpe", "minRating", "sort"]) {
    if (params.get(key)) f[key] = params.get(key);
  }
  if (params.get("minSurface")) f.minSurface = params.get("minSurface");
  if (params.get("fav") === "1") f.favOnly = true;
  if (params.get("drop") === "1") f.priceDropOnly = true;
  if (params.get("hideDiscarded") === "1") f.hideDiscarded = true;
  if (params.get("stale") === "1") f.includeStale = true;
  return f;
}

let _urlWriteTimer = null;

export function writeFiltersToUrl(filters, { immediate = false } = {}) {
  const apply = () => {
    const d = defaultFilters();
    const params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    if (filters.budgetActive) {
      params.set("budget", "1");
      params.set("maxPrice", String(filters.maxPrice));
    }
    for (const key of ["walk", "furnished", "fiber", "type", "source", "neighborhood", "tag", "status", "dpe", "minRating", "sort"]) {
      if (filters[key] && filters[key] !== d[key]) params.set(key, filters[key]);
    }
    if (filters.minSurface) params.set("minSurface", filters.minSurface);
    if (filters.favOnly) params.set("fav", "1");
    if (filters.priceDropOnly) params.set("drop", "1");
    if (filters.hideDiscarded) params.set("hideDiscarded", "1");
    if (filters.includeStale) params.set("stale", "1");
    const qs = params.toString();
    const next = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    try {
      window.history.replaceState(null, "", next);
    } catch {
      // Safari rate-limits history.replaceState() (100 calls / 30s)
    }
  };
  if (_urlWriteTimer) {
    clearTimeout(_urlWriteTimer);
    _urlWriteTimer = null;
  }
  if (immediate) {
    apply();
  } else {
    _urlWriteTimer = setTimeout(() => {
      _urlWriteTimer = null;
      apply();
    }, 250);
  }
}

export function filterListings(listings, filters, userState) {
  const q = (filters.q || "").trim().toLowerCase();
  const favSet = new Set(userState?.favorites || []);
  const statuses = userState?.statuses || {};
  const fiberChecks = userState?.fiber_checks || {};
  const minSurf = filters.minSurface !== "" ? Number(filters.minSurface) : null;

  return listings.filter((item) => {
    if (!filters.includeStale && item.stale) return false;
    if (filters.favOnly && !favSet.has(item.id)) return false;

    const status = statuses[item.id] || "nouveau";
    if (filters.hideDiscarded && status === "ecarte") return false;
    if (filters.status !== "all" && status !== filters.status) return false;

    if (filters.budgetActive) {
      if (item.price === null || item.price === undefined || item.price > filters.maxPrice) return false;
    }

    if (filters.walk !== "all") {
      const w = item.walk_min;
      if (filters.walk === "25" && (w === null || w === undefined || w > 25)) return false;
      if (filters.walk === "30" && (w === null || w === undefined || w > 30)) return false;
      if (filters.walk === "40" && (w === null || w === undefined || w > 40)) return false;
    }

    if (filters.furnished === "yes" && item.furnished !== true) return false;
    if (filters.furnished === "no" && item.furnished !== false) return false;

    if (filters.fiber === "confirmed" && item.fiber !== "confirmed") return false;
    if (filters.fiber === "arcep_deployed" && fiberChecks[item.id]?.status !== "deployed") return false;
    if (filters.fiber === "arcep_checked" && !fiberChecks[item.id]?.status) return false;

    if (filters.type !== "all") {
      const normType = (item.type || "").toUpperCase();
      if (filters.type === "STUDIO" && !normType.includes("STUDIO") && !normType.includes("T1")) return false;
      if (filters.type !== "STUDIO" && normType !== filters.type) return false;
    }

    if (minSurf !== null && Number.isFinite(minSurf)) {
      if (item.surface === null || item.surface === undefined || item.surface < minSurf) return false;
    }

    if (filters.source !== "all" && (item.source || "") !== filters.source) return false;
    if (filters.neighborhood && filters.neighborhood !== "all" && (item.neighborhood || "") !== filters.neighborhood) return false;
    if (filters.tag && filters.tag !== "all") {
      const itemTags = userState?.tags?.[item.id] || [];
      if (!itemTags.includes(filters.tag)) return false;
    }
    if (filters.priceDropOnly && !hasValidPriceDrop(item)) return false;

    if (filters.dpe && filters.dpe !== "all") {
      const letter = normalizeDpe(item.dpe);
      if (filters.dpe === "A-C" && (!letter || !["A", "B", "C"].includes(letter))) return false;
      if (filters.dpe === "A-D" && (!letter || !["A", "B", "C", "D"].includes(letter))) return false;
    }

    if (filters.minRating && filters.minRating !== "all") {
      const minR = Number(filters.minRating);
      const r = userState?.ratings?.[item.id] || 0;
      if (r < minR) return false;
    }

    if (q) {
      const haystack = [
        item.title,
        item.neighborhood,
        item.source,
        item.type,
        item.description,
        userState?.notes?.[item.id] || "",
        userState?.addresses?.[item.id] || "",
        ...(userState?.tags?.[item.id] || []),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

function relevanceScore(item, userState) {
  let score = 0;
  if (userState?.favorites?.includes(item.id)) score += 40;
  const st = userState?.statuses?.[item.id] || "nouveau";
  if (st === "ecarte") score -= 100;
  if (st === "dossier" || st === "visite_prevue") score += 25;
  if (item.price >= 480 && item.price <= 620) score += 22;
  else if (item.price && item.price < 480) score += 12;
  if (item.walk_min !== null && item.walk_min <= 28) score += 18;
  else if (item.walk_min !== null && item.walk_min <= 35) score += 8;
  if (item.fiber === "confirmed") score += 10;
  if (userState?.fiber_checks?.[item.id]?.status === "deployed") score += 12;
  if (item.furnished === true) score += 6;
  if (hasValidPriceDrop(item)) score += 8;
  return score;
}

export function sortListings(listings, sortKey, userState) {
  const arr = [...listings];
  arr.sort((a, b) => {
    switch (sortKey) {
      case "price_asc":
        return (a.price ?? 999999) - (b.price ?? 999999);
      case "price_desc":
        return (b.price ?? -1) - (a.price ?? -1);
      case "walk_asc":
        return (a.walk_min ?? 999) - (b.walk_min ?? 999);
      case "walk_desc":
        return (b.walk_min ?? -1) - (a.walk_min ?? -1);
      case "surface_desc":
        return (b.surface ?? -1) - (a.surface ?? -1);
      case "surface_asc":
        return (a.surface ?? 999999) - (b.surface ?? 999999);
      case "ppm_asc":
        return (pricePerSqm(a) ?? 999) - (pricePerSqm(b) ?? 999);
      case "ppm_desc":
        return (pricePerSqm(b) ?? -1) - (pricePerSqm(a) ?? -1);
      case "score_desc":
        return computeMatchScore(b, userState).score - computeMatchScore(a, userState).score;
      case "rating_desc":
        return (userState?.ratings?.[b.id] || 0) - (userState?.ratings?.[a.id] || 0);
      case "recent":
        return String(b.added_at || "").localeCompare(String(a.added_at || ""));
      default:
        return relevanceScore(b, userState) - relevanceScore(a, userState);
    }
  });
  return arr;
}

export function getUpcomingFollowUps(followUps, byId) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const weekAhead = new Date(today.getTime() + 7 * 86400_000);
  const items = [];
  for (const [id, iso] of Object.entries(followUps || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
    const d = new Date(`${iso}T00:00:00`);
    if (d <= weekAhead) {
      items.push({
        id,
        date: iso,
        overdue: d < today,
        today: d.getTime() === today.getTime(),
        listing: byId.get(id) || null,
      });
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}
