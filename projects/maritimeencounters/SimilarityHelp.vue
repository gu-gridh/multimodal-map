<script setup>
// A short user guide for the similarity page, opened from "How to use this page".
import { onBeforeUnmount, watch } from "vue";
import { ARTEFACT_COLOR, CATEGORIES } from "./isotopeColors";

const open = defineModel({ type: Boolean, default: false });

const onKey = (e) => { if (e.key === "Escape") open.value = false; };
watch(open, (v) => {
  if (v) window.addEventListener("keydown", onKey);
  else window.removeEventListener("keydown", onKey);
});
onBeforeUnmount(() => window.removeEventListener("keydown", onKey));
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="help-overlay" @click.self="open = false">
      <div class="help-dialog" role="dialog" aria-labelledby="help-title">
        <div class="help-header">
          <h3 id="help-title">How to use this page</h3>
          <button class="help-close" title="Close" @click="open = false">✕</button>
        </div>

        <p>
          This page compares the lead isotopes of metal found at archaeological sites with those
          of ores from mines. It shows which ore regions (the provinces of the mines) each site's
          metal could come from.
        </p>

        <h4>The map</h4>
        <ul class="help-legend">
          <li v-for="c in CATEGORIES" :key="c.key">
            <span class="help-dot" :style="{ background: c.fill, borderColor: c.stroke }"></span>
            {{ c.key === "none" ? "Site with no ore region close" : `Site consistent with ${c.label}` }}
          </li>
          <li><span class="help-dot mine" :style="{ background: ARTEFACT_COLOR, borderColor: ARTEFACT_COLOR }"></span> Mine with ore analyses</li>
        </ul>

        <h4>Getting started</h4>
        <ol>
          <li><b>Pick a site, a mine or an ore region:</b> click it on the map, search for it, or click a bar or table row on the left.</li>
          <li><b>Read the panel on the right.</b> For a site it lists the ore regions it fits, and how many of its samples fit each. Lines on the map lead to those regions.</li>
          <li><b>Open isotope chart</b> in the panel to see the measurements: the site's samples among the ores.</li>
          <li><b>Close within</b> sets how strict a match is. 1 is strict, 5 is loose; 3 is the default.</li>
          <li><b>Download</b> the map, the charts or the data with the SVG, PNG and CSV buttons.</li>
        </ol>

        <h4>Good to know</h4>
        <ul>
          <li>A match means the metal <i>could</i> come from that region, not that it does. Ores from different regions often look alike.</li>
          <li>A site that fits only one region is the clearest result. Trust a match more when it holds at several <b>Close within</b> settings.</li>
          <li>Single mines are less certain than regions, so the mine views are marked <i>Not stable</i>.</li>
          <li>The small <b>i</b> buttons explain each part of the page.</li>
        </ul>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.help-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10000;
}

.help-dialog {
  background: #ffffff;
  border-radius: 10px;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.25);
  width: min(560px, 94vw);
  max-height: 90vh;
  overflow: auto;
  padding: 18px 24px 20px;
  color: #191919;
  font-size: 14px;
  line-height: 1.5;
}

.help-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}

.help-header h3 {
  font-size: 20px;
  font-weight: 600;
  margin: 0;
}

.help-close {
  border: none;
  background: none;
  font-size: 18px;
  cursor: pointer;
  color: #444444;
}

h4 {
  font-size: 15px;
  font-weight: 600;
  margin: 14px 0 4px;
}

p { margin: 0; }

ol, ul {
  margin: 0;
  padding-left: 20px;
}

ol { list-style: decimal; }
ul { list-style: disc; }

li { margin: 3px 0; }

.help-legend {
  list-style: none;
  padding-left: 0;
}

.help-dot {
  display: inline-block;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  border: 1.5px solid;
  margin-right: 6px;
  vertical-align: -1px;
}

.help-dot.mine {
  width: 7px;
  height: 7px;
  margin: 0 8px 0 2px;
  vertical-align: 1px;
}
</style>
