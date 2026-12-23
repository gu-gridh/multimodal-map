<script setup>
// Map of the similarity page. With nothing picked it is an overview: every site with
// lead isotope analyses, coloured by how many ore regions it is consistent with (see
// isotopeData.summarize), and every mine with ore analyses. Picking a site draws a line
// to the closest mine of each ore region it is consistent with (thicker: more of its
// samples fit); a region, lines from the sites consistent with it to their closest mine
// there; a mine, lines to the sites it has a close ore for.
//
// What is drawn is first built as a "figure" (lines and points), which is rendered here
// with Leaflet and by exportFigure.js for the downloads, so they match the screen.
import { computed, onMounted, onBeforeUnmount, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { mapStore } from "@/stores/store";
import { maritimeencountersStore } from "./store";
import { summarize } from "./isotopeData";
import { CATEGORIES, CATEGORY, REGION_COLOR, SELECTED_COLOR, ARTEFACT_COLOR } from "./isotopeColors";

const { isotopeData: data, selectedRegion } = storeToRefs(maritimeencountersStore());
const { selectedFeature } = storeToRefs(mapStore());

const mapEl = ref(null);
let map = null;
const layer = L.layerGroup();

const summary = computed(() => (data.value ? summarize(data.value) : null));

const FADED = 0.15;

const escapeHtml = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// ---- The figure: what the map shows ----

const siteTooltip = (s) => {
  const what = s.consistent.length
    ? `Consistent with ${plural(s.consistent.length, "ore region")}: ` +
      escapeHtml(s.consistent.slice(0, 4).map((c) => c.region).join(", ")) + (s.consistent.length > 4 ? ", …" : "")
    : `No ore region close (nearest: ${escapeHtml(s.nearest?.region)}, ${s.nearest?.distance} errors)`;
  return `<b>${escapeHtml(s.name)}</b> (${escapeHtml(s.region)})<br>${what}`;
};

const sitePoint = (s, { faded = false, r = 5 } = {}) => {
  const c = CATEGORY[s.category];
  return {
    siteId: s.id, lat: s.lat, lng: s.lng, r, fill: c.fill, stroke: c.stroke,
    strokeWidth: s.category === "none" ? 1.5 : 1, opacity: faded ? FADED : 1, tooltip: siteTooltip(s),
  };
};

const minePoint = (m, { faded = false, picked = false, r } = {}) => ({
  siteId: m.id, lat: m.lat, lng: m.lng, r: r ?? (picked ? 5 : 3),
  fill: picked ? REGION_COLOR : ARTEFACT_COLOR, stroke: "#ffffff", strokeWidth: picked ? 1.5 : 0.5,
  opacity: faded ? FADED : picked ? 1 : 0.8,
  tooltip: `<b>${escapeHtml(m.name)}</b> (mine, ${escapeHtml(m.region)})<br>` +
    (m.count ? `Has an ore close to ${plural(m.count, "site")}` : "No ore close to any site"),
});

const figure = computed(() => {
  const d = data.value, sum = summary.value;
  if (!d || !sum) return null;
  const picked = d.sites[selectedFeature.value] ? Number(selectedFeature.value) : null;
  const site = picked != null && !d.sites[picked].mine ? sum.sites.find((s) => s.id === picked) : null;
  const mine = picked != null && d.sites[picked].mine ? sum.mines.find((m) => m.id === picked) : null;
  const region = !site && !mine && selectedRegion.value
    ? sum.regions.find((r) => r.name === selectedRegion.value) : null;

  const lines = [];
  let points, legend, focus;
  const categoryLegend = (keys) => CATEGORIES.filter((c) => keys.includes(c.key)).map((c) => ({
    kind: c.key === "none" ? "ring" : "dot", color: c.key === "none" ? c.stroke : c.fill, edge: c.stroke,
    label: `Site: ${c.label}`,
  }));

  if (site) {
    const close = new Set(site.closeMines);
    points = [
      ...sum.mines.map((m) => minePoint(m, { faded: !close.has(m.id), picked: close.has(m.id) })),
      ...sum.sites.filter((s) => s.id !== site.id).map((s) => sitePoint(s, { faded: true })),
    ];
    focus = [site, ...sum.mines.filter((m) => close.has(m.id))];
    const samples = site.matches[0]?.samples || 1;
    for (const c of site.consistent) {
      const m = d.sites[c.mine_id];
      const share = c.samples_within / samples;
      lines.push({ a: [site.lat, site.lng], b: [m.lat, m.lng], color: REGION_COLOR,
        width: 1.5 + 3 * share, opacity: 0.45 + 0.5 * share });
      points.push({ ...minePoint({ id: c.mine_id, ...m, count: 0 }, { picked: true, r: 7 }),
        tooltip: `<b>${escapeHtml(m.name)}</b><br>Closest mine in ${escapeHtml(c.region)}: ` +
          `${c.samples_within} of ${samples} samples close (${c.distance} errors)` });
    }
    if (!close.size && site.matches[0]) {
      // Nothing close: show the closest mine anyway, as a dashed line
      const nearest = d.sites[site.matches[0].mine_id];
      lines.push({ a: [site.lat, site.lng], b: [nearest.lat, nearest.lng], color: SELECTED_COLOR, width: 1.5, dash: "5 5" });
      points.push({ ...minePoint({ id: site.matches[0].mine_id, ...nearest, count: 0 }, { picked: true }),
        fill: "#ffffff", stroke: REGION_COLOR, strokeWidth: 2 });
      focus.push(nearest);
    }
    points.push({ ...sitePoint(site, { r: 8 }), stroke: SELECTED_COLOR, strokeWidth: 2.5 });
    legend = [
      ...categoryLegend([site.category]).map((l) => ({ ...l, label: site.name })),
      ...(close.size ? [
        { kind: "line", color: REGION_COLOR, label: `To the closest mine of each of its ${plural(site.consistent.length, "ore region")} (thicker: more samples fit)` },
        { kind: "dot", color: REGION_COLOR, r: 3, label: `${plural(close.size, "mine")} with an ore within ${d.meta.max_distance} errors` },
      ] : [{ kind: "ring", color: REGION_COLOR, label: `Closest mine (${site.matches[0]?.distance} errors, not close)` }]),
      { kind: "dot", color: ARTEFACT_COLOR, r: 3, label: "Other mines" },
    ];
  } else if (mine) {
    const near = sum.sites.filter((s) => s.closeMines.includes(mine.id));
    const nearIds = new Set(near.map((s) => s.id));
    for (const s of near) {
      lines.push({ a: [s.lat, s.lng], b: [mine.lat, mine.lng], color: REGION_COLOR, width: 1.2, opacity: 0.4 });
    }
    points = [
      ...sum.mines.filter((m) => m.id !== mine.id).map((m) => minePoint(m, { faded: true })),
      ...sum.sites.map((s) => sitePoint(s, { faded: !nearIds.has(s.id) })),
      { ...minePoint(mine, { picked: true, r: 8 }), stroke: SELECTED_COLOR, strokeWidth: 2 },
    ];
    focus = [mine, ...near];
    legend = [
      { kind: "dot", color: REGION_COLOR, label: `${mine.name}: an ore close to ${plural(near.length, "site")}` },
      { kind: "line", color: REGION_COLOR, label: "Line: to a site with a sample close to one of its ores" },
      ...categoryLegend([...new Set(near.map((s) => s.category))]),
    ];
  } else if (region) {
    const mines = new Set(region.mines);
    const consistent = new Set([...region.only, ...region.shared]);
    points = [
      ...sum.mines.map((m) => minePoint(m, { faded: !mines.has(m.id), picked: mines.has(m.id) })),
      ...sum.sites.map((s) => sitePoint(s, { faded: !consistent.has(s.id) })),
    ];
    focus = [...sum.mines.filter((m) => mines.has(m.id)), ...sum.sites.filter((s) => consistent.has(s.id))];
    // Shared sites first, thin and light, so the sites with only this region stay on top
    const only = new Set(region.only);
    for (const s of sum.sites.filter((x) => consistent.has(x.id)).sort((a, b) => only.has(a.id) - only.has(b.id))) {
      const c = s.consistent.find((x) => x.region === region.name);
      const m = d.sites[c.mine_id];
      lines.push(only.has(s.id)
        ? { a: [s.lat, s.lng], b: [m.lat, m.lng], color: CATEGORY.one.fill, width: 2.2, opacity: 0.9 }
        : { a: [s.lat, s.lng], b: [m.lat, m.lng], color: CATEGORY.few.fill, width: 1, opacity: 0.3 });
    }
    legend = [
      { kind: "dot", color: REGION_COLOR, label: `Mines in ${region.name}` },
      { kind: "line", color: CATEGORY.one.fill, label: "Line: to its closest mine here, the only consistent region" },
      { kind: "line", color: CATEGORY.few.fill, label: "Line: one of several consistent regions" },
      ...categoryLegend(["one", "few", "many"]).map((l, i) => ({
        ...l, label: [`Site consistent with ${region.name} only`, "Site consistent with it and 1–2 other regions",
          "Site consistent with it and 3 or more other regions"][i],
      })),
    ];
  } else {
    points = [...sum.mines.map((m) => minePoint(m)), ...sum.sites.map((s) => sitePoint(s))];
    focus = points;
    legend = [
      ...categoryLegend(["one", "few", "many", "none"]).map((l) => ({
        ...l, label: l.label.replace("Site: ", "Site consistent with "),
      })),
      { kind: "dot", color: ARTEFACT_COLOR, r: 3, label: "Mine with ore analyses" },
    ];
    legend[3].label = "Site with no ore region close";
  }
  // Faded points first, so the ones that matter are drawn on top
  points.sort((a, b) => (a.opacity >= 1) - (b.opacity >= 1));
  return { lines, points, legend, focus, picked: Boolean(site || mine || region) };
});

// ---- Leaflet ----

const render = () => {
  layer.clearLayers();
  const f = figure.value;
  if (!map || !f) return;
  for (const l of f.lines) {
    L.polyline([l.a, l.b], { color: l.color, weight: l.width, opacity: l.opacity ?? 1, dashArray: l.dash, interactive: false })
      .addTo(layer);
  }
  for (const p of f.points) {
    const style = { radius: p.r, color: p.stroke, weight: p.strokeWidth, fillColor: p.fill, fillOpacity: p.opacity, opacity: p.opacity };
    const marker = p.label
      ? L.marker([p.lat, p.lng], {
        icon: L.divIcon({
          className: "similarity-label-icon",
          html: `<span style="width:${p.r * 2}px;height:${p.r * 2}px;background:${p.fill};color:${p.labelColor};` +
            `border:${p.strokeWidth}px solid ${p.stroke};opacity:${p.opacity};font-size:${p.r + 2}px">${escapeHtml(p.label)}</span>`,
          iconSize: [p.r * 2, p.r * 2],
        }),
      })
      : L.circleMarker([p.lat, p.lng], style);
    marker.bindTooltip(p.tooltip, { direction: "top", offset: [0, -p.r] });
    marker.on("click", () => { selectedFeature.value = p.siteId; });
    marker.addTo(layer);
  }
};

// Room taken by the controls on the left and the details on the right.
const padding = () => {
  const mapBox = mapEl.value.getBoundingClientRect();
  const left = document.querySelector(".similarity-controls")?.getBoundingClientRect();
  const right = document.querySelector(".similarity-details")?.getBoundingClientRect();
  const leftPad = left ? Math.max(0, left.right - mapBox.left) : 0;
  const rightPad = right && right.width ? Math.max(0, mapBox.right - right.left) : 0;
  return { paddingTopLeft: [leftPad + 40, 80], paddingBottomRight: [rightPad + 40, 80] };
};

const fit = () => {
  const f = figure.value;
  if (!map || !f || !f.focus.length) return;
  // Wait for the details panel to open or close before measuring it.
  setTimeout(() => map.fitBounds(L.latLngBounds(f.focus.map((p) => [p.lat, p.lng])), { ...padding(), maxZoom: 7 }), 50);
};

watch(figure, render);
watch([selectedFeature, selectedRegion, () => data.value], fit);

onMounted(() => {
  map = L.map(mapEl.value, { zoomControl: false, center: [50, 5], zoom: 4, minZoom: 3 });
  L.control.zoom({ position: "bottomright" }).addTo(map);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, minZoom: 3, crossOrigin: "anonymous", // so the map can be saved as PNG
    attribution: "© OpenStreetMap contributors",
  }).addTo(map);
  layer.addTo(map);
  render();
  fit();
});

onBeforeUnmount(() => { map?.remove(); map = null; });

// For the downloads: the figure in this map's pixel coordinates.
defineExpose({
  exportFigure: () => {
    const f = figure.value;
    const size = map.getSize();
    // Leave out what the controls on the left cover: it is not seen on screen either.
    const mapBox = mapEl.value.getBoundingClientRect();
    const controls = document.querySelector(".similarity-controls")?.getBoundingClientRect();
    const left = controls ? Math.min(Math.max(0, Math.round(controls.right - mapBox.left) + 10), size.x - 200) : 0;
    return {
      width: size.x, height: size.y,
      crop: { x: left, y: 0, width: size.x - left, height: size.y },
      project: (lat, lng) => { const p = map.latLngToContainerPoint([lat, lng]); return [p.x, p.y]; },
      lines: f.lines, points: f.points, legend: f.legend,
    };
  },
  container: () => mapEl.value,
});
</script>

<template>
  <div ref="mapEl" class="similarity-map"></div>
  <div v-if="figure" class="similarity-legend">
    <span v-for="item in figure.legend" :key="item.label" class="similarity-legend-item">
      <span class="similarity-legend-mark" :class="item.kind"
        :style="{ '--c': item.color, '--e': item.edge || '#ffffff', '--r': `${(item.r || 5) * 2}px` }">{{ item.number }}</span>
      {{ item.label }}
    </span>
  </div>
</template>

<style scoped>
.similarity-map {
  width: 100%;
  height: 100%;
}

:deep(.similarity-label-icon) {
  background: none !important;
  border: none !important;
}

:deep(.similarity-label-icon span) {
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  box-sizing: border-box;
  font-weight: 700;
  font-family: Helvetica, Arial, sans-serif;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
}

.similarity-legend {
  position: absolute;
  bottom: 20px;
  left: calc(50% + 100px);
  transform: translateX(-50%);
  z-index: 1000;
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  max-width: 560px;
  background: rgba(255, 255, 255, 0.95);
  border-radius: 8px;
  padding: 8px 12px;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
  font-size: 12px;
  color: #191919;
}

.similarity-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.similarity-legend-mark {
  width: var(--r);
  height: var(--r);
  min-width: 8px;
  min-height: 8px;
  border-radius: 50%;
  background: var(--c);
  border: 1px solid var(--e);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 700;
  color: #191919;
  box-sizing: border-box;
}

.similarity-legend-mark.line {
  width: 20px;
  min-height: 3px;
  height: 3px;
  border: none;
  border-radius: 2px;
}

.similarity-legend-mark.ring {
  background: #ffffff;
  border: 1.5px solid var(--c);
}
</style>
