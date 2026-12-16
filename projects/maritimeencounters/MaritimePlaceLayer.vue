<script setup>
import { ref, onMounted, defineProps, toRaw, watch, nextTick, computed } from "vue";
import L from "leaflet";
import "leaflet.markercluster";
import { mapStore } from "@/stores/store";
import { maritimeencountersStore, RANGE_MIN, RANGE_MAX } from "./store";
import API_ENDPOINTS, { secureUrl } from "./apiConfig";
import { storeToRefs } from "pinia";
import markerIcon from "@/assets/marker-white.svg";
import selectedMarkerIcon from "@/assets/marker-red.svg";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import "leaflet-draw";
import "leaflet-draw/dist/leaflet.draw.css";
import "leaflet.heat";
import { typeColor, pieIcon } from "./markerIcons";
import alandData from './polygons/aland_simplified.json';
import belgiumData from './polygons/belgium_simplified.json';
import czechData from './polygons/czech_simplified.json';
import denmarkData from './polygons/denmark_simplified.json';
import finlandData from './polygons/finland_simplified.json';
import franceData from './polygons/france_simplified.json';
import germanyData from './polygons/germany_simplified.json';
import irelandData from './polygons/ireland_simplified.json';
import netherlandsData from './polygons/netherlands_simplified.json';
import norwayData from './polygons/norway_simplified.json';
import polandData from './polygons/poland_simplified.json';
import portugalData from './polygons/portugal_simplified.json';
import russiaData from './polygons/russia_simplified.json';
import spainData from './polygons/spain_simplified.json';
import swedenData from './polygons/sweden_simplified.json';
import ukData from './polygons/uk_simplified.json';

(window).type = true;

const map = ref(null);
const markerClusterGroup = ref(null);
const layerGroupMap = ref({});
const markersById = new Map();
const { selectedFeature } = storeToRefs(mapStore());
const store = maritimeencountersStore();
const {
  startRectangleDraw, showHeatMap, doneFetching,
  dataType, siteTypeFilter, matchMode, sites, visibleSiteCount, selectedRange,
} = storeToRefs(store);
const isLoading = ref(false);
const showDownloadChoice = ref(false);
const drawnRectangleBounds = ref(null);
const drawnRectangleLayer = ref(null);
const drawnItems = ref(null);

//Heatmap
const heatmapLayer = ref(null);
const heatmapPoints = ref([]);

let hoverPopup = ref(null);
let polylineLayer = ref(null);
let rectangleDrawer = null;

// Site type -> resource key of the download endpoint, for the data types that
// come from a resource table (see site_data_types.py in the backend).
const SITE_TYPE_RESOURCES = {
  "Radiocarbon": "radiocarbon_dates",
  "Findspot": "individual_samples",
  "Metalwork": "metalwork",
  "Metal Analysis": "metal_analysis",
  "aDNA": "dna_samples",
  "Samples": "new_samples",
  "Boat": "boats",
  "Late Neolithic House": "lnhouses",
  "Landing Point": "landing_points",
};

const props = defineProps({
  mapOptions: {
    type: Object,
    default: () => ({
      center: [51.505, -0.09],
      zoom: 3,
    }),
  },
  showConnections: {
    type: Boolean,
    default: false,
  },
});

// ---- Auth helper ----

const waitForAuthToken = () => {
  return new Promise((resolve) => {
    const checkToken = () => {
      const token = sessionStorage.getItem("authToken");
      if (token) {
        resolve(token);
      } else {
        setTimeout(checkToken, 100);
      }
    };
    checkToken();
  });
};

// ---- Country polygon overlay ----

const renderGeoJSON = (geojsonArray) => {
  geojsonArray.forEach((geojsonItem) => {
    const { name, data, id } = geojsonItem;

    const geoJSONLayer = L.geoJSON(data, {
      style: {
        color: "#ff7800",
        weight: 2,
        opacity: 0.0,
      },
    });

    const layerGroup = L.layerGroup([geoJSONLayer]);

    geoJSONLayer.eachLayer((layer) => {
      const polygon = layer;

      polygon.on('mouseover', () => {
        polygon.setStyle({ opacity: 0.65 });
      });

      polygon.on('mouseout', () => {
        polygon.setStyle({ opacity: 0 });
      });

      polygon.on('click', async () => {
        const bounds = polygon.getBounds();
        toRaw(map.value)?.fitBounds(bounds, {
          padding: [20, 20],
          maxZoom: 8,
        });
      });
    });

    layerGroup.addTo(toRaw(map.value));
    layerGroupMap.value[name] = layerGroup;
  });
};

// ---- Sites ----

// Fetches every located site with its site types, once. Filtering by site type
// happens on the client, so changing a filter never goes back to the server.
const loadSites = async () => {
  isLoading.value = true;
  const token = await waitForAuthToken();
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Token ${token}`,
  };

  try {
    const typesRes = await fetch(API_ENDPOINTS.SITE_TYPES, { headers });
    if (!typesRes.ok) throw new Error(`Failed to fetch site types: ${typesRes.status}`);
    store.siteTypes = await typesRes.json();

    const loaded = [];
    let nextUrl = API_ENDPOINTS.MAP_SITES;
    while (nextUrl) {
      const res = await fetch(secureUrl(nextUrl), { headers });
      if (!res.ok) throw new Error(`Failed to fetch sites: ${res.status}`);
      const data = await res.json();

      data.features.forEach((feature) => {
        const [lng, lat] = feature.geometry?.coordinates || [];
        if (isNaN(lat) || isNaN(lng)) return;
        loaded.push({
          id: feature.id,
          name: feature.properties.name,
          types: feature.properties.site_types || [],
          dates: feature.properties.dates || [],
          lat,
          lng,
        });
      });

      nextUrl = data.next;
    }
    store.sites = loaded;
  } finally {
    isLoading.value = false;
  }
};

const defaultIcon = L.icon({ iconUrl: markerIcon, iconSize: [30, 45] });
// The clicked site, until another is clicked or its card is closed.
const selectedIcon = L.icon({ iconUrl: selectedMarkerIcon, iconSize: [30, 45] });

// Types ticked in the filter (resources and site types); markers are coloured by these.
const activeTypes = computed(() =>
  [...new Set([...dataType.value, ...siteTypeFilter.value])].filter((t) => t !== "all")
);

// White marker when nothing is ticked (red once clicked); otherwise a pie in
// the colours of the ticked types this site has.
const iconFor = (site) => {
  const selected = site.id === selectedFeature.value;
  const types = activeTypes.value.filter((t) => site.types.includes(t));
  if (types.length === 0) return selected ? selectedIcon : defaultIcon;
  return pieIcon(types, selected);
};

// Markers are built on first use and reused when the filter changes.
const markerFor = (site) => {
  let marker = markersById.get(site.id);
  if (marker) return marker;

  const latLng = L.latLng(site.lat, site.lng);
  marker = L.marker(latLng, { icon: iconFor(site) });
  marker.site = site;

  marker.on("click", () => {
    selectedFeature.value = site.id;
  });

  marker.on("mouseover", () => {
    if (hoverPopup.value) {
      toRaw(map.value)?.closePopup(toRaw(hoverPopup.value));
    }

    hoverPopup.value = L.popup({
      closeButton: false,
      offset: L.point(0, -30),
    })
      .setLatLng(latLng)
      .setContent(
        `<b>Name:</b> ${site.name}<br><b>Site types:</b> ${site.types.join(", ")}<br><b>Coordinates:</b> ${site.lat.toFixed(6)}, ${site.lng.toFixed(6)}`
      )
      .openOn(toRaw(map.value));
  });

  marker.on("mouseout", () => {
    toRaw(map.value)?.closePopup(toRaw(hoverPopup.value));
    hoverPopup.value = null;
  });

  markersById.set(site.id, marker);
  return marker;
};

const showSites = (list) => {
  const cluster = toRaw(markerClusterGroup.value);
  if (!cluster) return;
  cluster.clearLayers();
  // Markers are reused, so bring each one's colours up to date with the filter.
  cluster.addLayers(list.map((site) => {
    const marker = markerFor(site);
    const icon = iconFor(site);
    if (marker.options.icon !== icon) marker.setIcon(icon);
    return marker;
  }));

  heatmapPoints.value = list.map((site) => [site.lat, site.lng, 1.5]);
  if (heatmapLayer.value && heatmapLayer.value._map) {
    heatmapLayer.value.setLatLngs(heatmapPoints.value);
  }
};

const hasTypes = (site, types) => types.every((t) => site.types.includes(t));
const hasAnyType = (site, types) => types.some((t) => site.types.includes(t));

// Sites in the slider's time range: at least one of the site's resources must lie
// entirely inside it, as the old server-side search did. At the full range every
// site is shown, including those without any dated resource.
const sitesInRange = () => {
  const [min, max] = selectedRange.value.map(Math.round);
  if (min <= RANGE_MIN && max >= RANGE_MAX) return sites.value;
  return sites.value.filter((site) =>
    site.dates.some(([start, end]) => start >= min && end <= max)
  );
};

// Where the map opens, and goes back to when no filter is set.
const INITIAL_VIEW = { center: [58.0, 12.0], zoom: 9 };
// Shown when nothing matches the filter: Sweden and the rest of Europe.
const NO_MATCH_BOUNDS = L.latLngBounds([36.0, -10.0], [69.0, 31.0]);

// Whether any filter is set: a ticked type or a narrowed time range.
const isFiltered = () => {
  const [min, max] = selectedRange.value.map(Math.round);
  return activeTypes.value.length > 0 || min > RANGE_MIN || max < RANGE_MAX;
};

// Sites currently drawn, for zooming to them.
let shownSites = [];

// Share of the control panel's width kept free when zooming to results. The
// whole panel pushes the results to the right edge; 0 centres them on the full
// map, under the panel. Raise it if results end up behind the controls.
const PANEL_SHARE = 0.25;

// Space the control panel covers on the left of the map, so fitted sites are
// not hidden under it. On narrow screens the panel sits below the map instead.
const leftPanelPadding = () => {
  const pane = document.querySelector(".left-pane");
  const mapRect = toRaw(map.value).getContainer().getBoundingClientRect();
  if (!pane) return 0;
  const covered = pane.getBoundingClientRect().right - mapRect.left;
  return covered > 0 && covered < mapRect.width * 0.8 ? covered * PANEL_SHARE : 0;
};

// Zooms the map to the shown sites. Waits until the filter has stopped changing,
// so dragging the time slider does not make the map jump on every step.
let fitTimer = null;
const fitToShownSites = () => {
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => {
    if (!map.value) return;
    // Back to "all" (or Reset): return to the view the map opens with.
    if (!isFiltered()) {
      toRaw(map.value).setView(INITIAL_VIEW.center, INITIAL_VIEW.zoom);
      return;
    }
    const bounds = shownSites.length === 0
      ? NO_MATCH_BOUNDS
      : L.latLngBounds(shownSites.map((site) => [site.lat, site.lng]));
    toRaw(map.value).fitBounds(bounds, {
      paddingTopLeft: [leftPanelPadding() + 40, 60],
      paddingBottomRight: [60, 60],
      // Few or close-together sites would otherwise zoom in to town level and
      // lose their surroundings; 7 keeps a region in view.
      maxZoom: 7,
    });
  }, 500);
};

// Redraws the map from the loaded sites and the current site type and time selection.
const updateMap = () => {
  if (!map.value) return;
  const inRange = sitesInRange();

  // Ticked resources and site types together (a type ticked in both counts
  // once); Match decides whether a site needs any of them or all of them.
  const types = activeTypes.value;
  const matches = matchMode.value === "all" ? hasTypes : hasAnyType;
  const list = types.length === 0 ? inRange : inRange.filter((site) => matches(site, types));
  showSites(list);
  visibleSiteCount.value = list.length;
  shownSites = list;
};

// ---- Download helpers ----

const fetchAllSites = async (initialUrl) => {
  let allData = [];
  let nextUrl = initialUrl;

  isLoading.value = true;
  const token = sessionStorage.getItem("authToken");

  while (nextUrl) {
    try {
      const res = await fetch(nextUrl.replace(/^http:/, "https:"), {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Token ${token}`,
        },
      });
      if (!res.ok) throw new Error("Failed to fetch data");
      const data = await res.json();
      allData = allData.concat(data.features);
      nextUrl = data.next ? data.next.replace(/^http:/, "https:") : null;
    } catch (err) {
      console.error("Error fetching data:", err);
      throw err;
    }
  }

  isLoading.value = false;
  return allData;
};

const downloadJSON = (data, filename) => {
  const jsonStr = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();

  URL.revokeObjectURL(url);
};

const handleDownloadChoice = async (format) => {
  showDownloadChoice.value = false;

  if (!drawnRectangleBounds.value) return;

  const bounds = drawnRectangleBounds.value;
  const southWest = bounds.getSouthWest();
  const northEast = bounds.getNorthEast();
  const bboxString = `${southWest.lng},${southWest.lat},${northEast.lng},${northEast.lat}`;
  const token = await waitForAuthToken();

  if (drawnRectangleLayer.value && drawnItems.value) {
    drawnItems.value.removeLayer(drawnRectangleLayer.value);
    drawnRectangleLayer.value = null;
  }
  drawnRectangleBounds.value = null;

  const baseUrl = API_ENDPOINTS.DATA;
  const queryParams = {
    download_format: format,
    in_bbox: bboxString,
  };
  // The download endpoint takes one resource type; with several ticked, download them all.
  const resource = dataType.value.length === 1 && SITE_TYPE_RESOURCES[dataType.value[0]];
  if (resource) {
    queryParams.type = resource;
  }
  const [minYear, maxYear] = selectedRange.value.map(Math.round);
  if (minYear > RANGE_MIN || maxYear < RANGE_MAX) {
    queryParams.min_year = minYear;
    queryParams.max_year = maxYear;
  }

  let downloadUrl = `${baseUrl}?${new URLSearchParams(queryParams).toString()}`;

  if (format === "csv") {
    if (!token) {
      console.error("No auth token found");
      return;
    }

    try {
      const res = await fetch(downloadUrl, {
        headers: {
          Authorization: `Token ${token}`,
          Accept: "application/zip"
        }
      });

      if (!res.ok) {
        const msg = await res.text();
        console.error("CSV Download Error:", res.status, msg);
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);

      const a = document.createElement("a");
      a.href = url;
      a.download = "exported_csv.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();

      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("error downloading CSV:", err);
    }

    return;
  } else if (format === "json") {
    try {
      const res = await fetch(downloadUrl, {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Token ${token}`,
        }
      });

      if (!res.ok) throw new Error("failed to fetch JSON data");

      const jsonData = await res.json();

      let delay = 0;
      for (const key in jsonData) {
        if (Object.prototype.hasOwnProperty.call(jsonData, key)) {
          const fileData = jsonData[key];
          const filename = key.toLowerCase() + ".json";
          setTimeout(() => {
            downloadJSON(fileData, filename);
          }, delay);
          delay += 500;
        }
      }
    } catch (error) {
      console.error("error fetching JSON data.", error);
    }
  }
};

// ---- Watchers ----

watch([sites, dataType, siteTypeFilter, matchMode, selectedRange], updateMap, { deep: true });

// Highlight the selected site's marker and put it in front of its neighbours;
// the previous one goes back to normal.
watch(selectedFeature, (id, previousId) => {
  const previous = markersById.get(previousId);
  if (previous) {
    previous.setIcon(iconFor(previous.site));
    previous.setZIndexOffset(0);
  }
  const current = markersById.get(id);
  if (current) {
    current.setIcon(iconFor(current.site));
    current.setZIndexOffset(1000);
  }
});

// When the filter changes (not when the sites first load), go to the results.
watch([dataType, siteTypeFilter, matchMode, selectedRange], fitToShownSites, { deep: true });

watch(() => props.showConnections, (newVal) => {
  if (!newVal && polylineLayer.value) {
    toRaw(polylineLayer.value)?.clearLayers();
  }
});

watch(
  () => startRectangleDraw.value,
  (newVal) => {
    if (newVal && rectangleDrawer) {
      rectangleDrawer.enable();
      store.startRectangleDraw = false;
    }
  }
);

watch(
  () => showHeatMap.value,
  (newVal) => {
    if (newVal) {
      if (heatmapLayer.value) {
        if (map.value && !toRaw(map.value).hasLayer(toRaw(heatmapLayer.value))) {
          toRaw(map.value).addLayer(toRaw(heatmapLayer.value));
        }
        toRaw(heatmapLayer.value).setLatLngs(heatmapPoints.value);
      }
      if (
        map.value &&
        markerClusterGroup.value &&
        toRaw(map.value).hasLayer(toRaw(markerClusterGroup.value))
      ) {
        toRaw(map.value).removeLayer(toRaw(markerClusterGroup.value));
      }
    } else {
      if (heatmapLayer.value) {
        if (map.value && toRaw(map.value).hasLayer(toRaw(heatmapLayer.value))) {
          toRaw(map.value).removeLayer(toRaw(heatmapLayer.value));
        }
      }
      if (
        map.value &&
        markerClusterGroup.value &&
        !toRaw(map.value).hasLayer(toRaw(markerClusterGroup.value))
      ) {
        toRaw(map.value).addLayer(toRaw(markerClusterGroup.value));
      }
    }
  }
);

// ---- Mount ----

onMounted(async () => {
  const token = await waitForAuthToken();

  if (token) {
    map.value = L.map("map", {
      zoomAnimation: true,
      fadeAnimation: true,
      markerZoomAnimation: true,
    }).setView(INITIAL_VIEW.center, INITIAL_VIEW.zoom);

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      minZoom: 3,
    }).addTo(toRaw(map.value));

    drawnItems.value = L.featureGroup().addTo(toRaw(map.value));
    const drawControl = new L.Control.Draw({
      draw: {
        marker: false,
        circle: false,
        circlemarker: false,
        polygon: false,
        polyline: false,
        rectangle: false,
      }
    });

    toRaw(map.value)?.addControl(drawControl);

    rectangleDrawer = new L.Draw.Rectangle(toRaw(map.value), drawControl.options.draw.rectangle);

    toRaw(map.value)?.on(L.Draw.Event.CREATED, (e) => {
      const layerType = e.layerType;
      const layer = e.layer;

      if (layerType === "rectangle") {
        drawnRectangleLayer.value = layer;
        drawnRectangleBounds.value = layer.getBounds();
        showDownloadChoice.value = true;
        drawnItems.value?.addLayer(e.layer);
      }
    });

    const geojsonFiles = [
      { name: "Denmark", data: denmarkData, id: "2" },
      { name: "Sweden", data: swedenData, id: "10" },
      { name: "Germany", data: germanyData, id: "1" },
      { name: "Norway", data: norwayData, id: "7" },
      { name: "Finland", data: finlandData, id: "4" },
      { name: "UK", data: ukData, id: "6" },
      { name: "Portugal", data: portugalData, id: "9" },
      { name: "Poland", data: polandData, id: "8" },
      { name: "Ireland", data: irelandData, id: "11" },
      { name: "France", data: franceData, id: "5" },
      { name: "Netherlands", data: netherlandsData, id: "16" },
      { name: "Belgium", data: belgiumData, id: "15" },
      { name: "Czech", data: czechData, id: "13" },
      { name: "Aland", data: alandData, id: "14" },
      { name: "Russia", data: russiaData, id: "12" },
      { name: "Spain", data: spainData, id: "3" },
    ];

    renderGeoJSON(geojsonFiles);

    markerClusterGroup.value = L.markerClusterGroup({
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: true,
      zoomToBoundsOnClick: true,
      maxClusterRadius: 100,
      chunkedLoading: true,
      iconCreateFunction: function (cluster) {
        const childCount = cluster.getChildCount();
        let c = ' marker-cluster-';

        if (childCount < 10) {
          c += 'small';
        } else if (childCount < 100) {
          c += 'medium';
        } else {
          c += 'large';
        }

        return L.divIcon({
          html: '<div><span>' + childCount + '</span></div>',
          className: 'marker-cluster' + c,
          iconSize: new L.Point(40, 40),
        });
      },
    });

    markerClusterGroup.value._getExpandedVisibleBounds = function () {
      const rawThis = toRaw(this);
      return rawThis._map.getBounds();
    };

    heatmapLayer.value = L.heatLayer(heatmapPoints.value, { radius: 25 });

    toRaw(map.value)?.addLayer(toRaw(markerClusterGroup.value));

    loadSites()
      .then(() => {
        doneFetching.value = true;
      })
      .catch((err) => {
        console.error("Error loading sites:", err);
      });

    toRaw(map.value)?.on('zoomstart', () => {
      if (hoverPopup.value) {
        toRaw(map.value)?.closePopup(toRaw(hoverPopup.value));
        hoverPopup.value = null;
      }
    });
  }
});
</script>

<template>
  <div id="map" style="width: 100%; height: 100vh;"></div>
  <div v-if="isLoading" class="download-spinner">
    <img src="@/assets/interface/bars-rotate-fade.svg" alt="Loading..." />
  </div>

  <!-- Marker colours for the ticked resources (normal mode) -->
  <div v-if="activeTypes.length > 0" class="map-legend">
    <div class="map-legend-title">Resources</div>
    <div v-for="type in activeTypes" :key="type" class="map-legend-item">
      <span class="map-legend-dot" :style="{ background: typeColor(type) }"></span>
      <span class="map-legend-label">{{ type }}</span>
    </div>
  </div>

  <!-- Download Choice -->
  <div v-if="showDownloadChoice" class="download-choice-modal">
    <div class="modal-content">
      <h3>Select Download Format</h3>
      <button @click="handleDownloadChoice('csv')">CSV</button>
      <button @click="handleDownloadChoice('json')">JSON</button>
    </div>
  </div>
</template>

<style scoped>
.download-spinner {
  position: absolute;
  top: 10px;
  right: 0px;
  width: 50px;
  height: 50px;
  z-index: 9999;
}

/* Small Clusters */
:deep(.marker-cluster-small) {
  background-color: #dddddd !important;
}

:deep(.marker-cluster-small div) {
  background-color: #d0d0d0 !important;
}

/* Medium Clusters */
:deep(.marker-cluster-medium) {
  background-color: rgba(166, 189, 219, 0.6) !important;
}

:deep(.marker-cluster-medium div) {
  background-color: rgba(140, 165, 200, 0.6) !important;
}

/* Large Clusters */
:deep(.marker-cluster-large) {
  background-color: #6aa7c5 !important;
}

:deep(.marker-cluster-large div) {
  background-color: #2b8cbe !important;
}

.download-choice-modal {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10000;
}

.modal-content {
  background: white;
  padding: 20px;
  border-radius: 8px;
  text-align: center;
}

.modal-content h3 {
  margin-bottom: 20px;
}

.modal-content button {
  margin: 10px;
  padding: 10px 20px;
  border: none;
  border-radius: 5px;
  cursor: pointer;
  background: var(--theme-3);
  color: white;
  font-size: 16px;
}

.modal-content button:hover {
  background: var(--theme-4);
}

/* Pie markers: the SVG is the whole marker */
:deep(.pie-marker-icon) {
  background: none !important;
  border: none !important;
}

.map-legend {
  position: absolute;
  bottom: 80px;
  right: 20px;
  background: rgba(255, 255, 255, 0.95);
  backdrop-filter: blur(8px);
  border-radius: 10px;
  padding: 12px 16px;
  z-index: 1000;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.15);
  min-width: 140px;
}

.map-legend-title {
  font-weight: 600;
  font-size: 13px;
  margin-bottom: 8px;
  color: #333;
}

.map-legend-item {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px 0;
}

.map-legend-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  flex-shrink: 0;
}

.map-legend-label {
  font-size: 12px;
  color: #555;
}
</style>
