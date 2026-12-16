<template>
  <div v-if="styleType === 'button'" class="flex flex-wrap gap-2">
    <CategoryButton
      v-for="(label, key) in categories"
      :key="key"
      :text="label"
      :value="!!modelValue.includes(key)"
      @toggle="toggle(key)"
    />
  </div>
  <!-- Several items can be ticked; an empty selection falls back to "all". -->
  <div v-else-if="styleType === 'multiselect'" ref="root" class="multiselect">
    <button type="button" class="dropdown theme-color-background multiselect-button" :disabled="isEmpty"
      :title="isEmpty ? 'No sites on the map have one yet' : ''" @click="open = !open">
      <!-- The arrow comes from the shared .dropdown style (common_styles/mapview.css). -->
      <span class="multiselect-summary">{{ summary }}</span>
    </button>
    <ul v-if="open" class="multiselect-menu">
      <li class="multiselect-item" @click="handleToggle('all')">
        <span class="multiselect-tick">{{ isAll ? "✓" : "" }}</span>
        <span>All</span>
      </li>
      <li
        v-for="(label, key) in categories"
        :key="key"
        class="multiselect-item"
        :class="{ selected: modelValue.includes(key) }"
        @click="handleToggle(key)">
        <span class="multiselect-tick">{{ modelValue.includes(key) ? "✓" : "" }}</span>
        <span v-if="itemColor" class="multiselect-dot" :style="{ background: itemColor(key) }"></span>
        <span>{{ label }}</span>
      </li>
    </ul>
  </div>
  <select v-else :value="modelValue[0]" class="dropdown theme-color-background" @change="dropdownToggle($event)">
    <option value="all">All</option>
    <option 
      v-for="(label, key) in categories"
      :key="key"
      :value="key">
      {{ label }}
    </option>
  </select>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import CategoryButton from "../../src/components/input/CategoryButton.vue";

const props = defineProps({
  modelValue: Array,
  categories: Object,
  limit: Number,
  styleType: String,
  type: String,
  // Optional: key -> colour, shown as a dot before each item (multiselect).
  itemColor: Function
});

const emit = defineEmits(["update:modelValue", "click"]);

// ---- multiselect ----
const open = ref(false);
const root = ref(null);

const isAll = computed(() => props.modelValue.length === 0 || props.modelValue.includes("all"));

const isEmpty = computed(() => Object.keys(props.categories || {}).length === 0);

const summary = computed(() => {
  if (isEmpty.value) return "None yet";
  if (isAll.value) return "All";
  if (props.modelValue.length === 1) return props.categories[props.modelValue[0]] ?? props.modelValue[0];
  return `${props.modelValue.length} selected`;
});

// Close the menu on a click anywhere outside it.
const onDocumentClick = (event) => {
  if (open.value && root.value && !root.value.contains(event.target)) open.value = false;
};
onMounted(() => document.addEventListener("click", onDocumentClick));
onBeforeUnmount(() => document.removeEventListener("click", onDocumentClick));

function toggle(key) {
  handleToggle(key);
}

function dropdownToggle(event) {
  const selectElement = event.target;
  
  if (selectElement) {
    const selectedKey = selectElement.value;
    handleToggle(selectedKey);
  }
}

function handleToggle(key) {
  if (key === 'all') {
    emit("update:modelValue", ['all']); 
    emit('click', 'all');
    return;
  }
  
  const multiselect = props.styleType === 'multiselect';
  let newValue = props.modelValue.filter((k) => k !== 'all');
  if (newValue.includes(key)) {
    newValue.splice(newValue.indexOf(key), 1);
  } else if (props.limit === 1) {
    newValue = [key];
  } else {
    newValue.push(key);
  }
  // Nothing ticked, or everything ticked, is "all" again.
  const everything = multiselect && Object.keys(props.categories).every((k) => newValue.includes(k));
  if (newValue.length === 0 || everything) newValue = ['all'];
  
  emit("update:modelValue", newValue);
  emit('click', key); 
}

</script>

<style scoped>
.multiselect {
  position: relative;
}

.multiselect-button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  padding: 4px 30px 4px 10px; /* right side leaves room for the arrow */
  border-radius: 5px;
  color: white;
  text-align: left;
  cursor: pointer;
}

.multiselect-button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.multiselect-summary {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.multiselect-menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 2000;
  min-width: 220px;
  max-height: 320px;
  overflow-y: auto;
  margin: 0;
  padding: 4px 0;
  list-style: none;
  background: white;
  border-radius: 6px;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.2);
}

.multiselect-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  color: #333;
  white-space: nowrap;
  cursor: pointer;
}

.multiselect-item:hover {
  background: #f0f0f0;
}

.multiselect-item.selected {
  font-weight: 600;
}

.multiselect-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
}

.multiselect-tick {
  width: 14px;
  color: var(--theme-3);
  font-weight: bold;
}
</style>
