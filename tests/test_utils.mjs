import assert from "node:assert/strict";
import {
  arcepMapUrl,
  buildContactTemplate,
  computeMarketStats,
  computeMatchScore,
  computeNeighborhoodStats,
  defaultFilters,
  directionsUrl,
  esc,
  estimateRealBudget,
  filterListings,
  findPotentialDuplicates,
  getListingPhotos,
  hasValidPriceDrop,
  normalizeDpe,
  pricePerSqm,
  safeUrl,
  sortListings,
  writeFiltersToUrl,
} from "../web/js/utils.js";

const sample = [
  {
    id: "a",
    title: "T2 Saint-Cosme fibre",
    type: "T2",
    price: 550,
    surface: 40,
    walk_min: 20,
    furnished: true,
    fiber: "confirmed",
    source: "Citya",
    neighborhood: "Saint-Cosme",
    previous_price: 600,
    stale: false,
  },
  {
    id: "b",
    title: "Studio centre",
    type: "Studio",
    price: 480,
    surface: 22,
    walk_min: 35,
    furnished: false,
    fiber: "unknown",
    source: "Bien'ici",
    neighborhood: "Centre",
    stale: false,
  },
  {
    id: "c",
    title: "Vieille annonce",
    type: "T3",
    price: 750,
    surface: 65,
    walk_min: 25,
    furnished: false,
    fiber: "unknown",
    source: "Orpi",
    neighborhood: "Gare",
    stale: true,
  },
];

const state = { favorites: ["a"], statuses: { a: "a_voir" }, notes: {}, fiber_checks: {} };

// Escaping & URL safety
assert.equal(esc('<script>"x"</script>'), "&lt;script&gt;&quot;x&quot;&lt;/script&gt;");
assert.equal(safeUrl("javascript:alert(1)"), "");
assert.equal(safeUrl("https://example.com/a"), "https://example.com/a");

// Price per sqm & drop
assert.equal(pricePerSqm(sample[0]), 13.75);
assert.equal(hasValidPriceDrop(sample[0]), 50);
assert.equal(hasValidPriceDrop(sample[1]), 0);

// ARCEP link requires exact coord
assert.equal(arcepMapUrl({ lat: 46.77, lon: 4.85, exact: false }), null);
assert.match(arcepMapUrl({ lat: 46.7748, lon: 4.8569, exact: true }), /macartefibre\.arcep\.fr/);

// Filtering
const base = defaultFilters();
assert.equal(filterListings(sample, base, state).length, 2);
assert.equal(filterListings(sample, { ...base, includeStale: true }, state).length, 3);
assert.equal(filterListings(sample, { ...base, walk: "25" }, state).length, 1);
assert.equal(filterListings(sample, { ...base, furnished: "yes" }, state).length, 1);
assert.equal(filterListings(sample, { ...base, priceDropOnly: true }, state).length, 1);
assert.equal(filterListings(sample, { ...base, budgetActive: true, maxPrice: 500 }, state).length, 1);
assert.equal(filterListings(sample, { ...base, favOnly: true }, state).length, 1);

// Sorting
assert.equal(sortListings(sample.slice(0, 2), "price_asc", state)[0].id, "b");
assert.equal(sortListings(sample.slice(0, 2), "walk_asc", state)[0].id, "a");
assert.equal(sortListings(sample.slice(0, 2), "surface_desc", state)[0].id, "a");

// Safari history.replaceState rate-limit safety
let replaceCalls = 0;
globalThis.window = {
  location: { pathname: "/", hash: "" },
  history: {
    replaceState() {
      replaceCalls += 1;
      throw new Error("SecurityError: Attempt to use history.replaceState() more than 100 times per 30 seconds");
    },
  },
};
assert.doesNotThrow(() => writeFiltersToUrl({ ...base, q: "gare" }, { immediate: true }));
assert.equal(replaceCalls, 1);

// Real scraped price_drop_amount / price_drop_from detection
assert.equal(hasValidPriceDrop({ price: 520, price_drop_from: 560, stale: false }), 40);
assert.equal(hasValidPriceDrop({ price: 520, price_drop_amount: 35, stale: false }), 35);

// Match score & market stats
const scoreA = computeMatchScore({ ...sample[0], dpe: "B" }, state);
assert.ok(scoreA.score >= 80 && scoreA.score <= 99);
assert.ok(scoreA.reasons.length >= 3);
const stats = computeMarketStats(sample.slice(0, 2));
assert.equal(stats.count, 2);
assert.equal(stats.minPrice, 480);
assert.equal(stats.medianPrice, 515);
assert.equal(stats.under25Count, 1);
assert.equal(stats.dropCount, 1);

// DPE, photos, directions & contact templates
assert.equal(normalizeDpe(" c "), "C");
assert.equal(normalizeDpe("invalid"), null);
assert.deepEqual(getListingPhotos({ photo: "https://a.com/1.jpg", photos: ["https://a.com/1.jpg", "https://a.com/2.jpg", "javascript:bad"] }), [
  "https://a.com/1.jpg",
  "https://a.com/2.jpg",
]);
assert.match(directionsUrl(sample[0], state), /google\.com\/maps\/dir/);
assert.match(buildContactTemplate(sample[0], "initial"), /Packinox/);
assert.match(buildContactTemplate(sample[0], "visit"), /visite/i);
assert.match(buildContactTemplate(sample[0], "followup"), /relancer/i);

// DPE & rating filters
assert.equal(filterListings([{ ...sample[0], dpe: "B" }, { ...sample[1], dpe: "F" }], { ...base, dpe: "A-C" }, state).length, 1);
assert.equal(filterListings(sample, { ...base, minRating: "4" }, { ...state, ratings: { a: 5, b: 2 } }).length, 1);

// Real budget simulator
const b1 = estimateRealBudget({ price: 550, surface: 40, furnished: true, dpe: "C" });
assert.equal(b1.depositMonths, 2);
assert.equal(b1.deposit, 1100);
assert.equal(b1.agencyFee, 440);
assert.equal(b1.monthlyTotal, 550 + 65 + 30 + 15);

// Duplicate detector
const dups = findPotentialDuplicates(sample[0], [
  ...sample,
  { id: "a-dup", title: "T2 doublon", price: 560, surface: 41, stale: false },
]);
assert.equal(dups.length, 1);
assert.equal(dups[0].id, "a-dup");

// Neighborhood stats & tag / hideDiscarded filters
const nbStats = computeNeighborhoodStats(sample);
assert.equal(nbStats.length, 2);
assert.equal(filterListings(sample, { ...base, neighborhood: "Centre" }, state).length, 1);
assert.equal(filterListings(sample, { ...base, tag: "Calme" }, { ...state, tags: { a: ["Calme"] } }).length, 1);
assert.equal(filterListings(sample, { ...base, hideDiscarded: true }, { ...state, statuses: { b: "ecarte" } }).length, 1);

console.log("ALL test_utils.mjs checks passed!");
