<script setup>
// Right side of the similarity page, for what is picked. A site: the ore regions it is
// consistent with, its closest mines, and the button for the isotope chart. A mine: the
// sites it has a close ore for. An ore region: the sites consistent with it, and its mines.
import { computed } from "vue";
import { storeToRefs } from "pinia";
import { mapStore } from "@/stores/store";
import { maritimeencountersStore } from "./store";
import { isClose, summarize } from "./isotopeData";
import { CATEGORY, REGION_COLOR } from "./isotopeColors";

const store = maritimeencountersStore();
const { isotopeData: data, selectedRegion } = storeToRefs(store);
const { selectedFeature } = storeToRefs(mapStore());

const summary = computed(() => (data.value ? summarize(data.value) : null));
const picked = computed(() => data.value?.sites[selectedFeature.value] ?? null);
const site = computed(() => (picked.value && !picked.value.mine
  ? summary.value.sites.find((s) => s.id === Number(selectedFeature.value)) : null));
const mine = computed(() => (picked.value?.mine
  ? summary.value.mines.find((m) => m.id === Number(selectedFeature.value)) : null));
const region = computed(() => (!picked.value && selectedRegion.value
  ? summary.value?.regions.find((r) => r.name === selectedRegion.value) : null));

const sitesById = computed(() => new Map(summary.value?.sites.map((s) => [s.id, s]) ?? []));
const byName = (ids) => ids.map((id) => sitesById.value.get(id)).sort((a, b) => a.name.localeCompare(b.name));
const mineSites = computed(() => (mine.value
  ? byName(summary.value.sites.filter((s) => s.closeMines.includes(mine.value.id)).map((s) => s.id)) : []));
const regionMines = computed(() => (region.value
  ? summary.value.mines.filter((m) => region.value.mines.includes(m.id)) : []));

const samples = computed(() => site.value?.matches[0]?.samples ?? 0);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const dot = (s) => ({ background: CATEGORY[s.category].fill, borderColor: CATEGORY[s.category].stroke });

const clear = () => { selectedFeature.value = undefined; selectedRegion.value = null; };
const pickRegion = (name) => { selectedRegion.value = name; };
</script>

<template>
  <div v-if="site || mine || region" class="similarity-details">
    <button class="similarity-details-close" title="Show all" @click="clear">✕</button>

    <!-- A site: the ore regions it is consistent with -->
    <template v-if="site">
      <div class="similarity-details-kind">Site · {{ site.region }}</div>
      <h3>{{ site.name }}</h3>
      <template v-if="site.consistent.length">
        <div class="similarity-details-title">
          Consistent with {{ plural(site.consistent.length, "ore region") }}
        </div>
        <div class="similarity-details-scroll">
          <div v-for="c in site.consistent" :key="c.region" class="similarity-details-row clickable"
            :title="`Show ${c.region} on the map`" @click="pickRegion(c.region)">
            <span class="similarity-details-name">{{ c.region }}</span>
            <span class="similarity-details-share" :title="`${c.samples_within} of ${samples} samples close`">
              <span :style="{ width: `${(100 * c.samples_within) / samples}%` }"></span>
            </span>
            <span class="similarity-details-value">{{ c.samples_within }}/{{ samples }}</span>
          </div>
        </div>
        <div class="similarity-details-note">
          The bar shows how many of the site's {{ plural(samples, "sample") }} have an ore from the
          region within {{ data.meta.max_distance }} analytical errors.
        </div>
      </template>
      <template v-else>
        <div class="similarity-details-title">No ore region close</div>
        <div class="similarity-details-note">
          None of its {{ plural(samples, "sample") }} is within {{ data.meta.max_distance }} analytical
          errors of an ore we have. Nearest: {{ site.nearest?.region }}, {{ site.nearest?.distance }} errors.
          The metal may come from a region without ore data here.
        </div>
      </template>

      <details class="similarity-details-more">
        <summary>Closest single mines</summary>
        <div class="similarity-details-note">
          Not stable: small measurement differences often change this order.
        </div>
        <div v-for="m in site.matches" :key="m.mine_id" class="similarity-details-row clickable"
          @click="selectedFeature = m.mine_id">
          <span class="similarity-details-name">
            {{ data.sites[m.mine_id].name }} <small>{{ data.sites[m.mine_id].region }}</small>
          </span>
          <span class="similarity-details-value" :class="{ weak: !isClose(data, m.distance) }">
            {{ m.distance }} err.
          </span>
        </div>
      </details>
      <button class="similarity-open-chart" @click="store.showIsotopeChart = true">Open isotope chart</button>
    </template>

    <!-- A mine: the sites it has a close ore for -->
    <template v-else-if="mine">
      <div class="similarity-details-kind">
        Mine ·
        <button class="similarity-details-link" @click="pickRegion(mine.region)">{{ mine.region }}</button>
      </div>
      <h3>{{ mine.name }}</h3>
      <div class="similarity-details-title">Has an ore close to {{ plural(mineSites.length, "site") }}</div>
      <div class="similarity-details-scroll">
        <div v-for="s in mineSites" :key="s.id" class="similarity-details-row clickable" @click="selectedFeature = s.id">
          <span class="similarity-dot" :style="dot(s)"></span>
          <span class="similarity-details-name">{{ s.name }} <small>{{ s.region }}</small></span>
        </div>
      </div>
      <div v-if="!mineSites.length" class="similarity-details-note">
        None of its ores is within {{ data.meta.max_distance }} analytical errors of a site's sample.
      </div>
    </template>

    <!-- An ore region: the sites consistent with it, and its mines -->
    <template v-else>
      <div class="similarity-details-kind">Ore region</div>
      <h3><span class="similarity-dot" :style="{ background: REGION_COLOR, borderColor: '#ffffff' }"></span>
        {{ region.name }}</h3>
      <div class="similarity-details-sub">{{ plural(region.mines.length, "mine") }}, {{ plural(region.ores, "ore sample") }}</div>
      <div class="similarity-details-title">Only consistent region for {{ plural(region.only.length, "site") }}</div>
      <div class="similarity-details-scroll">
        <div v-for="s in byName(region.only)" :key="s.id" class="similarity-details-row clickable"
          @click="selectedFeature = s.id">
          <span class="similarity-dot" :style="dot(s)"></span>
          <span class="similarity-details-name">{{ s.name }} <small>{{ s.region }}</small></span>
        </div>
      </div>
      <details v-if="region.shared.length" class="similarity-details-more" open>
        <summary>One of several regions for {{ plural(region.shared.length, "site") }}</summary>
        <div class="similarity-details-scroll">
          <div v-for="s in region.shared.map((id) => sitesById.get(id))" :key="s.id" class="similarity-details-row clickable"
            @click="selectedFeature = s.id">
            <span class="similarity-dot" :style="dot(s)"></span>
            <span class="similarity-details-name">{{ s.name }} <small>{{ s.region }}</small></span>
            <span class="similarity-details-value weak">{{ s.consistent.length }} regions</span>
          </div>
        </div>
      </details>
      <details class="similarity-details-more">
        <summary>Its mines</summary>
        <div class="similarity-details-scroll">
          <div v-for="m in regionMines" :key="m.id" class="similarity-details-row clickable" @click="selectedFeature = m.id">
            <span class="similarity-details-name">{{ m.name }}</span>
            <span class="similarity-details-value weak">{{ plural(m.count, "site") }}</span>
          </div>
        </div>
      </details>
    </template>

    <div class="similarity-details-caveat">
      Lead from different ore regions can look alike: "consistent with" means the metal
      could come from there, not that it does.
    </div>
  </div>
</template>

<style scoped>
.similarity-dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1.5px solid;
  flex-shrink: 0;
  vertical-align: middle;
}

.similarity-details-share {
  width: 70px;
  height: 8px;
  border-radius: 4px;
  background: #eeeeee;
  overflow: hidden;
  flex-shrink: 0;
}

.similarity-details-share span {
  display: block;
  height: 100%;
  background: #1757ac;
  border-radius: 4px;
}

.similarity-details-sub {
  margin: -6px 0 10px;
  color: #666666;
  font-size: 12px;
}

.similarity-details-link {
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  text-transform: inherit;
  letter-spacing: inherit;
  color: #1b64be;
  text-decoration: underline;
  cursor: pointer;
}

.similarity-details-more {
  margin-top: 10px;
}

.similarity-details-more summary {
  cursor: pointer;
  font-weight: 600;
  margin-bottom: 4px;
}
.similarity-details {
  position: absolute;
  top: 80px;
  right: 20px;
  width: 330px;
  max-height: calc(100% - 150px);
  overflow-y: auto;
  z-index: 1000;
  background: rgba(255, 255, 255, 0.97);
  border-radius: 10px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.15);
  padding: 14px 16px;
  font-size: 13px;
  color: #191919;
}

.similarity-details-close {
  position: absolute;
  top: 8px;
  right: 8px;
  border: none;
  background: none;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  color: #666666;
  cursor: pointer;
}

.similarity-details-close:hover {
  background: #f0f0f0;
}

.similarity-details-kind {
  font-size: 11px;
  color: #666666;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

h3 {
  margin: 2px 30px 10px 0;
  font-size: 19px;
  font-weight: 600;
  line-height: 1.2;
}

.similarity-details-title {
  font-weight: 600;
  margin-bottom: 4px;
}

.similarity-details-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 4px;
  border-radius: 6px;
}

.similarity-details-row.clickable {
  cursor: pointer;
}

.similarity-details-row.clickable:hover {
  background: #f3f3f3;
}


.similarity-details-name {
  flex: 1;
  min-width: 0;
  line-height: 1.25;
}

.similarity-details-name small,
.similarity-details-value small {
  display: block;
  font-size: 11px;
  color: #777777;
}

.similarity-details-value {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.similarity-details-value.weak {
  color: #888888;
}

.similarity-details-scroll {
  max-height: 320px;
  overflow-y: auto;
}


.similarity-details-note {
  margin-top: 8px;
  font-size: 11px;
  color: #666666;
  line-height: 1.4;
}

.similarity-open-chart {
  margin-top: 10px;
  padding: 6px 14px;
  border: none;
  border-radius: 6px;
  background: var(--theme-3);
  color: #ffffff;
  font-size: 13px;
  cursor: pointer;
}

.similarity-open-chart:hover {
  filter: brightness(1.1);
}

.similarity-details-caveat {
  margin-top: 12px;
  padding-top: 8px;
  border-top: 1px solid #eeeeee;
  font-size: 11px;
  color: #777777;
  line-height: 1.4;
}
</style>
