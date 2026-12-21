<script setup>
import MainLayout from "@/MainLayout.vue";
import MapViewControls from "./MapViewControls.vue";
import MapComponent from "@/components/MapComponent.vue";
import MaritimePlaceLayer from "./MaritimePlaceLayer.vue";
import MapViewThumbnail from "./MapViewThumbnail.vue";
import { storeToRefs } from "pinia";
import { maritimeencountersStore } from "./store";
import { mapStore } from "@/stores/store";
import { ref } from "vue";
import About from "./About.vue";
import Login from "./Login.vue";
import { onMounted, watch } from "vue";
import { nextTick } from "vue";
import Title from "./Title.vue"
import DownloadDialog from "./DownloadDialog.vue"

const store = mapStore();
const maritimeencounters = maritimeencountersStore();
const { selectedFeature } = storeToRefs(store);
const minZoom = 1;
const maxZoom = 25;
const featureZoom = 10;
const visibleAbout = ref(false);
const visibleLogin = ref(false);
const showConnections = ref(false);

watch(
  selectedFeature,
  (newFeature, oldFeature) => {
    if (newFeature && newFeature.getGeometry) {
      const geometry = newFeature.getGeometry();
      if (geometry) {
        const coordinates = (geometry).getCoordinates();
        store.updateCenter(coordinates);
        if (store.zoom < featureZoom)
          {          
            store.updateZoom(featureZoom);
          }
      }
    }
  },
  { immediate: true }
);

const openDownload = () => {
  maritimeencounters.showDownloadDialog = true;
};

const toggleHeatMap = () => {
  maritimeencounters.showHeatMap = !maritimeencounters.showHeatMap;
};


onMounted(() => {
  visibleLogin.value = true;
})

const toggleAboutVisibility = async () => {
  await nextTick();
  visibleAbout.value = !visibleAbout.value;
};

const toggleLoginVisilibity = async () => {
  await nextTick();
  visibleLogin.value = !visibleLogin.value;
};
</script>

<template>
  <About :visibleAbout="visibleAbout" @close="visibleAbout = false" />
  <Login :visibleLogin="visibleLogin" @close="visibleLogin = false" />
  <DownloadDialog />
  <MainLayout>
    <template #search>
      <Title @toggle-about="toggleAboutVisibility" @toggle-login="toggleLoginVisilibity"/>
      <MapViewControls/>
    </template>

    <template #background>
      <div class="map-container">
        <div class="map-buttons">
          <button v-if="maritimeencounters.doneFetching" @click="openDownload" class="map-button" title="Download data">
            <img src="/images/download.svg" alt="Download" />
          </button>
          <button v-if="maritimeencounters.doneFetching" @click="toggleHeatMap" class="map-button">
            <img src="/images/heat.svg" alt="Heatmap" />
          </button>
          <router-link
            v-if="maritimeencounters.doneFetching"
            to="/similarity"
            class="map-button"
            title="Lead isotope similarity: which mines' ores are most like each site's metal"
          >
            <img src="/images/isotope.svg" alt="Lead isotope similarity" />
          </router-link>
        </div>
        <MapComponent 
          :shouldAutoMove="true" 
          :min-zoom=minZoom
          :max-zoom=maxZoom 
          :restrictExtent="[-45.0, 32.00, 55.0, 75.0]"    
        > 
          <template #layers>
            <MaritimePlaceLayer :showConnections="showConnections">
            </MaritimePlaceLayer> 
          </template>
          
        </MapComponent>  
      </div> 
    </template>

    <template #details>
      <MapViewThumbnail/>
    </template>

  </MainLayout> 
</template>

<style>
.map-container {
  height: calc(100vh - 80px) !important;
  position: relative;
  width: 100%;
}

/* Overides the settings in ui_modules.css */
#app .ol-popup {
  left: -55px;
  width: 110px;
  min-width: 90px;
  bottom:55px;
}

/* Overides the settings in ui_modules.css */
#app .ol-zoom-in {
    display: none !important;
}

#app .ol-zoom-out {
    display: none !important;
}

#map .leaflet-control-zoom-in {
  left: calc(50% + 50px) !important;
  top: calc(100vh - 140px) !important;
  position: fixed;
  border-radius: 10px 0px 0px 10px !important;
  height: 35px;
  border-bottom: none;
  background-color: var(--theme-3);
  color: white;
  width: 50px;
}

#map .leaflet-control-zoom-in:hover {
  background-color: var(--theme-4);
}

#map .leaflet-control-zoom-out {
  left: calc(50% + 100px);
  top: calc(100vh - 140px) !important;
  position: fixed;
  border-radius: 0px 10px 10px 0px !important;
  height: 35px;
  border-bottom: none;
  background-color: var(--theme-3);
  color: white;
  width: 50px;
}

#map .leaflet-control-zoom-out:hover {
  background-color: var(--theme-4);
}

@media screen and (max-width: 900px) {
  #map .leaflet-control-zoom-in {
    display:none!important;
    left: calc(50% - 50px) !important;
    top: calc(100vh - 320px) !important;
  }
  #map .leaflet-control-zoom-out {
    display:none!important;
    left: calc(50% + 0px) !important;
    top: calc(100vh - 320px) !important;
  }
}

#app .ol-popup:before {
  left: 30px;
}

.map-buttons {
  position: absolute;
  top: 20px;
  left: calc(50% + 100px);
  transform: translateX(-50%);
  display: flex;
  gap: 10px;
  z-index: 1000;
}

.map-button {
  background-color: var(--theme-3);
  border: none;
  border-radius: 10px 10px 10px 10px;
  padding: 10px;
  cursor: pointer;
  box-shadow: 0px 4px 6px rgba(0, 0, 0, 0.1);
}

.map-button img {
  width: 24px;
  height: 24px;
}

.map-button:hover {
  background-color: var(--theme-4);
}
</style>
