import { createRouter, createWebHistory } from "vue-router";
import MapView from "./MapView.vue";
import PlaceView from "./PlaceView.vue";
import SimilarityView from "./SimilarityView.vue";

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: "/",
      name: "home",
      component: MapView,
    },
    {
      path: "/similarity",
      name: "similarity",
      component: SimilarityView,
    },
    {
      path: "/:type-:id",
      name: "type-id",
      component: PlaceView,
    }    
  ],
});

export default router;
