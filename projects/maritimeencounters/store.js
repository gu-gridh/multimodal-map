import { ref, shallowRef } from "vue";
import { defineStore } from "pinia";

// Bounds of the map's time slider, in years (negative is BC).
export const RANGE_MIN = -2450;
export const RANGE_MAX = 50;

export const maritimeencountersStore = defineStore("resources", () => {
  const categories = ref(["all"]);
  const tags = ref(["all"]);
  const dataSetValue = ref(["all"]);
  const necropoli = ref(["all"]);
  const dataType = ref(["all"]); // ticked resources (data types)
  const siteTypeFilter = ref(["all"]); // ticked archaeological site types
  const matchMode = ref("any"); // "any": a site needs one ticked item, "all": every one
  const selectedRange = ref([RANGE_MIN, RANGE_MAX]);
  const showUnknownRange = ref(true);
  const tagsLayerVisible = ref(false);
  const dataParams = ref({});
  const imgParams = ref({});
  const selectedNecropolisCoordinates = ref(null);
  const enable3D = ref(false);
  const enablePlan = ref(false);
  const areMapPointsLoaded = ref(false);
  const placeId = ref(null);
  const startRectangleDraw = ref(false);
  // Download window, and its settings while the user draws an area for it.
  const showDownloadDialog = ref(false);
  const pendingAreaDownload = ref(null);
  const showHeatMap = ref(false);
  // Lead isotope similarity page: samples, sites and closest mines from
  // /isotope_matches/, fetched on first use (isotopeData.js).
  const isotopeData = shallowRef(null);
  // The large lead isotope chart window, for the selected site.
  const showIsotopeChart = ref(false);
  // The ore region (province) picked on the similarity page; a site or mine is picked
  // through mapStore().selectedFeature instead. Only one of the two is set at a time.
  const selectedRegion = ref(null);
  // How close an ore must be to a site's sample to count, in analytical errors.
  const closeWithin = ref(3);
  const doneFetching = ref(false);

  // Sites are fetched once with their site types and filtered on the client.
  // shallowRef: thousands of plain features do not need deep reactivity.
  const sites = shallowRef([]);
  const siteTypes = ref([]); // [{ id, text, count, is_data_type }]
  const visibleSiteCount = ref(0);


  return { 
    categories, 
    tags, 
    dataSetValue, 
    showUnknownRange, 
    tagsLayerVisible, 
    necropoli, 
    selectedRange, 
    dataParams, 
    selectedNecropolisCoordinates, 
    enable3D, 
    enablePlan, 
    areMapPointsLoaded, 
    imgParams, 
    placeId, 
    dataType, 
    siteTypeFilter,
    matchMode,
    startRectangleDraw, 
    showDownloadDialog,
    pendingAreaDownload,
    showHeatMap, 
    isotopeData,
    showIsotopeChart,
    selectedRegion,
    closeWithin,
    doneFetching,
    sites,
    siteTypes,
    visibleSiteCount,
  };
});
