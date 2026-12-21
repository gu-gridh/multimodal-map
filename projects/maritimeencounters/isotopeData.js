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

let loading = null;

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

// The data, fetched on first use; later calls get the same.
export const ensureIsotopeData = () => {
  const store = maritimeencountersStore();
  if (store.isotopeData) return Promise.resolve(store.isotopeData);
  if (!loading) {
    loading = (async () => {
      const token = await waitForAuthToken();
      const res = await fetch(API_ENDPOINTS.ISOTOPE_MATCHES, { headers: { Authorization: `Token ${token}` } });
      if (!res.ok) throw new Error(`Failed to fetch isotope matches: ${res.status}`);
      store.isotopeData = disambiguateNames(await res.json());
      return store.isotopeData;
    })().finally(() => { loading = null; });
  }
  return loading;
};

// A site counts for a mine when that mine is its closest match and the match is close,
// i.e. within meta.max_distance analytical errors. The same rule everywhere on the page.
export const isClose = (data, distance) => distance <= data.meta.max_distance;

// Everything the overview shows, from the data.
export const summarize = (data) => {
  const sites = [];   // artefact sites with matches: { id, name, region, lat, lng, best, close }
  const mineCounts = new Map(); // mine id -> sites whose close best match it is
  for (const [id, matches] of Object.entries(data.matches)) {
    const site = data.sites[id];
    const best = matches[0];
    const close = isClose(data, best.distance);
    sites.push({ id: Number(id), ...site, best, close, matches });
    if (close) mineCounts.set(best.mine_id, (mineCounts.get(best.mine_id) || 0) + 1);
  }
  sites.sort((a, b) => a.name.localeCompare(b.name));

  const mines = Object.entries(data.sites)
    .filter(([, s]) => s.mine)
    .map(([id, s]) => ({ id: Number(id), ...s, count: mineCounts.get(Number(id)) || 0 }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  // Mine region (province) x site region (country): sites with a close best match.
  const countries = [...new Set(sites.map((s) => s.region))];
  const table = new Map(); // province -> Map(country -> count)
  for (const s of sites) {
    if (!s.close) continue;
    const province = data.sites[s.best.mine_id].region;
    if (!table.has(province)) table.set(province, new Map());
    const row = table.get(province);
    row.set(s.region, (row.get(s.region) || 0) + 1);
  }
  const total = (m) => [...m.values()].reduce((a, b) => a + b, 0);
  const countryTotal = (c) => [...table.values()].reduce((a, row) => a + (row.get(c) || 0), 0)
    + sites.filter((s) => !s.close && s.region === c).length;
  countries.sort((a, b) => countryTotal(b) - countryTotal(a));
  const provinces = [...table.keys()].sort((a, b) => total(table.get(b)) - total(table.get(a)));
  const weakByCountry = new Map(countries.map((c) => [c, sites.filter((s) => !s.close && s.region === c).length]));

  return {
    sites,
    mines,
    matchedMines: mines.filter((m) => m.count > 0),
    closeCount: sites.filter((s) => s.close).length,
    regionTable: { countries, provinces, table, weakByCountry },
  };
};

// ---- CSV ----

const csvCell = (v) => {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (header, rows) =>
  [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";

// One row per site with analyses: its three closest mines.
export const matchesCsv = (data, summary) => {
  const header = ["site_id", "site_name", "site_country", "site_lat", "site_lng", "site_samples"];
  for (let i = 1; i <= 3; i++) {
    header.push(`mine_${i}_id`, `mine_${i}_name`, `mine_${i}_region`, `mine_${i}_lat`, `mine_${i}_lng`,
      `mine_${i}_distance`, `mine_${i}_samples_within`);
  }
  header.push("best_match_close");
  const rows = summary.sites.map((s) => {
    const row = [s.id, s.name, s.region, s.lat, s.lng, s.best.samples];
    for (let i = 0; i < 3; i++) {
      const m = s.matches[i];
      const mine = m && data.sites[m.mine_id];
      row.push(...(m ? [m.mine_id, mine.name, mine.region, mine.lat, mine.lng, m.distance, m.samples_within]
        : ["", "", "", "", "", "", ""]));
    }
    row.push(s.close ? "yes" : "no");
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

// The region table: mine provinces x site countries.
export const regionCsv = (summary) => {
  const { countries, provinces, table, weakByCountry } = summary.regionTable;
  const rows = provinces.map((p) => [p, ...countries.map((c) => table.get(p).get(c) || 0)]);
  rows.push(["No close match", ...countries.map((c) => weakByCountry.get(c) || 0)]);
  return toCsv(["mine_region", ...countries], rows);
};

// The parameters behind the numbers, to cite with the figures.
export const methodText = (data) =>
  `Lead isotope similarity, Maritime Encounters (${new Date().toISOString().slice(0, 10)})\n\n` +
  `Ratios: ${data.ratios.join(", ")}.\n` +
  `Each ratio is divided by its analytical error (${data.meta.relative_error * 100}% of its value); ` +
  `the distance between two samples is the Euclidean distance over the three ratios, in analytical errors.\n` +
  `The distance between a site and a mine is that of their closest pair of samples.\n` +
  `A match is "close" when within ${data.meta.max_distance} analytical errors. A site counts for a mine ` +
  `when that mine is its closest match and the match is close.\n` +
  `Samples: ${data.meta.artefact_samples} from sites, ${data.meta.ore_samples} ores from mining sites.` +
  (data.meta.excluded_samples.length
    ? ` Left out for impossible ratio values: analyses ${data.meta.excluded_samples.join(", ")}.\n`
    : "\n");
