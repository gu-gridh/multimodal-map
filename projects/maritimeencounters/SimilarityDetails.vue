<script setup>
// Right side of the similarity page, for the selected site or mine. A site: its three
// closest mines, numbered and coloured as on the map, and the button for the isotope
// chart. A mine: the sites it is the close best match for (click one to go to it).
import { computed } from "vue";
import { storeToRefs } from "pinia";
import { mapStore } from "@/stores/store";
import { maritimeencountersStore } from "./store";
import { isClose, summarize } from "./isotopeData";
import { MATCH_COLORS } from "./isotopeColors";

const store = maritimeencountersStore();
const { isotopeData: data } = storeToRefs(store);
const { selectedFeature } = storeToRefs(mapStore());

const site = computed(() => data.value?.sites[selectedFeature.value] ?? null);
const matches = computed(() => data.value?.matches[selectedFeature.value] ?? []);
const summary = computed(() => (data.value ? summarize(data.value) : null));

// A mine: sites whose closest match it is, close ones first.
const mineSites = computed(() => {
  if (!site.value?.mine || !summary.value) return { close: [], weak: [] };
  const best = summary.value.sites.filter((s) => s.best.mine_id === Number(selectedFeature.value))
    .sort((a, b) => a.best.distance - b.best.distance);
  return { close: best.filter((s) => s.close), weak: best.filter((s) => !s.close) };
});
</script>

<template>
  <div v-if="site" class="similarity-details">
    <button class="similarity-details-close" title="Show all" @click="selectedFeature = undefined">✕</button>
    <div class="similarity-details-kind">{{ site.mine ? "Mine" : "Site" }} · {{ site.region }}</div>
    <h3>{{ site.name }}</h3>

    <!-- A site: its closest mines -->
    <template v-if="!site.mine">
      <div class="similarity-details-title">Most similar mines</div>
      <div v-for="(m, i) in matches" :key="m.mine_id" class="similarity-details-row clickable"
        @click="selectedFeature = m.mine_id">
        <span class="similarity-rank" :style="{ background: MATCH_COLORS[i] }">{{ i + 1 }}</span>
        <span class="similarity-details-name">
          {{ data.sites[m.mine_id].name }}
          <small>{{ data.sites[m.mine_id].region }}</small>
        </span>
        <span class="similarity-details-value" :class="{ weak: !isClose(data, m.distance) }">
          {{ isClose(data, m.distance) ? "close" : "weak" }}<small>{{ m.distance }} err.</small>
        </span>
      </div>
      <div class="similarity-details-note">
        {{ matches[0]?.samples }} sample{{ matches[0]?.samples === 1 ? "" : "s" }} analysed at this site.
        Distance in analytical errors; close is {{ data.meta.max_distance }} or less.
      </div>
      <button class="similarity-open-chart" @click="store.showIsotopeChart = true">Open isotope chart</button>
    </template>

    <!-- A mine: the sites it is the best match for -->
    <template v-else>
      <div class="similarity-details-title">
        Close best match for {{ mineSites.close.length }} site{{ mineSites.close.length === 1 ? "" : "s" }}
      </div>
      <div class="similarity-details-scroll">
        <div v-for="s in mineSites.close" :key="s.id" class="similarity-details-row clickable"
          @click="selectedFeature = s.id">
          <span class="similarity-details-name">{{ s.name }} <small>{{ s.region }}</small></span>
          <span class="similarity-details-value">{{ s.best.distance }} err.</span>
        </div>
        <details v-if="mineSites.weak.length" class="similarity-details-weak">
          <summary>Also the closest, but weak, for {{ mineSites.weak.length }} site(s)</summary>
          <div v-for="s in mineSites.weak" :key="s.id" class="similarity-details-row clickable"
            @click="selectedFeature = s.id">
            <span class="similarity-details-name">{{ s.name }} <small>{{ s.region }}</small></span>
            <span class="similarity-details-value weak">{{ s.best.distance }} err.</span>
          </div>
        </details>
      </div>
      <div v-if="!mineSites.close.length && !mineSites.weak.length" class="similarity-details-note">
        No site has this mine as its closest match.
      </div>
    </template>

    <div class="similarity-details-caveat">
      Lead from different mines can look alike: a close match shows the metal could come
      from that mine, not that it does.
    </div>
  </div>
</template>

<style scoped>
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

.similarity-rank {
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

.similarity-details-weak summary {
  cursor: pointer;
  color: #666666;
  font-size: 12px;
  margin: 6px 0 2px;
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
