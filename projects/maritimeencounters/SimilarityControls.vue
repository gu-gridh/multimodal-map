<script setup>
// Left side of the similarity page: search for a site or mine, the overview numbers,
// mines ranked by how many sites they are the close best match for, the mine region x
// site country table, and the data downloads.
import { computed, nextTick, ref } from "vue";
import { storeToRefs } from "pinia";
import VueECharts from "vue-echarts";
import { use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { BarChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { mapStore } from "@/stores/store";
import { maritimeencountersStore } from "./store";
import { summarize, matchesCsv, samplesCsv, regionCsv, methodText } from "./isotopeData";
import { download, chartSvg, chartPng } from "./exportFigure";
import { MATCH_COLORS } from "./isotopeColors";
import InfoTip from "./InfoTip.vue";

use([CanvasRenderer, BarChart, GridComponent, TooltipComponent]);

const { isotopeData: data } = storeToRefs(maritimeencountersStore());
const { selectedFeature } = storeToRefs(mapStore());
const summary = computed(() => (data.value ? summarize(data.value) : null));

const MINE_COLOR = MATCH_COLORS[0];
const date = () => new Date().toISOString().slice(0, 10);

// ---- Search ----

const query = ref("");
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
    note: `${s.close ? "close" : "weak"}: ${data.value.sites[s.best.mine_id].name}`, close: s.close,
  }));
  const mines = sum.mines.filter(hit).map((m) => ({
    id: m.id, group: "Mines", name: m.name, region: m.region,
    note: m.count ? `best match for ${m.count} site${m.count === 1 ? "" : "s"}` : "no sites", close: m.count > 0,
  }));
  return [...sites, ...mines];
});
const shownOptions = computed(() => options.value.slice(0, 200));

const choose = (option) => {
  selectedFeature.value = option.id;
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
  const s = data.value?.sites[selectedFeature.value];
  return s ? { ...s, id: selectedFeature.value } : null;
});

// ---- Mines bar chart ----

const BAR_COUNT = 15;
const barChartRef = ref(null);
const barMines = computed(() => summary.value?.matchedMines.slice(0, BAR_COUNT) ?? []);
const barHeight = computed(() => 30 + barMines.value.length * 22);

const barOption = computed(() => {
  const mines = [...barMines.value].reverse(); // largest on top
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
        return `<b>${m.name}</b> (${m.region})<br>Close best match for ${m.count} site(s)`;
      },
    },
    series: [{
      type: "bar", barWidth: 12,
      data: mines.map((m) => ({
        value: m.count,
        itemStyle: { color: m.id === Number(selectedFeature.value) ? "#1757ac" : MINE_COLOR, borderRadius: [0, 4, 4, 0] },
      })),
      label: { show: true, position: "right", color: "#191919", fontSize: 11 },
    }],
  };
});

const onBarClick = (p) => {
  const mines = [...barMines.value].reverse();
  if (mines[p.dataIndex]) selectedFeature.value = mines[p.dataIndex].id;
};

const downloadBarSvg = () =>
  download(chartSvg(barOption.value, 520, barHeight.value), `lead_isotope_mines_${date()}.svg`, "image/svg+xml");
const downloadBarPng = async () =>
  download(await chartPng(barOption.value, 520, barHeight.value), `lead_isotope_mines_${date()}.png`, "image/png");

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
      Which mines' ores have lead most like the metal found at each site.
      Pick a site or mine, on the map or in the list below.
    </p>

    <div v-if="!summary" class="similarity-box">Loading…</div>

    <template v-else>
      <!-- Search -->
      <div class="similarity-box">
        <div class="similarity-search">
          <input ref="inputEl" v-model="query" type="search" placeholder="Search a site or mine…"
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
          Showing <b>{{ selected.name }}</b> ({{ selected.mine ? "mine" : "site" }})
          <button class="similarity-link" @click="selectedFeature = undefined">Show all</button>
        </div>
      </div>

      <!-- Numbers -->
      <div class="similarity-box similarity-stats">
        <div><b>{{ summary.sites.length }}</b><span>sites with lead isotope analyses</span></div>
        <div><b>{{ summary.closeCount }}</b><span>have a close match in a mine</span></div>
        <div><b>{{ summary.matchedMines.length }}</b><span>of {{ summary.mines.length }} mines are the close best match for a site</span></div>
      </div>

      <!-- Mines bar chart -->
      <div class="similarity-box">
        <div class="similarity-box-title">
          Mines most often the closest match
          <InfoTip>
            <p>For each site, the mine whose ore is most like its metal. A site counts only when
              that match is close (within {{ data.meta.max_distance }} analytical errors).</p>
            <p>Click a bar to show that mine and its sites on the map.</p>
          </InfoTip>
          <span class="similarity-downloads">
            <button @click="downloadBarSvg">SVG</button><button @click="downloadBarPng">PNG</button>
          </span>
        </div>
        <VueECharts ref="barChartRef" :option="barOption" :style="{ height: `${barHeight}px` }" autoresize
          @click="onBarClick" />
        <div v-if="summary.matchedMines.length > BAR_COUNT" class="similarity-note">
          Top {{ BAR_COUNT }} of {{ summary.matchedMines.length }}; all are in the match table download.
        </div>
      </div>

      <!-- Region table -->
      <div class="similarity-box">
        <div class="similarity-box-title">
          Where the sites are and where their closest mine is
          <InfoTip>
            <p>Number of sites per country (columns) whose close best match is a mine in each
              region (rows). The last row counts sites with no close match.</p>
          </InfoTip>
          <span class="similarity-downloads"><button @click="downloadRegions">CSV</button></span>
        </div>
        <table class="similarity-table">
          <thead>
            <tr>
              <th>Mine region</th>
              <th v-for="c in region.countries" :key="c">{{ c }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in region.provinces" :key="p">
              <th>{{ p }}</th>
              <td v-for="c in region.countries" :key="c" :style="cellStyle(region.table.get(p).get(c))">
                {{ region.table.get(p).get(c) || "" }}
              </td>
            </tr>
            <tr class="similarity-table-weak">
              <th>No close match</th>
              <td v-for="c in region.countries" :key="c">{{ region.weakByCountry.get(c) || "" }}</td>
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

.similarity-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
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
