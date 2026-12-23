<script setup>
// The lead isotope similarity page (/similarity), opened from the similarity button on
// the map: which ore regions the metal at each site is consistent with, by lead isotopes,
// as an overview map, a ranking of regions and a region table, with downloads for publication.
import { onMounted, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import { mapStore } from "@/stores/store";
import { maritimeencountersStore } from "./store";
import MainLayout from "@/MainLayout.vue";
import Title from "./Title.vue";
import About from "./About.vue";
import Login from "./Login.vue";
import SimilarityControls from "./SimilarityControls.vue";
import SimilarityMap from "./SimilarityMap.vue";
import SimilarityDetails from "./SimilarityDetails.vue";
import IsotopeChartDialog from "./IsotopeChartDialog.vue";
import { ensureIsotopeData } from "./isotopeData";
import { download, mapPng, mapSvg } from "./exportFigure";

const visibleAbout = ref(false);
const visibleLogin = ref(!sessionStorage.getItem("authToken"));
const error = ref(null);
const busy = ref(false);
const mapRef = ref(null);

// One thing picked at a time: a site or mine, or an ore region.
const { selectedRegion, closeWithin } = storeToRefs(maritimeencountersStore());
const { selectedFeature } = storeToRefs(mapStore());
watch(selectedFeature, (id) => { if (id != null) selectedRegion.value = null; });
watch(selectedRegion, (name) => { if (name) selectedFeature.value = undefined; });

// A stricter or looser "close": the matches for it.
watch(closeWithin, (value) => {
  ensureIsotopeData(value).catch((e) => {
    console.error(e);
    error.value = "Could not load the lead isotope data.";
  });
});

onMounted(() => {
  ensureIsotopeData().catch((e) => {
    console.error(e);
    error.value = "Could not load the lead isotope data.";
  });
});

const date = () => new Date().toISOString().slice(0, 10);

const saveMap = async (kind) => {
  busy.value = true;
  try {
    const figure = mapRef.value.exportFigure();
    if (kind === "svg") {
      download(await mapSvg(figure), `lead_isotope_map_${date()}.svg`, "image/svg+xml");
    } else {
      download(await mapPng(figure, mapRef.value.container()), `lead_isotope_map_${date()}.png`, "image/png");
    }
  } catch (e) {
    console.error(e);
    alert("Could not save the map.");
  } finally {
    busy.value = false;
  }
};
</script>

<template>
  <About :visibleAbout="visibleAbout" @close="visibleAbout = false" />
  <Login :visibleLogin="visibleLogin" @close="visibleLogin = false" />
  <IsotopeChartDialog />
  <MainLayout>
    <template #search>
      <Title @toggle-about="visibleAbout = !visibleAbout" @toggle-login="visibleLogin = !visibleLogin" />
      <p v-if="error" class="similarity-error">{{ error }}</p>
      <SimilarityControls />
    </template>

    <template #background>
      <div class="map-container similarity-page">
        <div class="similarity-map-buttons">
          <span class="similarity-map-buttons-label">Save map</span>
          <button :disabled="busy" title="Vector image on coastlines and borders, for print" @click="saveMap('svg')">SVG</button>
          <button :disabled="busy" title="Image with the map background" @click="saveMap('png')">PNG</button>
        </div>
        <SimilarityMap ref="mapRef" />
        <SimilarityDetails />
      </div>
    </template>

    <template #details><span></span></template>
  </MainLayout>
</template>

<style scoped>
.similarity-page {
  height: calc(100vh - 80px) !important;
  position: relative;
  width: 100%;
}

.similarity-map-buttons {
  position: absolute;
  top: 20px;
  left: calc(50% + 100px);
  transform: translateX(-50%);
  z-index: 1000;
  display: flex;
  align-items: center;
  gap: 6px;
  background: rgba(255, 255, 255, 0.95);
  border-radius: 10px;
  padding: 6px 8px 6px 12px;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
}

.similarity-map-buttons-label {
  font-size: 13px;
  color: #444444;
  margin-right: 2px;
}

.similarity-map-buttons button {
  border: none;
  background: var(--theme-3);
  color: #ffffff;
  border-radius: 6px;
  padding: 5px 12px;
  font-size: 13px;
  cursor: pointer;
}

.similarity-map-buttons button:disabled {
  opacity: 0.5;
  cursor: wait;
}

.similarity-error {
  color: #b00020;
  margin: 8px 0;
}
</style>
