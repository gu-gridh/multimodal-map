<template>
  <!-- Small "i" button; clicking it opens a short explanation (the slot). -->
  <span ref="root" class="info-tip">
    <button type="button" class="info-tip-button" :aria-expanded="open" aria-label="More information"
      @click="open = !open">i</button>
    <span v-if="open" class="info-tip-panel" :class="`align-${align}`" role="tooltip">
      <slot />
    </span>
  </span>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from "vue";

defineProps({
  // Which way the panel opens: "left" extends to the right of the button,
  // "right" to its left (for buttons near the right edge of the controls,
  // which clip anything sticking out).
  align: { type: String, default: "left" },
});

const open = ref(false);
const root = ref(null);

// Close on a click anywhere else, including another info button, so only one
// explanation is open at a time.
const onDocumentClick = (event) => {
  if (open.value && root.value && !root.value.contains(event.target)) open.value = false;
};
onMounted(() => document.addEventListener("click", onDocumentClick));
onBeforeUnmount(() => document.removeEventListener("click", onDocumentClick));
</script>

<style scoped>
.info-tip {
  position: relative;
  display: inline-block;
  margin-left: 6px;
  vertical-align: middle;
}

.info-tip-button {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--theme-3);
  color: white;
  font-size: 11px;
  font-weight: bold;
  font-style: italic;
  font-family: Georgia, serif;
  line-height: 16px;
  text-align: center;
  cursor: pointer;
}

.info-tip-button:hover {
  background: var(--theme-4);
}

.info-tip-panel {
  position: absolute;
  top: calc(100% + 6px);
  z-index: 2100;
  width: 240px;
  padding: 10px 12px;
  background: white;
  color: #333;
  font-size: 13px;
  font-weight: normal;
  font-family: system-ui, sans-serif;
  line-height: 1.4;
  text-transform: none;
  border-radius: 8px;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.2);
}

.info-tip-panel.align-left {
  left: -10px;
}

.info-tip-panel.align-right {
  right: -10px;
}

.info-tip-panel :deep(p) {
  margin: 0 0 6px;
}

.info-tip-panel :deep(p:last-child) {
  margin-bottom: 0;
}
</style>
