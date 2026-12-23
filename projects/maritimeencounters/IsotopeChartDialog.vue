<script setup>
// Large lead isotope chart for the picked site, opened from its details. By default two
// panels, as in lead isotope papers: 207Pb/204Pb and 208Pb/204Pb against 206Pb/204Pb; or
// one of them. Each dot is one analysed sample: the site's own (black diamonds) and either
//  - the ores of the regions it is consistent with (orange, each region outlined and named;
//    the outlines hold 95% of a region's ores, isotopeEllipses.js), or
//  - the ores of its three closest mines (numbered and coloured),
// and in grey all other ores. The list on the right shows what is what: hover a row to
// pick it out, untick it to hide it.
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import VueECharts from "vue-echarts";
import { use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { ScatterChart, CustomChart } from "echarts/charts";
import { GridComponent, TooltipComponent, DataZoomInsideComponent, LegendComponent } from "echarts/components";
import { mapStore } from "@/stores/store";
import { maritimeencountersStore } from "./store";
import { SELECTED_COLOR, ORE_COLOR, ARTEFACT_COLOR, REGION_COLOR, MATCH_COLORS } from "./isotopeColors";
import { isClose } from "./isotopeData";
import { ellipse, extent } from "./isotopeEllipses";
import { download, chartSvg, chartPng, slug } from "./exportFigure";

use([CanvasRenderer, ScatterChart, CustomChart, GridComponent, TooltipComponent, DataZoomInsideComponent, LegendComponent]);

const store = maritimeencountersStore();
const { isotopeData: data, showIsotopeChart } = storeToRefs(store);
const { selectedFeature } = storeToRefs(mapStore());

// What is compared with the site: "regions" it is consistent with, or its three closest "mines".
const mode = ref("regions");
// Vertical axis of each panel, as indexes in data.ratios (x is always 0: 206Pb/204Pb).
const AXES = [{ key: "both", panels: [1, 2] }, { key: "207", panels: [1] }, { key: "208", panels: [2] }];
const axes = ref("both");
const panels = computed(() => AXES.find((a) => a.key === axes.value).panels);
const REGION_TEXT = "#a2440f"; // orange too light for text: a darker step of it

const chartRef = ref(null);
const chartBox = ref(null);
const width = ref(760);
const hidden = ref(new Set(["artefacts"])); // groups switched off in the list
const view = ref(null); // { x: [from, to], y: [[from, to], [from, to]] } shown, null = the focus
const hovered = ref(null); // key of the group hovered in the list: its outlines are drawn too
// Outlined from the start: the regions that fit the most samples. More would hide each other.
const OUTLINED = 3;

const site = computed(() => data.value?.sites[selectedFeature.value] ?? null);
const consistent = computed(() => data.value?.consistent[selectedFeature.value] ?? []);
const nearest = computed(() => data.value?.nearest_region[selectedFeature.value] ?? null);
const samples = computed(() => data.value?.matches[selectedFeature.value]?.[0]?.samples ?? 0);
const open = computed(() => showIsotopeChart.value && data.value && site.value && !site.value.mine
  && Boolean(data.value.matches[selectedFeature.value]));

const close = () => { showIsotopeChart.value = false; };

watch(selectedFeature, () => { view.value = null; if (!open.value) close(); });
watch([mode, axes], () => { view.value = null; });

// The chart's width, for laying out the two panels.
let observer = null;
watch(chartBox, (el) => {
  observer?.disconnect();
  if (!el) return;
  observer = new ResizeObserver(() => { width.value = el.clientWidth || width.value; });
  observer.observe(el);
});
onBeforeUnmount(() => observer?.disconnect());

// ---- Ore regions: samples and outlines ----

const regionOres = computed(() => {
  const d = data.value;
  const out = new Map();
  if (!d) return out;
  for (const s of d.ores) {
    const r = d.sites[s.site_id].region;
    if (!out.has(r)) out.set(r, []);
    out.get(r).push(s);
  }
  return out;
});

// region -> { ratio index: outline against 206Pb/204Pb }
const outlines = computed(() => {
  const out = new Map();
  for (const [region, ores] of regionOres.value) {
    out.set(region, Object.fromEntries([1, 2].map((y) => [y, ellipse(ores.map((s) => [s.ratios[0], s.ratios[y]]))])));
  }
  return out;
});

// ---- The groups, in the order of the list ----

const groups = computed(() => {
  const d = data.value;
  if (!open.value) return [];
  const id = Number(selectedFeature.value);
  const own = { key: "site", label: site.value.name, kind: "site", samples: d.artefacts.filter((s) => s.site_id === id) };
  const artefacts = { key: "artefacts", label: "Samples from other sites", kind: "artefacts",
    samples: d.artefacts.filter((s) => s.site_id !== id) };
  if (mode.value === "mines") {
    const matches = d.matches[id] || [];
    const rank = new Map(matches.map((m, i) => [m.mine_id, i]));
    const mines = matches.map((m, i) => ({
      key: `mine${i}`, label: `${i + 1}. ${d.sites[m.mine_id].name}`, kind: "mine", rank: i + 1,
      color: MATCH_COLORS[i], match: m, samples: d.ores.filter((s) => s.site_id === m.mine_id),
    }));
    const others = { key: "others", label: "Ores from all other mines", kind: "others", regions: null,
      samples: d.ores.filter((s) => !rank.has(s.site_id)) };
    return [own, ...mines, others, artefacts];
  }
  const picked = consistent.value.length ? consistent.value : nearest.value ? [{ ...nearest.value, nearestOnly: true }] : [];
  const regions = picked.map((c, i) => ({
    key: `region:${c.region}`, label: c.region, kind: "region", regions: [c.region], info: c, outlined: i < OUTLINED,
    samples: regionOres.value.get(c.region) || [],
  }));
  const pickedNames = new Set(picked.map((c) => c.region));
  const otherNames = [...regionOres.value.keys()].filter((r) => !pickedNames.has(r)).sort();
  const others = { key: "others", label: "Other ore regions", kind: "others", regions: otherNames,
    samples: otherNames.flatMap((r) => regionOres.value.get(r)) };
  return [own, ...regions, others, artefacts];
});

const outlinedCount = computed(() => groups.value.filter((g) => g.outlined).length);

const toggle = (key) => {
  const next = new Set(hidden.value);
  next.has(key) ? next.delete(key) : next.add(key);
  hidden.value = next;
};

// ---- Layout and view ----

const GAP = 72;
const layout = (w, n, bottom = 48) => {
  const left = 62, right = 16, top = 22;
  const panel = Math.max(120, (w - left - right - GAP * (n - 1)) / n);
  return Array.from({ length: n }, (_, i) => ({ left: left + i * (panel + GAP), top, bottom, width: panel }));
};

// Smallest range shown per ratio, so a few close samples still have context.
const MIN_SPAN = [0.4, 0.08, 0.4];
const rangeOf = (values, minSpan) => {
  const lo = Math.min(...values), hi = Math.max(...values);
  const half = Math.max(hi - lo, minSpan) * 0.6;
  const mid = (lo + hi) / 2;
  return [mid - half, mid + half];
};

// The site's samples, and the outlines of the regions it is consistent with or the ores
// of its three closest mines.
const focus = computed(() => {
  const own = groups.value.find((g) => g.key === "site");
  if (!own?.samples.length) return null;
  const shapes = groups.value.filter((g) => g.kind === "region" && g.outlined)
    .map((g) => outlines.value.get(g.label)).filter(Boolean);
  const near = [...own.samples, ...groups.value.filter((g) => g.kind === "mine").flatMap((g) => g.samples)];
  const xs = [...near.map((s) => s.ratios[0]), ...shapes.flatMap((o) => (o[1] ? extent(o[1], 0) : []))];
  return {
    x: rangeOf(xs, MIN_SPAN[0]),
    y: panels.value.map((yr) => rangeOf(
      [...near.map((s) => s.ratios[yr]), ...shapes.flatMap((o) => (o[yr] ? extent(o[yr], 1) : []))],
      MIN_SPAN[yr])),
  };
});

const shown = computed(() => view.value ?? focus.value);

// After scrolling or dragging in the chart, remember what it shows.
const onDataZoom = () => {
  const chart = chartRef.value;
  if (!chart) return;
  const height = chart.getHeight();
  const grids = layout(chart.getWidth(), panels.value.length);
  const corners = grids.map((g, p) => [
    chart.convertFromPixel({ gridIndex: p }, [g.left, height - g.bottom]),
    chart.convertFromPixel({ gridIndex: p }, [g.left + g.width, g.top]),
  ]);
  view.value = {
    x: [corners[0][0][0], corners[0][1][0]],
    y: corners.map(([lo, hi]) => [lo[1], hi[1]]),
  };
};

const zoom = (factor) => {
  const scale = ([a, b]) => {
    const mid = (a + b) / 2, half = ((b - a) / 2) * factor;
    return [mid - half, mid + half];
  };
  view.value = { x: scale(shown.value.x), y: shown.value.y.map(scale) };
};

const resetView = () => { view.value = null; };

// ---- Chart ----

// Hovering a row in the list picks out its dots and outlines in both panels.
const highlight = (g) => {
  hovered.value = g.key;
  // After the outline series exist
  setTimeout(() => chartRef.value?.dispatchAction({ type: "highlight", seriesName: g.label }), 0);
};
const unhighlight = (g) => {
  chartRef.value?.dispatchAction({ type: "downplay", seriesName: g.label });
  hovered.value = null;
};

const escapeHtml = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const STYLE = {
  site: { color: SELECTED_COLOR, symbol: "diamond", size: 14, z: 6, opacity: 1, border: "#ffffff" },
  region: { color: REGION_COLOR, symbol: "circle", size: 8, z: 4, opacity: 0.9, border: "#ffffff" },
  others: { color: ORE_COLOR, symbol: "circle", size: 6, z: 2, opacity: 0.6, border: "#ffffff" },
  artefacts: { color: ARTEFACT_COLOR, symbol: "emptyCircle", size: 6, z: 3, opacity: 0.7, border: ARTEFACT_COLOR },
  mine: { color: null, symbol: "circle", size: 11, z: 4, opacity: 1, border: "#ffffff" }, // colour: the mine's rank
};

// Outlines of a group's regions in one panel, as a custom series.
const outlineSeries = (g, p) => {
  const items = g.regions.map((r) => ({ region: r, pts: outlines.value.get(r)?.[panels.value[p]] })).filter((i) => i.pts);
  if (!items.length) return null;
  const strong = g.kind === "region";
  return {
    id: `${g.key}|outline|${p}`, name: g.label, type: "custom", xAxisIndex: p, yAxisIndex: p,
    clip: true, z: strong ? 3 : 1, silent: false,
    data: items.map((i) => ({ value: [i.pts[0][0], i.pts[0][1]], region: i.region })),
    renderItem: (params, api) => {
      const pts = items[params.dataIndex].pts.map((q) => api.coord(q));
      const top = pts.reduce((a, q) => (q[1] < a[1] ? q : a), pts[0]);
      return {
        type: "group",
        children: [
          { type: "polygon", shape: { points: pts },
            style: { fill: strong ? "rgba(244,114,48,0.08)" : "none", stroke: strong ? REGION_COLOR : "#b4b4b4",
              lineWidth: strong ? 1.5 : 1 } },
          { type: "text", x: top[0], y: top[1] - 3,
            style: { text: items[params.dataIndex].region, fill: strong ? REGION_TEXT : "#8a8a8a",
              fontSize: strong ? 12 : 10, fontWeight: strong ? "bold" : "normal", align: "center", verticalAlign: "bottom" } },
        ],
      };
    },
    emphasis: { focus: "series" },
    blur: { itemStyle: { opacity: 0.15 } },
  };
};

const panelSeries = (g, p) => {
  const st = STYLE[g.kind];
  const yr = panels.value[p];
  const dots = {
    id: `${g.key}|${p}`, name: g.label, type: "scatter", xAxisIndex: p, yAxisIndex: p,
    symbol: st.symbol, symbolSize: st.size, z: st.z, clip: true,
    data: g.samples.map((s) => ({ value: [s.ratios[0], s.ratios[yr]], siteId: s.site_id, sampleId: s.id })),
    itemStyle: { color: g.color ?? st.color, opacity: st.opacity, borderColor: st.border,
      borderWidth: g.kind === "site" || g.kind === "mine" ? 1.5 : 1 },
    emphasis: { focus: "series", scale: 1.3 },
    // The site's own samples stay when something else is picked out: they are what it is compared with
    blur: { itemStyle: { opacity: g.kind === "site" ? 1 : 0.12 } },
  };
  const outlined = g.kind === "region" && (g.outlined || hovered.value === g.key);
  const outline = outlined || (g.kind === "others" && g.regions && hovered.value === g.key) ? outlineSeries(g, p) : null;
  return outline ? [outline, dots] : [dots];
};

const option = computed(() => {
  const d = data.value;
  if (!open.value || !shown.value) return {};
  const n = panels.value.length;
  const grids = layout(width.value, n);
  const series = groups.value.filter((g) => !hidden.value.has(g.key))
    .flatMap((g) => panels.value.flatMap((_, p) => panelSeries(g, p)));

  const axis = (name, p) => ({
    gridIndex: p, name, nameLocation: "middle", scale: true,
    nameTextStyle: { color: "#444444", fontSize: 12 },
    // No labels at the zoomed edges: they land on odd values and collide with the ticks
    axisLabel: { color: "#666666", fontSize: 11, showMinLabel: false, showMaxLabel: false, formatter: (v) => +v.toFixed(3) },
    axisLine: { lineStyle: { color: "#cccccc" } },
    axisTick: { show: false },
    splitLine: { lineStyle: { color: "#eeeeee" } },
  });

  return {
    animation: false,
    grid: grids,
    xAxis: panels.value.map((_, p) => ({ ...axis(d.ratios[0], p), nameGap: 28 })),
    yAxis: panels.value.map((yr, p) => ({ ...axis(d.ratios[yr], p), nameGap: 46 })),
    dataZoom: [
      { type: "inside", xAxisIndex: panels.value.map((_, p) => p), filterMode: "none",
        startValue: shown.value.x[0], endValue: shown.value.x[1] },
      ...panels.value.map((_, p) => ({ type: "inside", yAxisIndex: p, filterMode: "none",
        startValue: shown.value.y[p][0], endValue: shown.value.y[p][1] })),
    ],
    tooltip: {
      trigger: "item",
      confine: true,
      formatter: (p) => {
        if (p.seriesType === "custom") {
          const ores = regionOres.value.get(p.data.region)?.length ?? 0;
          return `<b>${escapeHtml(p.data.region)}</b><br>Outline holding 95% of its ${ores} ore samples`;
        }
        const s = d.sites[p.data.siteId];
        const ratioY = d.ratios[panels.value[Number(p.seriesId.split("|").pop())]];
        const group = groups.value.find((g) => g.key === p.seriesId.split("|")[0]);
        const kind = s.mine ? (group?.rank ? `Ore, mine ${group.rank}` : "Ore") : "Sample";
        return `<b>${escapeHtml(s.name)}</b> (${escapeHtml(s.region)})<br>${kind} (analysis ${p.data.sampleId})<br>` +
          `${d.ratios[0]}: ${p.data.value[0].toFixed(3)}<br>${ratioY}: ${p.data.value[1].toFixed(3)}`;
      },
    },
    series,
  };
});

// ---- Saving the chart ----

// The chart as shown (same groups and zoom), with its legend below it, since the list
// beside the chart on screen is not part of the image.
const SAVE_SIZE = { 1: { width: 900, height: 680 }, 2: { width: 1200, height: 640 } };
const saveOption = () => {
  const o = option.value;
  // One legend entry per kind of dot: the regions are named on their outlines
  const regionCount = groups.value.filter((g) => g.kind === "region").length;
  const regionLabel = consistent.value.length
    ? `Ores of the ${regionCount} consistent ore regions (outlines hold 95% of a region's ores)`
    : "Ores of the nearest ore region (not close)";
  const series = o.series.map((s) => {
    const kind = s.id.split("|")[0];
    const name = s.type === "custom" ? `outline ${s.id}` : kind.startsWith("region:") ? regionLabel : s.name;
    return { ...s, name, emphasis: { disabled: true } };
  });
  const names = [...new Set(series.filter((s) => s.type === "scatter").map((s) => s.name))];
  return {
    ...o,
    grid: layout(SAVE_SIZE[panels.value.length].width, panels.value.length, 110),
    legend: {
      bottom: 10, left: 62, right: 16, itemGap: 22, itemWidth: 12, itemHeight: 12,
      textStyle: { color: "#191919", fontSize: 13 },
      data: names.map((name) => ({ name, icon: series.find((s) => s.name === name).symbol })),
    },
    series,
  };
};

const saveChart = async (kind) => {
  const name = `lead_isotopes_${slug(site.value.name)}_${mode.value}` +
    (axes.value === "both" ? "" : `_${data.value.ratios[panels.value[0]].replace("/", "-")}`);
  const { width: w, height: h } = SAVE_SIZE[panels.value.length];
  if (kind === "svg") {
    download(chartSvg(saveOption(), w, h), `${name}.svg`, "image/svg+xml");
  } else {
    download(await chartPng(saveOption(), w, h), `${name}.png`, "image/png");
  }
};

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const groupNote = (g) => {
  if (g.kind === "site" || g.kind === "artefacts") return plural(g.samples.length, "sample");
  if (g.kind === "others") {
    return g.regions ? `${plural(g.regions.length, "region")}, ${plural(g.samples.length, "ore")}` : plural(g.samples.length, "ore");
  }
  if (g.kind === "mine") {
    return `${isClose(data.value, g.match.distance) ? "close" : "weak"}: ${g.match.distance} errors · ` +
      `${g.match.samples_within} of ${samples.value} samples close · ${plural(g.samples.length, "ore")}`;
  }
  return g.info.nearestOnly
    ? `nearest region, ${g.info.distance} errors away (not close) · ${plural(g.samples.length, "ore")}`
    : `${g.info.samples_within} of ${samples.value} samples close · ${plural(g.samples.length, "ore")}`;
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
        <div ref="chartBox" class="iso-chart-column">
          <div class="iso-toolbar">
            <div class="iso-segment" role="group" aria-label="Compare with">
              <span class="iso-toolbar-label">Compare with</span>
              <button :class="{ active: mode === 'regions' }" @click="mode = 'regions'">Ore regions</button>
              <button :class="{ active: mode === 'mines' }" @click="mode = 'mines'">3 closest mines</button>
            </div>
            <div class="iso-segment" role="group" aria-label="Vertical axis">
              <span class="iso-toolbar-label">Vertical axis</span>
              <button v-for="a in AXES" :key="a.key" :class="{ active: axes === a.key }" @click="axes = a.key">
                {{ a.key === "both" ? "Both" : data.ratios[a.panels[0]] }}
              </button>
            </div>
          </div>
          <div class="iso-toolbar">
            <div class="iso-zoom">
              <button title="Zoom in" @click="zoom(0.6)">+</button>
              <button title="Zoom out" @click="zoom(1 / 0.6)">−</button>
              <button class="iso-reset" @click="resetView">Reset view</button>
            </div>
            <div class="iso-zoom">
              <span class="iso-save">Save</span>
              <button class="iso-reset" title="Vector image, for print" @click="saveChart('svg')">SVG</button>
              <button class="iso-reset" title="Image" @click="saveChart('png')">PNG</button>
            </div>
          </div>
          <VueECharts ref="chartRef" class="iso-chart" :option="option" autoresize @datazoom="onDataZoom" />
          <div class="iso-hint">Scroll to zoom, drag to move. Hover a dot or outline to see what it is.</div>
        </div>

        <div class="iso-side">
          <div class="iso-side-title">
            <template v-if="mode === 'mines'">Closest mines</template>
            <template v-else>
              {{ consistent.length ? `Consistent with ${plural(consistent.length, "ore region")}` : "No ore region close" }}
            </template>
          </div>
          <label v-for="g in groups" :key="g.key" class="iso-group"
            @mouseenter="highlight(g)" @mouseleave="unhighlight(g)">
            <input type="checkbox" :checked="!hidden.has(g.key)" @change="toggle(g.key)" />
            <span v-if="g.rank" class="iso-rank" :style="{ background: g.color }">{{ g.rank }}</span>
            <span v-else class="iso-swatch" :class="[g.kind, STYLE[g.kind].symbol]" :style="{ '--c': STYLE[g.kind].color }"></span>
            <span class="iso-group-label">
              {{ g.rank ? g.label.replace(/^\d+\. /, "") : g.label }}
              <span class="iso-group-count">{{ groupNote(g) }}</span>
            </span>
          </label>

          <div class="iso-side-title">How to read it</div>
          <p v-if="mode === 'mines'" class="iso-text">
            Each dot is one analysed sample. The coloured dots are the ores of the three mines
            whose ores are nearest to the site's samples. The nearer the black diamonds are to a
            mine's dots, the more alike their lead is.
          </p>
          <p v-if="mode === 'mines'" class="iso-text iso-warning">
            Not stable: the three are often almost equally close, and small measurement
            differences change which comes first.
          </p>
          <p v-else class="iso-text">
            Each dot is one analysed sample. An outline holds 95% of an ore region's samples;
            {{ outlinedCount === 1 ? "the region shown is outlined" : `the ${outlinedCount} regions that fit the most samples are outlined` }};
            hover a row to outline another. The nearer the black diamonds are to a
            region's dots, the more alike their lead is.
          </p>
          <p class="iso-text iso-muted">
            Ores of different mines and regions overlap, so a match means the metal could come
            from there, not that it does.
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

.iso-toolbar + .iso-toolbar {
  margin-top: 8px;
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

.iso-swatch.region::before {
  content: "";
  position: absolute;
  inset: 1px;
  border: 1.5px solid var(--c);
  border-radius: 50%;
  background: rgba(244, 114, 48, 0.08);
}

.iso-swatch.others::before {
  content: "";
  position: absolute;
  inset: 1px;
  border: 1px solid #b4b4b4;
  border-radius: 50%;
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

.iso-warning {
  padding: 6px 8px;
  border-left: 3px solid #191919;
  background: #f4f4f4;
  color: #191919;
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
