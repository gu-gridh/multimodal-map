// Lead isotope similarity data for the similarity page (SimilarityView.vue): fetched
// once from /isotope_matches/ (see the backend's isotope_matching.py) and kept in the
// store, plus the summaries the page shows and downloads.
import API_ENDPOINTS from "./apiConfig";
import { maritimeencountersStore } from "./store";

const waitForAuthToken = () =>
  new Promise((resolve) => {
    const check = () => {
      const token = sessionStorage.getItem("authToken");
      token ? resolve(token) : setTimeout(check, 100);
    };
    check();
  });

// One fetch per "close within" setting (store.closeWithin), kept for switching back.
const fetched = new Map();

const coord = (value, pos, neg) => `${Math.abs(value).toFixed(2)}°${value >= 0 ? pos : neg}`;

// Several mines can share a name (IBERLID names some outcrops only by their region,
// e.g. "Baleares"). Those get their coordinates added, so a chart or table never shows
// two rows that look the same. Sites are handled the same way.
const disambiguateNames = (data) => {
  const byName = new Map();
  for (const site of Object.values(data.sites)) {
    const key = `${site.mine}|${site.name}`;
    byName.set(key, (byName.get(key) || 0) + 1);
  }
  for (const site of Object.values(data.sites)) {
    if (byName.get(`${site.mine}|${site.name}`) > 1) {
      site.name = `${site.name} (${coord(site.lat, "N", "S")}, ${coord(site.lng, "E", "W")})`;
    }
  }
  return data;
};

// The data for a "close within" setting (in analytical errors), fetched on first use and
// put in the store when it is still the setting asked for.
export const ensureIsotopeData = (maxDistance) => {
  const store = maritimeencountersStore();
  const value = maxDistance ?? store.closeWithin;
  if (!fetched.has(value)) {
    const request = (async () => {
      const token = await waitForAuthToken();
      const url = `${API_ENDPOINTS.ISOTOPE_MATCHES}?max_distance=${value}`;
      const res = await fetch(url, { headers: { Authorization: `Token ${token}` } });
      if (!res.ok) throw new Error(`Failed to fetch isotope matches: ${res.status}`);
      return disambiguateNames(await res.json());
    })();
    request.catch(() => fetched.delete(value)); // try again next time
    fetched.set(value, request);
  }
  return fetched.get(value).then((data) => {
    if (store.closeWithin === value) store.isotopeData = data;
    return data;
  });
};

// A match is close when within meta.max_distance analytical errors. The same rule everywhere.
export const isClose = (data, distance) => distance <= data.meta.max_distance;

// How many ore regions a site is consistent with, as the map colours it.
export const categoryOf = (n) => (n === 0 ? "none" : n === 1 ? "one" : n <= 3 ? "few" : "many");

// Everything the page shows, from the data.
export const summarize = (data) => {
  // Artefact sites: { id, name, region, lat, lng, matches, consistent, nearest, closeMines, category }
  const sites = Object.entries(data.matches).map(([id, matches]) => {
    const consistent = data.consistent[id] || [];
    return {
      id: Number(id), ...data.sites[id], matches, consistent,
      nearest: data.nearest_region[id] || null,
      closeMines: data.close_mines[id] || [],
      category: categoryOf(consistent.length),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  // Ore regions: their mines, and the sites consistent with them (alone, or with others)
  const regionMap = new Map();
  const regionOf = (name) => {
    if (!regionMap.has(name)) regionMap.set(name, { name, mines: [], ores: 0, only: [], shared: [] });
    return regionMap.get(name);
  };
  for (const [id, site] of Object.entries(data.sites)) if (site.mine) regionOf(site.region).mines.push(Number(id));
  for (const ore of data.ores) regionOf(data.sites[ore.site_id].region).ores += 1;
  for (const s of sites) {
    for (const c of s.consistent) regionOf(c.region)[s.consistent.length === 1 ? "only" : "shared"].push(s.id);
  }
  const nRegions = new Map(sites.map((s) => [s.id, s.consistent.length]));
  for (const r of regionMap.values()) r.shared.sort((a, b) => nRegions.get(a) - nRegions.get(b));
  const regions = [...regionMap.values()].sort((a, b) =>
    (b.only.length + b.shared.length) - (a.only.length + a.shared.length) || b.only.length - a.only.length
    || a.name.localeCompare(b.name));

  // Mines: how many sites have one of their ores close (count), and for how many sites the
  // mine is the closest of all and close (best)
  const mineSites = new Map(), mineBest = new Map();
  for (const s of sites) {
    for (const m of s.closeMines) mineSites.set(m, (mineSites.get(m) || 0) + 1);
    const top = s.matches[0];
    if (top && isClose(data, top.distance)) mineBest.set(top.mine_id, (mineBest.get(top.mine_id) || 0) + 1);
  }
  const mines = Object.entries(data.sites)
    .filter(([, s]) => s.mine)
    .map(([id, s]) => ({ id: Number(id), ...s, count: mineSites.get(Number(id)) || 0, best: mineBest.get(Number(id)) || 0 }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  // Site country (columns) x ore region (rows): sites consistent with the region. A site
  // consistent with several regions counts in each of their rows.
  const countries = [...new Set(sites.map((s) => s.region))];
  const table = new Map();
  for (const s of sites) {
    for (const c of s.consistent) {
      if (!table.has(c.region)) table.set(c.region, new Map());
      const row = table.get(c.region);
      row.set(s.region, (row.get(s.region) || 0) + 1);
    }
  }
  const sitesIn = (country) => sites.filter((s) => s.region === country).length;
  countries.sort((a, b) => sitesIn(b) - sitesIn(a) || a.localeCompare(b));
  const provinces = regions.filter((r) => table.has(r.name)).map((r) => r.name);
  const noneByCountry = new Map(countries.map((c) => [c, sites.filter((s) => s.region === c && s.category === "none").length]));

  const counts = { one: 0, few: 0, many: 0, none: 0 };
  for (const s of sites) counts[s.category] += 1;

  return { sites, regions, mines, counts, regionTable: { countries, provinces, table, noneByCountry } };
};

// ---- CSV ----

const csvCell = (v) => {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (header, rows) =>
  [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";

// One row per site with analyses: the ore regions it is consistent with, and its three closest mines.
export const matchesCsv = (data, summary) => {
  const header = ["site_id", "site_name", "site_country", "site_lat", "site_lng", "site_samples",
    "consistent_regions_count", "consistent_regions", "nearest_region_if_none", "nearest_region_distance"];
  for (let i = 1; i <= 3; i++) {
    header.push(`mine_${i}_id`, `mine_${i}_name`, `mine_${i}_region`, `mine_${i}_lat`, `mine_${i}_lng`,
      `mine_${i}_distance`, `mine_${i}_samples_within`);
  }
  const rows = summary.sites.map((s) => {
    const samples = s.matches[0]?.samples ?? "";
    const row = [s.id, s.name, s.region, s.lat, s.lng, samples, s.consistent.length,
      s.consistent.map((c) => `${c.region} (${c.samples_within}/${samples} samples)`).join("; "),
      s.nearest?.region ?? "", s.nearest?.distance ?? ""];
    for (let i = 0; i < 3; i++) {
      const m = s.matches[i];
      const mine = m && data.sites[m.mine_id];
      row.push(...(m ? [m.mine_id, mine.name, mine.region, mine.lat, mine.lng, m.distance, m.samples_within]
        : ["", "", "", "", "", "", ""]));
    }
    return row;
  });
  return toCsv(header, rows);
};

// Every sample used, with its ratios.
export const samplesCsv = (data) => {
  const header = ["analysis_id", "kind", "site_id", "site_name", "region", ...data.ratios];
  const row = (kind) => (s) => {
    const site = data.sites[s.site_id];
    return [s.id, kind, s.site_id, site.name, site.region, ...s.ratios];
  };
  return toCsv(header, [...data.artefacts.map(row("artefact")), ...data.ores.map(row("ore"))]);
};

// The region table: ore regions x site countries.
export const regionCsv = (summary) => {
  const { countries, provinces, table, noneByCountry } = summary.regionTable;
  const rows = provinces.map((p) => [p, ...countries.map((c) => table.get(p).get(c) || 0)]);
  rows.push(["No ore region", ...countries.map((c) => noneByCountry.get(c) || 0)]);
  return toCsv(["ore_region", ...countries], rows);
};

// The parameters behind the numbers, to cite with the figures.
export const methodText = (data) =>
  `Lead isotope similarity, Maritime Encounters (${new Date().toISOString().slice(0, 10)})\n\n` +
  `Ratios: ${data.ratios.join(", ")}.\n` +
  `Each ratio is divided by its analytical error (${data.meta.relative_error * 100}% of its value); ` +
  `the distance between two samples is the Euclidean distance over the three ratios, in analytical errors.\n` +
  `An ore sample is close to a site's sample when within ${data.meta.max_distance} analytical errors.\n` +
  `A site is consistent with an ore region (the province of the mining sites) when at least one of its ` +
  `samples is close to an ore sample from that region. Ores of different regions overlap, so a site is ` +
  `often consistent with several regions; this shows where its metal could come from, not where it did.\n` +
  `Samples: ${data.meta.artefact_samples} from sites, ${data.meta.ore_samples} ores from mining sites.` +
  (data.meta.excluded_samples.length
    ? ` Left out for impossible ratio values: analyses ${data.meta.excluded_samples.join(", ")}.\n`
    : "\n");
