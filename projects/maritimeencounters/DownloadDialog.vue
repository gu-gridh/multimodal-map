<template>
  <!-- Download window: which resources, which format, which years, and either
       the whole dataset or an area drawn on the map. -->
  <div v-if="showDownloadDialog" class="download-overlay" @click.self="close">
    <div class="download-dialog" role="dialog" aria-labelledby="download-title">
      <h3 id="download-title">Download data</h3>

      <div class="download-section">
        <div class="download-label">
          Resources
          <span class="download-links">
            <button type="button" @click="chosen = available.map((t) => t.text)">all</button> ·
            <button type="button" @click="chosen = []">none</button>
          </span>
        </div>
        <label v-for="t in available" :key="t.text" class="download-check">
          <input type="checkbox" :value="t.text" v-model="chosen" />
          <span class="download-dot" :style="{ background: typeColor(t.text) }"></span>
          {{ t.text }} <span class="download-count">({{ t.count }} sites)</span>
        </label>
      </div>

      <div class="download-section">
        <div class="download-label">Format</div>
        <label class="download-check"><input type="radio" value="csv" v-model="format" /> CSV (a ZIP with one file per resource)</label>
        <label class="download-check"><input type="radio" value="json" v-model="format" /> JSON (one file)</label>
      </div>

      <div v-if="rangeNarrowed" class="download-section">
        <div class="download-label">Time</div>
        <label class="download-check">
          <input type="checkbox" v-model="onlyRange" />
          Only records from {{ yearLabel(range[0]) }} to {{ yearLabel(range[1]) }} (the time slider)
        </label>
      </div>

      <div class="download-section">
        <div class="download-label">Area</div>
        <label class="download-check"><input type="radio" value="all" v-model="area" /> Everywhere</label>
        <label class="download-check"><input type="radio" value="draw" v-model="area" /> Draw an area on the map</label>
      </div>

      <p v-if="error" class="download-error">{{ error }}</p>

      <div class="download-actions">
        <button type="button" class="download-secondary" :disabled="busy" @click="close">Cancel</button>
        <button type="button" class="download-primary" :disabled="busy || chosen.length === 0" @click="start">
          {{ busy ? "Preparing…" : area === "draw" ? "Draw area" : "Download" }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from "vue";
import { storeToRefs } from "pinia";
import { maritimeencountersStore, RANGE_MIN, RANGE_MAX } from "./store";
import { typeColor } from "./markerIcons";
import { SITE_TYPE_RESOURCES, downloadResources, yearLabel } from "./download";

const store = maritimeencountersStore();
const { showDownloadDialog, siteTypes, dataType, selectedRange } = storeToRefs(store);

const chosen = ref([]);
const format = ref("csv");
const onlyRange = ref(true);
const area = ref("all");
const busy = ref(false);
const error = ref("");

// Resources that can be downloaded: those with a table of their own.
const available = computed(() => siteTypes.value.filter((t) => t.text in SITE_TYPE_RESOURCES));

const range = computed(() => selectedRange.value.map(Math.round));
const rangeNarrowed = computed(() => range.value[0] > RANGE_MIN || range.value[1] < RANGE_MAX);

// Each time the window opens: start from the resources ticked on the map, or all.
watch(showDownloadDialog, (open) => {
  if (!open) return;
  const ticked = dataType.value.filter((t) => t in SITE_TYPE_RESOURCES);
  chosen.value = ticked.length ? ticked : available.value.map((t) => t.text);
  error.value = "";
});

const close = () => {
  if (!busy.value) showDownloadDialog.value = false;
};

const settings = () => ({
  resources: [...chosen.value],
  format: format.value,
  years: rangeNarrowed.value && onlyRange.value ? range.value : null,
});

async function start() {
  error.value = "";
  if (area.value === "draw") {
    // The map downloads once the rectangle is drawn (MaritimePlaceLayer).
    store.pendingAreaDownload = settings();
    showDownloadDialog.value = false;
    store.startRectangleDraw = true;
    return;
  }
  busy.value = true;
  try {
    await downloadResources(settings());
    showDownloadDialog.value = false;
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.download-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10000;
}

.download-dialog {
  background: white;
  color: #333;
  border-radius: 10px;
  padding: 20px 24px;
  width: 420px;
  max-height: 85vh;
  overflow-y: auto;
  font-family: system-ui, sans-serif;
  font-size: 14px;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.25);
}

.download-dialog h3 {
  margin: 0 0 12px;
  font-size: 18px;
  font-weight: 600;
}

.download-section {
  margin-bottom: 14px;
}

.download-label {
  font-weight: 600;
  margin-bottom: 4px;
  display: flex;
  justify-content: space-between;
}

.download-links button {
  color: var(--theme-3);
  font-weight: normal;
  cursor: pointer;
}

.download-check {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 0;
  cursor: pointer;
}

.download-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
}

.download-count {
  color: #888;
}

.download-error {
  color: #b00020;
  margin: 0 0 10px;
}

.download-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.download-actions button {
  padding: 8px 16px;
  border-radius: 5px;
  cursor: pointer;
}

.download-primary {
  background: var(--theme-3);
  color: white;
}

.download-primary:hover:not(:disabled) {
  background: var(--theme-4);
}

.download-secondary {
  background: #eee;
}

.download-actions button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
