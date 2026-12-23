<script setup>
// Left side of the similarity page: search for a site, mine or ore region, the overview
// numbers, ore regions ranked by the sites consistent with them, the ore region x site
// country table, and the data downloads.
import { computed, nextTick, ref } from "vue";
import { storeToRefs } from "pinia";
import VueECharts from "vue-echarts";
import { use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { BarChart } from "echarts/charts";
import { GridComponent, TooltipComponent, LegendComponent } from "echarts/components";
import { mapStore } from "@/stores/store";
import { maritimeencountersStore } from "./store";
import { summarize, matchesCsv, samplesCsv, regionCsv, methodText } from "./isotopeData";
import { download, chartSvg, chartPng } from "./exportFigure";
import { CATEGORY, CATEGORIES } from "./isotopeColors";
import InfoTip from "./InfoTip.vue";
import SimilarityHelp from "./SimilarityHelp.vue";

use([CanvasRenderer, BarChart, GridComponent, TooltipComponent, LegendComponent]);

const { isotopeData: data, selectedRegion, closeWithin } = storeToRefs(maritimeencountersStore());
const CLOSE_OPTIONS = [1, 2, 3, 5];
// While the data for a new setting loads, the old numbers stay, dimmed.
const loadingClose = computed(() => data.value && data.value.meta.max_distance !== closeWithin.value);
const { selectedFeature } = storeToRefs(mapStore());
const summary = computed(() => (data.value ? summarize(data.value) : null));

const date = () => new Date().toISOString().slice(0, 10);

// ---- Search ----

const query = ref("");
const showHelp = ref(false);
const listOpen = ref(false);
const active = ref(0);
const inputEl = ref(null);

const normalize = (text) => String(text).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const options = computed(() => {
  const sum = summary.value;
  if (!sum) return [];
  const q = normalize(query.value.trim());
  const hit = (o) => !q || normalize(`${o.name} ${o.region}`).includes(q);
  const sites = sum.sites.filter(hit).map((s) => ({
    id: s.id, group: "Sites with analyses", name: s.name, region: s.region,
    note: s.consistent.length ? `consistent with ${s.consistent.map((c) => c.region).join(", ")}` : "no ore region close",
    close: s.consistent.length > 0,
  }));
  const regions = sum.regions.filter((r) => !q || normalize(r.name).includes(q)).map((r) => ({
    id: r.name, region: "", group: "Ore regions", name: r.name, kind: "region",
    note: `only region for ${r.only.length}, one of several for ${r.shared.length} sites`, close: r.only.length + r.shared.length > 0,
  }));
  const mines = sum.mines.filter(hit).map((m) => ({
    id: m.id, group: "Mines", name: m.name, region: m.region,
    note: m.count ? `an ore close to ${m.count} site${m.count === 1 ? "" : "s"}` : "no ore close to a site", close: m.count > 0,
  }));
  return [...sites, ...regions, ...mines];
});
const shownOptions = computed(() => options.value.slice(0, 200));

const choose = (option) => {
  if (option.kind === "region") selectedRegion.value = option.id;
  else selectedFeature.value = option.id;
  query.value = "";
  listOpen.value = false;
  inputEl.value?.blur();
};

const onKey = (e) => {
  const n = shownOptions.value.length;
  if (e.key === "ArrowDown") { listOpen.value = true; active.value = Math.min(active.value + 1, n - 1); e.preventDefault(); }
  else if (e.key === "ArrowUp") { active.value = Math.max(active.value - 1, 0); e.preventDefault(); }
  else if (e.key === "Enter" && n) { choose(shownOptions.value[active.value]); }
  else if (e.key === "Escape") { listOpen.value = false; }
  nextTick(() => document.querySelector(".similarity-option.active")?.scrollIntoView({ block: "nearest" }));
};

const selected = computed(() => {
  if (selectedRegion.value) return { name: selectedRegion.value, kind: "ore region" };
  const s = data.value?.sites[selectedFeature.value];
  return s ? { name: s.name, kind: s.mine ? "mine" : "site" } : null;
});
const clearSelection = () => { selectedFeature.value = undefined; selectedRegion.value = null; };

// ---- Ore regions bar chart ----

const ONLY_COLOR = CATEGORY.one.fill;  // the region is the only one the site is consistent with
const SHARED_COLOR = "#9dc8f7";        // one of several: lighter step of the same blue
const barChartRef = ref(null);
const barKind = ref("regions"); // or "mines": the mines most often the closest match
const barRegions = computed(() => summary.value?.regions.filter((r) => r.only.length + r.shared.length) ?? []);
const BAR_MINES = 15;
const barMines = computed(() => (summary.value?.mines.filter((m) => m.best) ?? [])
  .sort((a, b) => b.best - a.best || a.name.localeCompare(b.name)));
const barHeight = computed(() => (barKind.value === "regions"
  ? 54 + barRegions.value.length * 24 : 30 + Math.min(BAR_MINES, barMines.value.length) * 22));

const minesOption = computed(() => {
  const mines = barMines.value.slice(0, BAR_MINES).reverse(); // largest on top
  const picked = (m) => m.id === Number(selectedFeature.value);
  return {
    animation: false,
    grid: { left: 8, right: 34, top: 4, bottom: 24, containLabel: true },
    xAxis: {
      type: "value", minInterval: 1,
      axisLabel: { color: "#666666", fontSize: 10 },
      splitLine: { lineStyle: { color: "#eeeeee" } },
      name: "Sites", nameLocation: "middle", nameGap: 20, nameTextStyle: { color: "#666666", fontSize: 11 },
    },
    yAxis: {
      type: "category", data: mines.map((m) => m.name),
      axisLabel: { color: "#191919", fontSize: 11, width: 180, overflow: "truncate" },
      axisTick: { show: false }, axisLine: { lineStyle: { color: "#cccccc" } },
    },
    tooltip: {
      trigger: "item",
      formatter: (p) => {
        const m = mines[p.dataIndex];
        return `<b>${m.name}</b> (${m.region})<br>Closest mine, and close, for ${m.best} site(s)<br>` +
          `Has an ore close to ${m.count} site(s) in all`;
      },
    },
    series: [{
      type: "bar", barWidth: 12,
      data: mines.map((m) => ({
        value: m.best,
        itemStyle: { color: CATEGORY.one.fill, borderColor: picked(m) ? "#191919" : "#ffffff",
          borderWidth: picked(m) ? 1.5 : 0, borderRadius: [0, 4, 4, 0] },
      })),
      label: { show: true, position: "right", color: "#191919", fontSize: 11 },
    }],
  };
});

const barOption = computed(() => (barKind.value === "mines" ? minesOption.value : regionsOption.value));

const regionsOption = computed(() => {
  const regions = [...barRegions.value].reverse(); // largest on top
  const picked = (r) => r.name === selectedRegion.value;
  const bar = (r, n, color, last) => ({
    value: n,
    itemStyle: {
      color, borderColor: picked(r) ? "#191919" : "#ffffff", borderWidth: picked(r) ? 1.5 : 1,
      borderRadius: last ? [0, 4, 4, 0] : 0,
    },
  });
  return {
    animation: false,
    grid: { left: 8, right: 40, top: 30, bottom: 24, containLabel: true },
    legend: {
      top: 0, left: 0, itemWidth: 12, itemHeight: 10, textStyle: { color: "#444444", fontSize: 11 },
      data: ["Only consistent region", "One of several"],
    },
    xAxis: {
      type: "value", minInterval: 1,
      axisLabel: { color: "#666666", fontSize: 10 },
      splitLine: { lineStyle: { color: "#eeeeee" } },
      name: "Sites", nameLocation: "middle", nameGap: 20, nameTextStyle: { color: "#666666", fontSize: 11 },
    },
    yAxis: {
      type: "category", data: regions.map((r) => r.name),
      axisLabel: { color: "#191919", fontSize: 11, width: 150, overflow: "truncate",
        formatter: (v) => (v === selectedRegion.value ? `{b|${v}}` : v), rich: { b: { fontWeight: "bold" } } },
      axisTick: { show: false }, axisLine: { lineStyle: { color: "#cccccc" } },
    },
    tooltip: {
      trigger: "axis", axisPointer: { type: "shadow" },
      formatter: (ps) => {
        const r = regions[ps[0].dataIndex];
        return `<b>${r.name}</b> (${r.mines.length} mines, ${r.ores} ores)<br>` +
          `Only consistent region for ${r.only.length} site(s)<br>One of several for ${r.shared.length} site(s)`;
      },
    },
    series: [
      { name: "Only consistent region", type: "bar", stack: "sites", barWidth: 13, itemStyle: { color: ONLY_COLOR },
        data: regions.map((r) => bar(r, r.only.length, ONLY_COLOR, !r.shared.length)) },
      { name: "One of several", type: "bar", stack: "sites", barWidth: 13, itemStyle: { color: SHARED_COLOR },
        data: regions.map((r) => bar(r, r.shared.length, SHARED_COLOR, true)),
        label: { show: true, position: "right", color: "#191919", fontSize: 11,
          formatter: (p) => regions[p.dataIndex].only.length + regions[p.dataIndex].shared.length } },
    ],
  };
});

const onBarClick = (p) => {
  if (barKind.value === "mines") {
    const mines = barMines.value.slice(0, BAR_MINES).reverse();
    if (mines[p.dataIndex]) selectedFeature.value = mines[p.dataIndex].id;
    return;
  }
  const regions = [...barRegions.value].reverse();
  if (regions[p.dataIndex]) selectedRegion.value = regions[p.dataIndex].name;
};

const downloadBarSvg = () =>
  download(chartSvg(barOption.value, 520, barHeight.value), `lead_isotope_${barKind.value}_chart_${date()}.svg`, "image/svg+xml");
const downloadBarPng = async () =>
  download(await chartPng(barOption.value, 520, barHeight.value), `lead_isotope_${barKind.value}_chart_${date()}.png`, "image/png");

// ---- Region table ----

const region = computed(() => summary.value?.regionTable);
const maxCell = computed(() => {
  const r = region.value;
  if (!r) return 1;
  return Math.max(1, ...r.provinces.flatMap((p) => r.countries.map((c) => r.table.get(p).get(c) || 0)));
});
// Sequential blue, light to dark, by count; empty cells stay white.
const RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac"];
const cellStyle = (n) => {
  if (!n) return {};
  const step = RAMP[Math.min(RAMP.length - 1, Math.floor((n / maxCell.value) * (RAMP.length - 1)))];
  const dark = RAMP.indexOf(step) >= 3;
  return { background: step, color: dark ? "#ffffff" : "#191919" };
};

// ---- Downloads ----

const downloadMatches = () =>
  download(matchesCsv(data.value, summary.value), `lead_isotope_matches_${date()}.csv`, "text/csv");
const downloadSamples = () => download(samplesCsv(data.value), `lead_isotope_samples_${date()}.csv`, "text/csv");
const downloadRegions = () => download(regionCsv(summary.value), `lead_isotope_regions_${date()}.csv`, "text/csv");
const downloadMethod = () => download(methodText(data.value), `lead_isotope_method_${date()}.txt`, "text/plain");
</script>

<template>
  <div class="similarity-controls">
    <router-link to="/" class="similarity-back">← Back to the map</router-link>
    <h2 class="similarity-title">Lead isotope similarity</h2>
    <p class="similarity-intro">
      Which ore regions the metal found at each site could come from, by its lead isotopes.
      Pick a site, mine or region on the map or in the list below.
      <button class="similarity-help-link" @click="showHelp = true">How to use this page</button>
    </p>
    <SimilarityHelp v-model="showHelp" />

    <div v-if="!summary" class="similarity-box">Loading…</div>

    <template v-else>
      <!-- Search -->
      <div class="similarity-box">
        <div class="similarity-search">
          <input ref="inputEl" v-model="query" type="search" placeholder="Search a site, mine or ore region…"
            role="combobox" :aria-expanded="listOpen" aria-controls="similarity-options"
            @focus="listOpen = true" @input="listOpen = true; active = 0" @keydown="onKey"
            @blur="listOpen = false" />
          <div v-if="listOpen" id="similarity-options" class="similarity-options" role="listbox">
            <template v-for="(o, i) in shownOptions" :key="o.group + o.id">
              <div v-if="i === 0 || shownOptions[i - 1].group !== o.group" class="similarity-option-group">
                {{ o.group }} ({{ options.filter((x) => x.group === o.group).length }})
              </div>
              <div class="similarity-option" :class="{ active: i === active }" role="option"
                @mousedown.prevent="choose(o)" @mouseenter="active = i">
                <span class="similarity-option-name">{{ o.name }}</span>
                <span class="similarity-option-region">{{ o.region }}</span>
                <span class="similarity-option-note" :class="{ weak: !o.close }">{{ o.note }}</span>
              </div>
            </template>
            <div v-if="!shownOptions.length" class="similarity-option-empty">Nothing found</div>
          </div>
        </div>
        <div v-if="selected" class="similarity-selected">
          Showing <b>{{ selected.name }}</b> ({{ selected.kind }})
          <button class="similarity-link" @click="clearSelection">Show all</button>
        </div>
      </div>

      <!-- Numbers -->
      <div class="similarity-box">
        <div class="similarity-box-title">
          {{ summary.sites.length }} sites with lead isotope analyses
          <InfoTip>
            <p>A site is consistent with an ore region when one of its samples is within
              {{ data.meta.max_distance }} analytical errors of an ore sample from that region.</p>
            <p>Ores of different regions overlap, so most sites fit several regions. A site that
              fits only one is the clearest result; one that fits none may have metal from a
              region we have no ore data for.</p>
          </InfoTip>
        </div>
        <div class="similarity-close">
          <span>Close within</span>
          <div class="similarity-segment" role="group" aria-label="Close within">
            <button v-for="n in CLOSE_OPTIONS" :key="n" :class="{ active: closeWithin === n }"
              @click="closeWithin = n">{{ n }}</button>
          </div>
          <span>analytical errors ({{ (closeWithin * data.meta.relative_error * 100).toFixed(1) }}% of each ratio)</span>
          <InfoTip>
            <p>How near an ore sample must be to a site's sample to count. Stricter (1) gives fewer
              regions per site and more sites with none; looser (5) the other way round.</p>
            <p>Only results that hold at several settings are solid: try 2 and 5 as well as 3.</p>
          </InfoTip>
        </div>
        <div class="similarity-stats" :class="{ loading: loadingClose }">
          <div v-for="c in CATEGORIES" :key="c.key">
            <b><span class="similarity-stat-dot" :style="{ background: c.fill, borderColor: c.stroke }"></span>{{ summary.counts[c.key] }}</b>
            <span>{{ c.key === "none" ? "no ore region close" : `consistent with ${c.label}` }}</span>
          </div>
        </div>
      </div>

      <!-- Ore regions bar chart -->
      <div class="similarity-box">
        <div class="similarity-segment" role="group" aria-label="Chart">
          <button :class="{ active: barKind === 'regions' }" @click="barKind = 'regions'">Ore regions</button>
          <button :class="{ active: barKind === 'mines' }" @click="barKind = 'mines'">Mines</button>
        </div>
        <div v-if="barKind === 'regions'" class="similarity-box-title">
          Sites consistent with each ore region
          <InfoTip>
            <p>Dark: sites for which this is the only consistent ore region. Light: sites
              consistent with this region and others.</p>
            <p>Regions are the provinces of the mines. Click a bar to show the region on the map.</p>
          </InfoTip>
          <span class="similarity-downloads">
            <button @click="downloadBarSvg">SVG</button><button @click="downloadBarPng">PNG</button>
          </span>
        </div>
        <div v-else class="similarity-box-title">
          Mines most often the closest match
          <InfoTip>
            <p>For each site, the mine whose ore is most like its metal. A site counts only when
              that match is close (within {{ data.meta.max_distance }} analytical errors).</p>
            <p>Other mines are often almost as close, so read it as "one of the likely mines".
              Click a bar to show that mine and its sites on the map.</p>
          </InfoTip>
          <span class="similarity-downloads">
            <button @click="downloadBarSvg">SVG</button><button @click="downloadBarPng">PNG</button>
          </span>
        </div>
        <div v-if="barKind === 'mines'" class="similarity-warning above">
          Not stable: small measurement differences change which mine comes first for most
          sites. Use it to explore, not to cite.
        </div>
        <VueECharts ref="barChartRef" :option="barOption" :style="{ height: `${barHeight}px` }" autoresize
          :update-options="{ notMerge: true }"
          @click="onBarClick" />
        <div v-if="barKind === 'mines' && barMines.length > BAR_MINES" class="similarity-note">
          Top {{ BAR_MINES }} of {{ barMines.length }}; all are in the match table download.
        </div>
      </div>

      <!-- Region table -->
      <div class="similarity-box">
        <div class="similarity-box-title">
          Ore regions by site country
          <InfoTip>
            <p>Number of sites per country (columns) consistent with each ore region (rows).
              A site consistent with several regions counts in each of their rows. The last
              row counts sites with no ore region close.</p>
          </InfoTip>
          <span class="similarity-downloads"><button @click="downloadRegions">CSV</button></span>
        </div>
        <table class="similarity-table">
          <thead>
            <tr>
              <th>Ore region</th>
              <th v-for="c in region.countries" :key="c">{{ c }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in region.provinces" :key="p" class="clickable" @click="selectedRegion = p">
              <th>{{ p }}</th>
              <td v-for="c in region.countries" :key="c" :style="cellStyle(region.table.get(p).get(c))">
                {{ region.table.get(p).get(c) || "" }}
              </td>
            </tr>
            <tr class="similarity-table-weak">
              <th>No ore region close</th>
              <td v-for="c in region.countries" :key="c">{{ region.noneByCountry.get(c) || "" }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Data downloads -->
      <div class="similarity-box">
        <div class="similarity-box-title">Download data</div>
        <div class="similarity-download-list">
          <button @click="downloadMatches">Match table (CSV)</button>
          <button @click="downloadSamples">Isotope values (CSV)</button>
          <button @click="downloadRegions">Region table (CSV)</button>
          <button @click="downloadMethod">Method and parameters (TXT)</button>
        </div>
        <div class="similarity-note">
          The map and the charts have their own download buttons (SVG for print, PNG for screens).
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.similarity-controls {
  width: 440px;
  max-width: 100%;
  font-size: 13px;
  color: #191919;
  pointer-events: auto;
}

.similarity-back {
  display: inline-block;
  margin: 6px 0 4px;
  color: var(--theme-3);
  font-weight: 500;
}

.similarity-title {
  font-size: 22px;
  font-weight: 600;
  margin: 2px 0 4px;
}

.similarity-intro {
  margin: 0 0 10px;
  line-height: 1.45;
  color: #444444;
}

.similarity-help-link {
  border: none;
  background: none;
  padding: 0;
  color: var(--theme-3);
  font-weight: 500;
  text-decoration: underline;
  cursor: pointer;
}

.similarity-box {
  background: rgba(255, 255, 255, 0.92);
  border-radius: 10px;
  padding: 12px 14px;
  margin-bottom: 10px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
}

.similarity-box-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  margin-bottom: 8px;
}

.similarity-downloads {
  margin-left: auto;
  display: flex;
  gap: 4px;
}

.similarity-downloads button,
.similarity-download-list button {
  border: 1px solid #d0d0d0;
  background: #ffffff;
  border-radius: 6px;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 500;
  color: #444444;
  cursor: pointer;
}

.similarity-downloads button:hover,
.similarity-download-list button:hover {
  background: #f3f3f3;
}

.similarity-download-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.similarity-download-list button {
  font-size: 12px;
  padding: 4px 10px;
}

.similarity-search {
  position: relative;
}

.similarity-search input {
  width: 100%;
  border: 1px solid #c8c8c8;
  border-radius: 6px;
  padding: 7px 10px;
  font-size: 13px;
}

.similarity-search input:focus {
  outline: 2px solid var(--theme-3);
  border-color: transparent;
}

.similarity-options {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  max-height: 320px;
  overflow-y: auto;
  background: #ffffff;
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
  z-index: 20;
}

.similarity-option-group {
  position: sticky;
  top: 0;
  background: #f4f4f4;
  font-size: 11px;
  font-weight: 600;
  color: #666666;
  padding: 4px 10px;
}

.similarity-option {
  display: grid;
  grid-template-columns: 1fr auto;
  column-gap: 8px;
  padding: 5px 10px;
  cursor: pointer;
}

.similarity-option.active {
  background: #eaf3fd;
}

.similarity-option-name {
  font-weight: 500;
}

.similarity-option-region {
  font-size: 11px;
  color: #777777;
  text-align: right;
}

.similarity-option-note {
  grid-column: 1 / -1;
  font-size: 11px;
  color: #444444;
}

.similarity-option-note.weak {
  color: #888888;
}

.similarity-option-empty {
  padding: 8px 10px;
  color: #777777;
}

.similarity-selected {
  margin-top: 8px;
  display: flex;
  gap: 6px;
  align-items: baseline;
  flex-wrap: wrap;
}

.similarity-link {
  border: none;
  background: none;
  padding: 0;
  color: #1b64be;
  text-decoration: underline;
  cursor: pointer;
  font-size: 12px;
}

.similarity-segment {
  display: inline-flex;
  border: 1px solid #d0d0d0;
  border-radius: 6px;
  overflow: hidden;
  margin-bottom: 8px;
}

.similarity-segment button {
  border: none;
  background: #ffffff;
  padding: 3px 12px;
  font-size: 12px;
  color: #444444;
  cursor: pointer;
}

.similarity-segment button + button {
  border-left: 1px solid #d0d0d0;
}

.similarity-segment button.active {
  background: #191919;
  color: #ffffff;
}

.similarity-close {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
  font-size: 12px;
  color: #444444;
}

.similarity-close .similarity-segment {
  margin-bottom: 0;
}

.similarity-stats.loading {
  opacity: 0.4;
}

.similarity-warning {
  margin: 0 0 8px;
  padding: 6px 8px;
  border-left: 3px solid #191919;
  background: #f4f4f4;
  font-size: 11px;
  line-height: 1.4;
  color: #191919;
}

.similarity-stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
}

.similarity-stat-dot {
  display: inline-block;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  border: 1.5px solid;
  margin-right: 5px;
  vertical-align: 2px;
}

.similarity-table tr.clickable {
  cursor: pointer;
}

.similarity-table tr.clickable:hover th {
  text-decoration: underline;
}

.similarity-stats b {
  display: block;
  font-size: 22px;
  font-weight: 600;
  color: #191919;
}

.similarity-stats span {
  font-size: 11px;
  line-height: 1.3;
  color: #555555;
}

.similarity-note {
  margin-top: 4px;
  font-size: 11px;
  color: #777777;
}

.similarity-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.similarity-table th,
.similarity-table td {
  padding: 3px 6px;
  border-bottom: 1px solid #eeeeee;
}

.similarity-table thead th {
  text-align: center;
  font-weight: 600;
  color: #444444;
}

.similarity-table thead th:first-child,
.similarity-table tbody th {
  text-align: left;
  font-weight: 500;
}

.similarity-table td {
  text-align: center;
  border-left: 2px solid #ffffff;
}

.similarity-table-weak th,
.similarity-table-weak td {
  color: #777777;
  font-style: italic;
}
</style>
