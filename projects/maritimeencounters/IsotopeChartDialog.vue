<script setup>
// Large lead isotope chart for the selected site, opened from its "Most similar mines"
// card. Each dot is one analysed sample placed by its lead isotope ratios: the site's
// own samples (black diamonds), the ores of its three closest mining sites (their
// colours, as on the map) and, faint, all other ores. The list on the right shows
// what is what: hover a row to pick its dots out, untick it to hide them.
import { computed, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import VueECharts from "vue-echarts";
import { use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { ScatterChart } from "echarts/charts";
import { GridComponent, TooltipComponent, DataZoomInsideComponent } from "echarts/components";
import { mapStore } from "@/stores/store";
import { maritimeencountersStore } from "./store";
import { MATCH_COLORS, SELECTED_COLOR, ORE_COLOR, ARTEFACT_COLOR } from "./isotopeColors";
import { download, chartSvg, chartPng, slug } from "./exportFigure";

use([CanvasRenderer, ScatterChart, GridComponent, TooltipComponent, DataZoomInsideComponent]);

const store = maritimeencountersStore();
const { isotopeData: data, showIsotopeChart } = storeToRefs(store);
const { selectedFeature } = storeToRefs(mapStore());

const chartRef = ref(null);
const yRatio = ref(1); // index in data.ratios: 1 = 207Pb/204Pb, 2 = 208Pb/204Pb
const hidden = ref(new Set(["artefacts"])); // groups switched off in the list
const view = ref(null); // { x: [from, to], y: [from, to] } shown, null = the focus

const site = computed(() => data.value?.sites[selectedFeature.value] ?? null);
const matches = computed(() => data.value?.matches[selectedFeature.value] ?? []);
const open = computed(() => showIsotopeChart.value && data.value && site.value && matches.value.length > 0);

const close = () => { showIsotopeChart.value = false; };

// Another site, or the other axis: start again from its focus.
watch([selectedFeature, yRatio], () => { view.value = null; });
// Nothing to chart for this site (e.g. a mining site was clicked): close.
watch(selectedFeature, () => { if (!matches.value.length) close(); });

// ---- The groups of samples, in the order of the list ----

const groups = computed(() => {
  const d = data.value;
  if (!open.value) return [];
  const rank = new Map(matches.value.map((m, i) => [m.mine_id, i]));
  const mines = matches.value.map((m, i) => ({
    key: `mine${i}`, label: d.sites[m.mine_id].name, rank: i + 1,
    color: MATCH_COLORS[i], symbol: "circle", samples: [], match: m,
  }));
  const own = { key: "site", label: site.value.name, color: SELECTED_COLOR, symbol: "diamond", samples: [] };
  const others = { key: "others", label: "Ores from all other mines", color: ORE_COLOR, symbol: "circle", samples: [] };
  const artefacts = { key: "artefacts", label: "Samples from other sites", color: ARTEFACT_COLOR, symbol: "emptyCircle", samples: [] };

  for (const s of d.ores) {
    (rank.has(s.site_id) ? mines[rank.get(s.site_id)] : others).samples.push(s);
  }
  for (const s of d.artefacts) {
    (s.site_id === selectedFeature.value ? own : artefacts).samples.push(s);
  }
  return [own, ...mines, others, artefacts];
});

const toggle = (key) => {
  const next = new Set(hidden.value);
  next.has(key) ? next.delete(key) : next.add(key);
  hidden.value = next;
};

// ---- View: what part of the chart is shown ----

// Smallest range shown per ratio, so a few close samples still have context.
const MIN_SPAN = [0.4, 0.08, 0.4];
const GRID = { left: 64, right: 20, top: 16, bottom: 48 };

const rangeOf = (values, minSpan) => {
  const lo = Math.min(...values), hi = Math.max(...values);
  const half = Math.max(hi - lo, minSpan) * 0.6;
  const mid = (lo + hi) / 2;
  return [mid - half, mid + half];
};

// The site's samples and its three mines' ores.
const focus = computed(() => {
  const near = groups.value.filter((g) => g.key === "site" || g.rank).flatMap((g) => g.samples);
  if (!near.length) return null;
  return {
    x: rangeOf(near.map((s) => s.ratios[0]), MIN_SPAN[0]),
    y: rangeOf(near.map((s) => s.ratios[yRatio.value]), MIN_SPAN[yRatio.value]),
  };
});

const shown = computed(() => view.value ?? focus.value);

// After scrolling or dragging in the chart, remember what it shows.
const onDataZoom = () => {
  const chart = chartRef.value;
  if (!chart) return;
  const width = chart.getWidth(), height = chart.getHeight();
  const [x0, y0] = chart.convertFromPixel({ gridIndex: 0 }, [GRID.left, height - GRID.bottom]);
  const [x1, y1] = chart.convertFromPixel({ gridIndex: 0 }, [width - GRID.right, GRID.top]);
  view.value = { x: [x0, x1], y: [y0, y1] };
};

const zoom = (factor) => {
  const scale = ([a, b]) => {
    const mid = (a + b) / 2, half = ((b - a) / 2) * factor;
    return [mid - half, mid + half];
  };
  view.value = { x: scale(shown.value.x), y: scale(shown.value.y) };
};

const resetView = () => { view.value = null; };

// ---- Chart ----

// Hovering a row in the list picks out its dots.
const highlight = (key) => chartRef.value?.dispatchAction({ type: "highlight", seriesId: key });
const unhighlight = (key) => chartRef.value?.dispatchAction({ type: "downplay", seriesId: key });

const escapeHtml = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const option = computed(() => {
  const d = data.value;
  if (!open.value || !shown.value) return {};
  const y = yRatio.value;

  const series = groups.value
    .filter((g) => !hidden.value.has(g.key))
    .map((g) => {
      const strong = g.key === "site" || g.rank;
      return {
        id: g.key,
        name: g.rank ? `${g.rank}. ${g.label}` : g.label,
        type: "scatter",
        symbol: g.symbol,
        symbolSize: g.key === "site" ? 15 : strong ? 11 : 7,
        z: g.key === "site" ? 5 : strong ? 4 : 2,
        data: g.samples.map((s) => ({ value: [s.ratios[0], s.ratios[y]], siteId: s.site_id, sampleId: s.id })),
        itemStyle: {
          color: g.color,
          opacity: strong ? 1 : 0.55,
          borderColor: g.symbol === "emptyCircle" ? g.color : "#ffffff",
          borderWidth: strong ? 2 : 1,
        },
        // Hovering a dot brings out all dots of its group and fades the rest.
        emphasis: { focus: "series", scale: 1.3 },
        blur: { itemStyle: { opacity: 0.12 } },
      };
    });

  const axis = (name) => ({
    name, nameLocation: "middle", scale: true,
    nameTextStyle: { color: "#444444", fontSize: 12 },
    // No labels at the zoomed edges: they land on odd values and collide with the ticks
    axisLabel: { color: "#666666", fontSize: 11, showMinLabel: false, showMaxLabel: false, formatter: (v) => +v.toFixed(3) },
    axisLine: { lineStyle: { color: "#cccccc" } },
    axisTick: { show: false },
    splitLine: { lineStyle: { color: "#eeeeee" } },
  });

  return {
    animation: false,
    grid: GRID,
    xAxis: { ...axis(d.ratios[0]), nameGap: 28 },
    yAxis: { ...axis(d.ratios[y]), nameGap: 48 },
    dataZoom: [
      { type: "inside", xAxisIndex: 0, filterMode: "none", startValue: shown.value.x[0], endValue: shown.value.x[1] },
      { type: "inside", yAxisIndex: 0, filterMode: "none", startValue: shown.value.y[0], endValue: shown.value.y[1] },
    ],
    tooltip: {
      trigger: "item",
      confine: true,
      formatter: (p) => {
        const s = d.sites[p.data.siteId];
        const group = groups.value.find((g) => g.key === p.seriesId);
        const kind = s.mine ? (group?.rank ? `Ore, mine ${group.rank}` : "Ore") : "Sample";
        return `<b>${escapeHtml(s.name)}</b><br>${kind} (analysis ${p.data.sampleId})<br>` +
          `${d.ratios[0]}: ${p.data.value[0].toFixed(3)}<br>${d.ratios[y]}: ${p.data.value[1].toFixed(3)}`;
      },
    },
    series,
  };
});

// ---- Saving the chart ----

// The chart as shown (same groups, axis and zoom), with its legend below it, since
// the list beside the chart on screen is not part of the image.
const SAVE_SIZE = { width: 900, height: 680 };
const saveOption = () => ({
  ...option.value,
  grid: { ...GRID, bottom: 120 },
  xAxis: { ...option.value.xAxis, nameGap: 30 },
  legend: {
    bottom: 10, left: GRID.left, right: GRID.right, itemGap: 18, itemWidth: 12, itemHeight: 12,
    textStyle: { color: "#191919", fontSize: 13 },
    data: option.value.series.map((s) => ({ name: s.name, icon: s.symbol === "diamond" ? "diamond" : s.symbol })),
  },
  series: option.value.series.map((s) => ({ ...s, emphasis: { disabled: true } })),
});

const saveChart = async (kind) => {
  const name = `lead_isotopes_${slug(site.value.name)}_${data.value.ratios[yRatio.value].replace("/", "-")}`;
  if (kind === "svg") {
    download(chartSvg(saveOption(), SAVE_SIZE.width, SAVE_SIZE.height), `${name}.svg`, "image/svg+xml");
  } else {
    download(await chartPng(saveOption(), SAVE_SIZE.width, SAVE_SIZE.height), `${name}.png`, "image/png");
  }
};
</script>

<template>
  <div v-if="open" class="iso-overlay" @click.self="close">
    <div class="iso-dialog" role="dialog" aria-labelledby="iso-title">
      <div class="iso-header">
        <h3 id="iso-title">Lead isotopes: {{ site.name }}</h3>
        <button class="iso-close" title="Close" @click="close">✕</button>
      </div>

      <div class="iso-body">
        <div class="iso-chart-column">
          <div class="iso-toolbar">
            <div class="iso-segment" role="group" aria-label="Vertical axis">
              <span class="iso-toolbar-label">Vertical axis</span>
              <button v-for="i in [1, 2]" :key="i" :class="{ active: yRatio === i }" @click="yRatio = i">
                {{ data.ratios[i] }}
              </button>
            </div>
            <div class="iso-zoom">
              <button title="Zoom in" @click="zoom(0.6)">+</button>
              <button title="Zoom out" @click="zoom(1 / 0.6)">−</button>
              <button class="iso-reset" @click="resetView">Reset view</button>
              <span class="iso-save">Save</span>
              <button class="iso-reset" title="Vector image, for print" @click="saveChart('svg')">SVG</button>
              <button class="iso-reset" title="Image" @click="saveChart('png')">PNG</button>
            </div>
          </div>
          <VueECharts ref="chartRef" class="iso-chart" :option="option" autoresize @datazoom="onDataZoom" />
          <div class="iso-hint">Scroll to zoom, drag to move. Hover a dot to see which sample it is.</div>
        </div>

        <div class="iso-side">
          <div class="iso-side-title">Show</div>
          <label v-for="g in groups" :key="g.key" class="iso-group"
            @mouseenter="highlight(g.key)" @mouseleave="unhighlight(g.key)">
            <input type="checkbox" :checked="!hidden.has(g.key)" @change="toggle(g.key)" />
            <span v-if="g.rank" class="iso-rank" :style="{ background: g.color }">{{ g.rank }}</span>
            <span v-else class="iso-swatch" :class="g.symbol" :style="{ '--c': g.color }"></span>
            <span class="iso-group-label">
              {{ g.label }}
              <span class="iso-group-count">
                {{ g.samples.length }} {{ g.key === "site" || g.key === "artefacts" ? "samples" : "ores" }}
              </span>
            </span>
          </label>

          <div class="iso-side-title">How to read it</div>
          <p class="iso-text">
            Each dot is one analysed sample. Samples with similar lead sit close together,
            so the nearer the black diamonds are to a mine's coloured dots, the more
            alike their lead is.
          </p>
          <p class="iso-text iso-muted">
            Lead from different mines can look alike, so a close match shows the metal
            could come from that mine, not that it does.
          </p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.iso-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10000;
}

.iso-dialog {
  background: #ffffff;
  border-radius: 10px;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.25);
  width: min(1040px, 94vw);
  max-height: 92vh;
  overflow: auto;
  padding: 18px 22px 20px;
  color: #191919;
}

.iso-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}

.iso-header h3 {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
}

.iso-close {
  border: none;
  background: none;
  font-size: 18px;
  color: #666666;
  cursor: pointer;
  width: 32px;
  height: 32px;
  border-radius: 6px;
}

.iso-close:hover {
  background: #f0f0f0;
}

.iso-body {
  display: flex;
  gap: 22px;
}

.iso-chart-column {
  flex: 1;
  min-width: 0;
}

.iso-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.iso-toolbar-label {
  font-size: 12px;
  color: #666666;
  margin-right: 4px;
}

.iso-segment,
.iso-zoom {
  display: flex;
  align-items: center;
  gap: 4px;
}

.iso-segment button,
.iso-zoom button {
  border: 1px solid #d0d0d0;
  background: #ffffff;
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 12px;
  color: #444444;
  cursor: pointer;
  min-width: 32px;
}

.iso-zoom button {
  font-size: 15px;
  line-height: 1;
  padding: 5px 10px;
}

.iso-save {
  font-size: 12px;
  color: #666666;
  margin-left: 10px;
}

.iso-zoom .iso-reset {
  font-size: 12px;
}

.iso-segment button.active {
  border-color: #191919;
  color: #191919;
  font-weight: 600;
}

.iso-segment button:hover,
.iso-zoom button:hover {
  background: #f3f3f3;
}

.iso-chart {
  width: 100%;
  height: 480px;
}

.iso-hint {
  font-size: 12px;
  color: #777777;
}

.iso-side {
  width: 260px;
  flex-shrink: 0;
  font-size: 13px;
}

.iso-side-title {
  font-weight: 600;
  margin: 6px 0 8px;
}

.iso-side-title:not(:first-child) {
  margin-top: 18px;
}

.iso-group {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 6px;
  border-radius: 6px;
  cursor: pointer;
}

.iso-group:hover {
  background: #f3f3f3;
}

.iso-rank {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 12px;
  color: #191919; /* white would be under 3:1 on the orange and aqua */
  flex-shrink: 0;
}

.iso-swatch {
  width: 22px;
  height: 22px;
  flex-shrink: 0;
  position: relative;
}

.iso-swatch::after {
  content: "";
  position: absolute;
  inset: 6px;
  background: var(--c);
  border-radius: 50%;
}

.iso-swatch.diamond::after {
  border-radius: 1px;
  transform: rotate(45deg);
}

.iso-swatch.emptyCircle::after {
  background: none;
  border: 1.5px solid var(--c);
}

.iso-group-label {
  line-height: 1.25;
}

.iso-group-count {
  display: block;
  font-size: 11px;
  color: #777777;
}

.iso-text {
  font-size: 12px;
  line-height: 1.5;
  color: #444444;
  margin: 0 0 8px;
}

.iso-muted {
  color: #777777;
}

@media screen and (max-width: 800px) {
  .iso-body {
    flex-direction: column;
  }

  .iso-side {
    width: auto;
  }

  .iso-chart {
    height: 360px;
  }
}
</style>
