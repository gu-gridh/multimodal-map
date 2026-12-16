import { ref, watch, toRaw } from "vue";
import L from "leaflet";
import "leaflet.markercluster";
import { storeToRefs } from "pinia";
import { maritimeencountersStore } from "./store";
import { mapStore } from "@/stores/store";
import { typeColor, pieIcon } from "./markerIcons";

// NOT USED AT THE MOMENT. Compare mode drew the sites that have *all* of the
// chosen site types as pie markers on a cluster layer of its own. The map now
// does the same with Match = All, so the mode was taken out of the interface;
// this is kept in case it comes back.
//
// To use it again:
// - store.js: add `compareMode = ref(false)` and `compareTypes = ref([])` and
//   return them;
// - MaritimePlaceLayer.vue: `const compare = useCompareMode(map,
//   markerClusterGroup, heatmapLayer, hoverPopup)`, call `compare.initLayers()`
//   when the map is created and `compare.setupWatchers()` once, and draw with
//   `compare.render(sites, types)` while compare mode is on;
// - MapViewControls.vue: a toggle for compareMode and a checklist for
//   compareTypes (see git history before this change).

export function useCompareMode(mapRef, markerClusterRef, heatmapRef, hoverPopupRef) {
  const store = maritimeencountersStore();
  const { selectedFeature } = storeToRefs(mapStore());
  const { compareMode } = storeToRefs(store);

  const compareCluster = ref(null);

  // ---- Init ----

  function initLayers() {
    compareCluster.value = L.markerClusterGroup({
      showCoverageOnHover: true,
      zoomToBoundsOnClick: true,
      maxClusterRadius: 80,
      chunkedLoading: true,
      spiderfyOnMaxZoom: true,
      iconCreateFunction(cluster) {
        const count = cluster.getChildCount();
        let sizeClass = "small";
        if (count >= 100) sizeClass = "large";
        else if (count >= 10) sizeClass = "medium";
        return L.divIcon({
          html: `<div><span>${count}</span></div>`,
          className: `marker-cluster marker-cluster-${sizeClass} compare-cluster`,
          iconSize: L.point(40, 40),
        });
      },
    });
  }

  function clearLayers() {
    if (compareCluster.value) toRaw(compareCluster.value).clearLayers();
  }

  // ---- Popup ----

  function popupContent(site) {
    const badges = site.types
      .map((t) => `<span style="display:inline-block;padding:2px 8px;margin:2px;border-radius:10px;background:${typeColor(t)};color:white;font-size:11px;">${t}</span>`)
      .join("");
    return `<div style="min-width:160px"><b>${site.name || "Unknown Site"}</b><br/><div style="margin-top:4px">${badges}</div></div>`;
  }

  // ---- Render ----

  // Draws the given sites as pies split into the compared types.
  function render(sites, types) {
    if (!mapRef.value || !compareCluster.value) return;
    clearLayers();

    const icon = pieIcon(types);
    const markers = sites.map((site) => {
      const marker = L.marker([site.lat, site.lng], { icon });

      marker.on("click", () => {
        selectedFeature.value = site.id;
      });
      marker.on("mouseover", () => {
        if (hoverPopupRef.value) toRaw(mapRef.value)?.closePopup(toRaw(hoverPopupRef.value));
        hoverPopupRef.value = L.popup({ closeButton: false, offset: L.point(0, -20), maxWidth: 300 })
          .setLatLng([site.lat, site.lng])
          .setContent(popupContent(site))
          .openOn(toRaw(mapRef.value));
      });
      marker.on("mouseout", () => {
        toRaw(mapRef.value)?.closePopup(toRaw(hoverPopupRef.value));
        hoverPopupRef.value = null;
      });

      return marker;
    });

    toRaw(compareCluster.value).addLayers(markers);
  }

  // ---- Watchers ----

  function setupWatchers() {
    watch(
      () => compareMode.value,
      (on) => {
        if (!mapRef.value) return;
        const raw = toRaw(mapRef.value);

        if (on) {
          // Hide normal markers & heatmap
          if (markerClusterRef.value && raw.hasLayer(toRaw(markerClusterRef.value)))
            raw.removeLayer(toRaw(markerClusterRef.value));
          if (heatmapRef.value && raw.hasLayer(toRaw(heatmapRef.value)))
            raw.removeLayer(toRaw(heatmapRef.value));
          // Show compare cluster
          if (compareCluster.value && !raw.hasLayer(toRaw(compareCluster.value)))
            raw.addLayer(toRaw(compareCluster.value));
        } else {
          // Hide compare cluster
          clearLayers();
          if (compareCluster.value && raw.hasLayer(toRaw(compareCluster.value)))
            raw.removeLayer(toRaw(compareCluster.value));
          // Restore normal markers
          if (markerClusterRef.value && !raw.hasLayer(toRaw(markerClusterRef.value)))
            raw.addLayer(toRaw(markerClusterRef.value));
        }
      },
    );
  }

  return { initLayers, setupWatchers, render };
}
