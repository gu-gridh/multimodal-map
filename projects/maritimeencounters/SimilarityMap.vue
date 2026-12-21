<script setup>
// Map of the similarity page. With nothing selected it is an overview: every site with
// lead isotope analyses (filled when its closest mine is a close match) and every mine
// with ore analyses, sized by how many sites it is the close best match for. Selecting
// a site draws lines to its three closest mines; selecting a mine, lines from the sites
// it is the close best match for.
//
// What is drawn is first built as a "figure" (lines and points), which is rendered here
// with Leaflet and by exportFigure.js for the downloads, so they match the screen.
import { computed, onMounted, onBeforeUnmount, ref, toRaw, watch } from "vue";
import { storeToRefs } from "pinia";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { mapStore } from "@/stores/store";
import { maritimeencountersStore } from "./store";
import { summarize, isClose } from "./isotopeData";
import { MATCH_COLORS, SELECTED_COLOR, ORE_COLOR } from "./isotopeColors";

const { isotopeData: data } = storeToRefs(maritimeencountersStore());
const { selectedFeature } = storeToRefs(mapStore());

const mapEl = ref(null);
let map = null;
const layer = L.layerGroup();

const summary = computed(() => (data.value ? summarize(data.value) : null));

const SITE_COLOR = SELECTED_COLOR;
const MINE_COLOR = MATCH_COLORS[0];
const mineRadius = (count) => 4 + 2.2 * Math.sqrt(count);

const escapeHtml = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---- The figure: what the map shows ----

const sitePoint = (s, faded) => ({
  siteId: s.id, lat: s.lat, lng: s.lng, r: 5,
  fill: s.close ? SITE_COLOR : "#ffffff", stroke: s.close ? "#ffffff" : SITE_COLOR,
  strokeWidth: s.close ? 1 : 1.5, opacity: faded ? 0.2 : 1,
  tooltip: `<b>${escapeHtml(s.name)}</b><br>Closest mine: ${escapeHtml(data.value.sites[s.best.mine_id].name)}` +
    ` (${s.close ? "close" : "weak"} match)`,
});

const minePoint = (m, faded) => (m.count > 0
  ? {
    siteId: m.id, lat: m.lat, lng: m.lng, r: mineRadius(m.count), fill: MINE_COLOR, stroke: "#ffffff",
    strokeWidth: 1, opacity: faded ? 0.2 : 0.9, label: m.count >= 3 && !faded ? String(m.count) : null,
    labelColor: "#ffffff",
    tooltip: `<b>${escapeHtml(m.name)}</b> (mine, ${escapeHtml(m.region)})<br>Close best match for ${m.count} site(s)`,
  }
  : {
    siteId: m.id, lat: m.lat, lng: m.lng, r: 3, fill: ORE_COLOR, stroke: "#ffffff", strokeWidth: 0.5,
    opacity: faded ? 0.2 : 0.9,
    tooltip: `<b>${escapeHtml(m.name)}</b> (mine, ${escapeHtml(m.region)})<br>Not the close best match for any site`,
  });

const figure = computed(() => {
  const d = data.value, sum = summary.value;
  if (!d || !sum) return null;
  const selected = d.sites[selectedFeature.value] ? Number(selectedFeature.value) : null;
  const selectedSite = selected != null && !d.sites[selected].mine ? sum.sites.find((s) => s.id === selected) : null;
  const selectedMine = selected != null && d.sites[selected].mine ? sum.mines.find((m) => m.id === selected) : null;
  const faded = Boolean(selectedSite || selectedMine);

  const lines = [];
  const points = [
    ...sum.mines.filter((m) => m.count === 0).map((m) => minePoint(m, faded)),
    ...sum.sites.map((s) => sitePoint(s, faded)),
    ...sum.mines.filter((m) => m.count > 0).map((m) => minePoint(m, faded)),
  ];
  let legend;

  if (selectedSite) {
    selectedSite.matches.forEach((m, i) => {
      const mine = d.sites[m.mine_id];
      lines.push({ a: [selectedSite.lat, selectedSite.lng], b: [mine.lat, mine.lng], color: MATCH_COLORS[i], width: 2.5, dash: "6 5" });
      points.push({
        siteId: m.mine_id, lat: mine.lat, lng: mine.lng, r: 10, fill: MATCH_COLORS[i], stroke: "#ffffff", strokeWidth: 2,
        label: String(i + 1), labelColor: SELECTED_COLOR,
        tooltip: `<b>${i + 1}. ${escapeHtml(mine.name)}</b> (${escapeHtml(mine.region)})<br>` +
          `${isClose(d, m.distance) ? "Close" : "Weak"} match: ${m.distance} analytical errors`,
      });
    });
    points.push({ ...sitePoint(selectedSite, false), r: 8, fill: SITE_COLOR, stroke: "#ffffff", strokeWidth: 2 });
    legend = [
      { kind: "dot", color: SITE_COLOR, label: selectedSite.name },
      ...selectedSite.matches.map((m, i) => ({ kind: "dot", color: MATCH_COLORS[i], number: String(i + 1), r: 7,
        label: `${d.sites[m.mine_id].name} (${isClose(d, m.distance) ? "close" : "weak"})` })),
    ];
  } else if (selectedMine) {
    const matched = sum.sites.filter((s) => s.close && s.best.mine_id === selectedMine.id);
    for (const s of matched) {
      lines.push({ a: [s.lat, s.lng], b: [selectedMine.lat, selectedMine.lng], color: MINE_COLOR, width: 1.5, opacity: 0.6 });
      points.push(sitePoint(s, false));
    }
    points.push({ ...minePoint({ ...selectedMine, count: Math.max(selectedMine.count, 1) }, false),
      label: String(selectedMine.count), fill: selectedMine.count ? MINE_COLOR : ORE_COLOR });
    legend = [
      { kind: "dot", color: MINE_COLOR, label: `${selectedMine.name}: close best match for ${matched.length} site(s)` },
      { kind: "dot", color: SITE_COLOR, label: "Site" },
    ];
  } else {
    legend = [
      { kind: "dot", color: SITE_COLOR, label: "Site, closest mine is a close match" },
      { kind: "ring", color: SITE_COLOR, label: "Site, only weak matches" },
      { kind: "dot", color: MINE_COLOR, r: 7, label: "Mine, size = sites it is the close best match for" },
      { kind: "dot", color: ORE_COLOR, r: 3, label: "Mine, best match for no site" },
    ];
  }
  return { lines, points, legend, selectedSite, selectedMine };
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
  if (!map || !f) return;
  let latLngs;
  if (f.selectedSite) latLngs = [f.selectedSite, ...f.selectedSite.matches.map((m) => data.value.sites[m.mine_id])];
  else if (f.selectedMine) latLngs = f.points.filter((p) => p.opacity >= 1 || p.siteId === f.selectedMine.id);
  else latLngs = f.points;
  if (!latLngs.length) return;
  // Wait for the details panel to open or close before measuring it.
  setTimeout(() => map.fitBounds(L.latLngBounds(latLngs.map((p) => [p.lat, p.lng])), { ...padding(), maxZoom: 7 }), 50);
};

watch(figure, render);
watch([selectedFeature, () => data.value], fit);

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
        :style="{ '--c': item.color, '--r': `${(item.r || 5) * 2}px` }">{{ item.number }}</span>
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
  border: 1px solid #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 700;
  color: #191919;
  box-sizing: border-box;
}

.similarity-legend-mark.ring {
  background: #ffffff;
  border: 1.5px solid var(--c);
}
</style>
