import { PACKINOX, esc, formatPrice, formatWalk, getListingCoords, walkBadgeTone } from "./utils.js";

// Bounding box around Chalon-sur-Saône (South / Packinox to Citadelle / Centre)
const BOUNDS = {
  minLat: 46.758,
  maxLat: 46.797,
  minLon: 4.822,
  maxLon: 4.878,
};

const W = 680;
const H = 480;

function project(lat, lon) {
  const x = ((lon - BOUNDS.minLon) / (BOUNDS.maxLon - BOUNDS.minLon)) * W;
  const y = ((BOUNDS.maxLat - lat) / (BOUNDS.maxLat - BOUNDS.minLat)) * H;
  return { x, y };
}

function metersToPxX(meters) {
  const metersPerDegLon = 111320 * Math.cos((PACKINOX.lat * Math.PI) / 180);
  const degLon = meters / metersPerDegLon;
  return (degLon / (BOUNDS.maxLon - BOUNDS.minLon)) * W;
}

// Simplified Saône river trace through Chalon-sur-Saône
const SAONE_PATH_COORDS = [
  [46.797, 4.868],
  [46.790, 4.865],
  [46.784, 4.863],
  [46.780, 4.860],
  [46.775, 4.855],
  [46.770, 4.853],
  [46.764, 4.855],
  [46.758, 4.859],
];

const LANDMARKS = [
  { label: "Gare", lat: 46.7814, lon: 4.8431 },
  { label: "Saint-Cosme", lat: 46.7785, lon: 4.8435 },
  { label: "Centre / Beaune", lat: 46.7828, lon: 4.8527 },
  { label: "Île St-Laurent", lat: 46.7801, lon: 4.8615 },
  { label: "Citadelle", lat: 46.7852, lon: 4.8518 },
  { label: "Saint-Rémy", lat: 46.7645, lon: 4.8375 },
  { label: "Bellevue", lat: 46.7720, lon: 4.8410 },
];

export function renderChalonMap(listings, userState, activeId = null, { zoom = 1, hoverId = null } = {}) {
  const center = project(PACKINOX.lat, PACKINOX.lon);
  const r20 = metersToPxX(1250);
  const r30 = metersToPxX(1875);
  const r40 = metersToPxX(2500);

  const safeZoom = Math.max(1, Math.min(2.6, Number(zoom) || 1));
  const vbW = W / safeZoom;
  const vbH = H / safeZoom;
  const vbX = Math.max(0, Math.min(W - vbW, center.x - vbW / 2));
  const vbY = Math.max(0, Math.min(H - vbH, center.y - vbH / 2));

  const riverD = SAONE_PATH_COORDS.map(([lat, lon], idx) => {
    const p = project(lat, lon);
    return `${idx === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }).join(" ");

  const plotted = [];
  for (const item of listings) {
    const coord = getListingCoords(item, userState);
    if (!coord) continue;
    const p = project(coord.lat, coord.lon);
    if (p.x < 12 || p.x > W - 12 || p.y < 12 || p.y > H - 12) continue;
    plotted.push({ item, x: p.x, y: p.y, exact: Boolean(coord.exact) });
  }

  const pinsSvg = plotted
    .map(({ item, x, y, exact }) => {
      const isFav = userState?.favorites?.includes(item.id);
      const isActive = item.id === activeId;
      const isHover = item.id === hoverId;
      const tone = walkBadgeTone(item.walk_min);
      const fill = isFav
        ? "#C23636"
        : tone === "ok"
          ? "#1A5E3B"
          : tone === "info"
            ? "#1A4B80"
            : "#5A6B66";
      const radius = (isActive || isHover ? 9 : exact ? 7 : 6) / Math.sqrt(safeZoom);
      return `
        <g class="map-pin${isActive || isHover ? " is-active" : ""}" transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})" data-open-id="${esc(item.id)}" data-pin-id="${esc(item.id)}" tabindex="0" role="button" aria-label="${esc(item.title)} — ${esc(formatPrice(item.price))} — ${esc(formatWalk(item.walk_min))}">
          <title>${esc(item.title)} (${formatPrice(item.price)} · ${formatWalk(item.walk_min)})</title>
          ${isActive || isHover ? `<circle cx="0" cy="0" r="${(radius + 5).toFixed(1)}" fill="${fill}" opacity="0.22"/>` : ""}
          <circle cx="0" cy="0" r="${radius.toFixed(1)}" fill="${fill}" stroke="#FFFFFF" stroke-width="${isActive || isHover ? 2.6 : 1.7}"/>
        </g>
      `;
    })
    .join("");

  const landmarksSvg = LANDMARKS.map((lm) => {
    const p = project(lm.lat, lm.lon);
    return `<text x="${p.x.toFixed(1)}" y="${(p.y + 4).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="600" style="fill:var(--ink-muted);pointer-events:none;">${esc(lm.label)}</text>`;
  }).join("");

  return {
    plottedCount: plotted.length,
    svg: `
      <svg class="map-svg" viewBox="${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}" role="img" aria-label="Carte des quartiers de Chalon-sur-Saône autour d'Alfa Laval Packinox">
        <defs>
          <pattern id="subtle-grid" width="34" height="34" patternUnits="userSpaceOnUse">
            <path d="M 34 0 L 0 0 0 34" fill="none" stroke-width="0.6" opacity="0.55" style="stroke:var(--border);"/>
          </pattern>
        </defs>
        <rect width="${W}" height="${H}" style="fill:var(--bg-canvas);"/>
        <rect width="${W}" height="${H}" fill="url(#subtle-grid)"/>

        <!-- Saône river -->
        <path d="${riverD}" fill="none" stroke="#9FC4D1" stroke-width="18" stroke-linecap="round" stroke-linejoin="round" opacity="0.45"/>
        <path d="${riverD}" fill="none" stroke="#7AAEC0" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.5"/>

        <!-- Walk radius rings around Packinox -->
        <circle cx="${center.x.toFixed(1)}" cy="${center.y.toFixed(1)}" r="${r40.toFixed(1)}" fill="none" stroke-width="1.2" stroke-dasharray="5 5" style="stroke:var(--warn-border);"/>
        <circle cx="${center.x.toFixed(1)}" cy="${center.y.toFixed(1)}" r="${r30.toFixed(1)}" fill="none" stroke-width="1.2" stroke-dasharray="4 4" style="stroke:var(--info-border);"/>
        <circle cx="${center.x.toFixed(1)}" cy="${center.y.toFixed(1)}" r="${r20.toFixed(1)}" fill-opacity="0.32" stroke-width="1.3" stroke-dasharray="3 3" style="fill:var(--accent-soft);stroke:var(--accent);"/>

        <text x="${center.x.toFixed(1)}" y="${(center.y + r20 - 6).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="600" style="fill:var(--accent);">~20 min</text>
        <text x="${center.x.toFixed(1)}" y="${(center.y + r30 - 6).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="600" style="fill:var(--info-ink);">~30 min</text>
        <text x="${center.x.toFixed(1)}" y="${(center.y + r40 - 6).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="600" style="fill:var(--warn-ink);">~40 min</text>

        ${landmarksSvg}
        ${pinsSvg}

        <!-- Packinox HQ pin -->
        <g transform="translate(${center.x.toFixed(1)}, ${center.y.toFixed(1)})">
          <circle r="11" stroke="#FFFFFF" stroke-width="2.5" style="fill:var(--accent);"/>
          <circle r="3.5" fill="#FFFFFF"/>
          <rect x="-46" y="-31" width="92" height="17" rx="8.5" style="fill:var(--ink-primary);"/>
          <text x="0" y="-19.5" text-anchor="middle" font-size="9.5" font-weight="700" style="fill:var(--bg-surface);">Packinox (Travail)</text>
        </g>
      </svg>
    `,
  };
}
