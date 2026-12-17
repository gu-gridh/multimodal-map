import API_ENDPOINTS from "./apiConfig";

// Site type (resource) -> `type` of the download endpoint, for the resources
// that come from a table of their own (see site_data_types.py in the backend).
export const SITE_TYPE_RESOURCES = {
  "Radiocarbon": "radiocarbon_dates",
  "Findspot": "individual_samples",
  "Metalwork": "metalwork",
  "Metal Analysis": "metal_analysis",
  "aDNA": "dna_samples",
  "Samples": "new_samples",
  "Boat": "boats",
  "Late Neolithic House": "lnhouses",
  "Landing Point": "landing_points",
};

const save = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

/**
 * Downloads the records of the given resources (site type texts) in one file:
 * a ZIP with one CSV per resource, or one JSON file with a key per resource.
 * bbox ("min_lng,min_lat,max_lng,max_lat") and years are optional.
 * Throws an Error with a readable message when nothing can be downloaded.
 */
export async function downloadResources({ resources, format, bbox = null, years = null }) {
  const types = resources.map((r) => SITE_TYPE_RESOURCES[r]).filter(Boolean);
  if (types.length === 0) throw new Error("Select at least one resource.");

  const params = { download_format: format, type: types.join(",") };
  if (bbox) params.in_bbox = bbox;
  if (years) {
    params.min_year = years[0];
    params.max_year = years[1];
  }

  const res = await fetch(`${API_ENDPOINTS.DATA}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Token ${sessionStorage.getItem("authToken")}` },
  });
  // The endpoint answers 400 with an empty body when no record matches (CSV).
  if (res.status === 400) throw new Error("No records match this selection.");
  if (!res.ok) throw new Error(`The download failed (server error ${res.status}). Please try again later.`);

  const stamp = new Date().toISOString().slice(0, 10);
  if (format === "csv") {
    save(await res.blob(), `maritime_encounters_${stamp}.zip`);
    return;
  }
  const data = await res.json();
  if (Object.keys(data).length === 0) throw new Error("No records match this selection.");
  save(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), `maritime_encounters_${stamp}.json`);
}

// "2083 BC", "50 AD" - as on the time slider.
export const yearLabel = (year) => (year < 0 ? `${Math.abs(year)} BC` : `${year} AD`);
