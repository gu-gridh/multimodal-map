<script setup>
import { ref, onMounted, onBeforeUnmount, computed, watch } from 'vue';
import PlaceViewCard from "./PlaceViewCard.vue";
import MapComponent from "@/components/MapComponent.vue";
import i18n from '../../src/translations/etruscan';
import { etruscanStore } from "./settings/store";
import { useRoute } from 'vue-router';
import apiConfig from "./settings/apiConfig";
import Masonry from 'masonry-layout';
import { DianaClient } from "./settings/diana.js";

const photoGallery = ref(null);
const plansGallery = ref(null);
const sort = ref('type');
const etruscan = etruscanStore();
const id = computed(() => etruscan.placeId);
const dianaClient = new DianaClient("etruscantombs");
const initialPhotoLimit = 8;
const yearPhotoLimit = 500;
const photos = ref([]);
const showAllPhotos = ref(false);
const images = computed(() => (showAllPhotos.value ? photos.value : photos.value.slice(0, initialPhotoLimit))
    .filter(photo => photo.published));
const plans = ref([]);
const route = useRoute();
const nextPageUrl = ref(null);
const canShowMorePhotos = computed(() => Boolean(nextPageUrl.value) ||
    (!showAllPhotos.value && photos.value.length > initialPhotoLimit));
const isLoading = ref(false);
const selectedDatasetId = ref("");
const datasets = ref([]);
const placeRequest = new AbortController();
let contentRequest;
defineProps({
    name: String,
});

const observations = ref([]);
const documents = ref([]);
const pointcloud = ref([]);
const texturedMeshModels = ref([]);
const panoramas = ref([]);

const combined3DModels = computed(() => [
    ...pointcloud.value.map(p => ({ ...p, modelType: 'pointcloud' })),
    ...texturedMeshModels.value
]);

const sortedGroupedByYear = computed(() => {
    const groups = {};
    const yearPhotos = photos.value.slice(0, yearPhotoLimit).filter(photo => photo.published);
    for (const item of [...yearPhotos, ...plans.value, ...observations.value, ...documents.value,
    ...pointcloud.value, ...texturedMeshModels.value, ...panoramas.value]) {
        const year = new Date(item.date).getFullYear();
        (groups[year] ??= []).push(item);
    }
    return Object.entries(groups)
        .sort((a, b) => parseInt(b[0]) - parseInt(a[0]));
});

const selectedDatasetLabel = computed(() => {
    return datasets.value.find(dataset => dataset.id.toString() === selectedDatasetId.value)?.short_name || "All datasets";
});

watch(sort, (mode) => {
    showAllPhotos.value = false;
    if (mode === 'year' && contentRequest) loadPhotoPages(contentRequest);
});

watchMasonry(photoGallery, images, '.gallery__item');
watchMasonry(plansGallery, plans, '.plan-gallery__item');

function isImage(item) {
    return 'iiif_file' in item;
}

function isObservation(item) {
    return 'observation' in item;
}

function isPointcloud(item) {
    return 'camera_position' in item;
}

function isTexturedMeshModel(item) {
    return item.modelType === 'texturedmesh';
}

function isPanorama(item) {
    return item.modelType === 'panorama';
}

function isDocument(item) {
    return 'upload' in item;
}

function getAspectStyle(image) {
    if (!image.width || !image.height) {
        return { aspectRatio: '1 / 1' };
    }

    return { aspectRatio: `${image.width} / ${image.height}` };
}

function getYearImageViewerUrl(image) {
    const imageTypes = plans.value.some(plan => plan.id === image.id)
        ? '&type_of_image=1&type_of_image=5'
        : '';

    return `https://etruscan.dh.gu.se/viewer/?q=${id.value}/images${imageTypes}&id=${image.id}`;
}

function closeDropdown(event) {
    event.currentTarget.closest('details')?.removeAttribute('open');
}

function selectSort(value, event) {
    sort.value = value;
    closeDropdown(event);
}

function selectDataset(value, event) {
    closeDropdown(event);
    if (selectedDatasetId.value === value) return;
    selectedDatasetId.value = value;
    if (contentRequest) loadContent();
}

async function fetchJson(url, signal) {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`HTTP error ${response.status} for ${url}`);
    return response.json();
}

async function fetchDatasets() {
    try {
        const data = await fetchJson(`${apiConfig.DATASET}?tomb=${id.value}`, placeRequest.signal);
        datasets.value = data.results?.filter(dataset => dataset.published) || [];
    } catch (error) {
        if (!placeRequest.signal.aborted) console.error(error);
    }
}

function toggleLanguage() {
    if (i18n.global.locale === 'en') {
        i18n.global.locale = 'it';
    } else {
        i18n.global.locale = 'en';
    }
}

function fetchMoreImages() {
    showAllPhotos.value = true;
    loadPhotoPages(contentRequest);
}

async function loadPhotoPages(request) {
    if (isLoading.value || !nextPageUrl.value ||
        (!showAllPhotos.value && photos.value.length >= yearPhotoLimit)) return;
    const { signal } = request;
    isLoading.value = true;

    try {
        while (nextPageUrl.value) {
            const url = new URL(nextPageUrl.value, apiConfig.IMAGE);
            if (url.searchParams.has('offset')) {
                const remaining = showAllPhotos.value ? yearPhotoLimit : yearPhotoLimit - photos.value.length;
                url.searchParams.set('limit', String(remaining));
            }
            const data = await fetchJson(url, signal);
            if (signal.aborted) return;
            photos.value = [...photos.value, ...data.results];
            nextPageUrl.value = data.next?.replace(/^http:/, 'https:') ?? null;

            if (!showAllPhotos.value && (sort.value !== 'year' || photos.value.length >= yearPhotoLimit)) break;
        }
    } catch (error) {
        if (!signal.aborted) console.error('Failed to fetch photos:', error);
    } finally {
        if (!signal.aborted) isLoading.value = false;
    }
}

onMounted(async () => {
    let urlId = route.params.name;
    if (Array.isArray(urlId)) urlId = urlId[0];
    urlId = urlId.split('/').pop().split('_').slice(1).join('_').replace(/_/g, '%20');

    try {
        const data = await fetchJson(`${apiConfig.PLACE}?name=${urlId}&depth=1`, placeRequest.signal);
        if (placeRequest.signal.aborted) return;
        if (data.features?.length) etruscan.placeId = data.features[0].id;
        if (!id.value) return;

        fetchDatasets();
        loadContent();
    } catch (error) {
        if (!placeRequest.signal.aborted) console.error(error);
    }
});

onBeforeUnmount(() => {
    placeRequest.abort();
    contentRequest?.abort();
});

function loadContent() {
    contentRequest?.abort();
    contentRequest = new AbortController();
    const { signal } = contentRequest;
    const tomb = id.value;
    const dataset = selectedDatasetId.value ? { dataset: selectedDatasetId.value } : {};

    photos.value = [];
    showAllPhotos.value = false;
    isLoading.value = false;
    const limit = sort.value === 'year' ? yearPhotoLimit : initialPhotoLimit;
    const photoParams = new URLSearchParams({ tomb, limit, type_of_image: 2, depth: 2, ...dataset });
    nextPageUrl.value = `${apiConfig.IMAGE}?${photoParams}`;
    loadPhotoPages(contentRequest);

    async function loadSection(target, type, params, getItems = data => data.results) {
        target.value = [];
        try {
            const query = new URLSearchParams(params);
            if (dataset.dataset) query.set('dataset', dataset.dataset);
            const data = await dianaClient.list(type, query, signal);
            if (!signal.aborted) target.value = getItems(data);
        } catch (error) {
            if (!signal.aborted) console.error(`Failed to fetch ${type}:`, error);
        }
    }

    const publishedModels = (modelType) => data => data.results
        .filter(model => model.published)
        .map(model => ({ ...model, modelType }));

    loadSection(observations, 'observation', { place: tomb, limit: 500 });
    loadSection(documents, 'document', { place: tomb, limit: 500 });
    loadSection(pointcloud, 'objectpointcloud', { tomb, depth: 2, limit: 500 });
    loadSection(texturedMeshModels, 'objecttexturedmesh', { tomb, depth: 1 }, publishedModels('texturedmesh'));
    loadSection(panoramas, 'panorama', { tomb, limit: 500 }, publishedModels('panorama'));
    const planParams = new URLSearchParams({ tomb, type_of_image: 1, depth: 2 });
    planParams.append('type_of_image', 5);
    loadSection(plans, 'image', planParams);
}

function createPlaceURL() {
    const url = `${apiConfig.ADMIN_PLACE}${id.value}`;
    window.open(url, "_top");
}

function watchMasonry(gallery, items, itemSelector) {
    let masonry;
    const observer = new ResizeObserver(() => masonry?.resize());
    watch([gallery, items], ([element], [previousElement]) => {
        if (element !== previousElement) {
            observer.disconnect();
            masonry?.destroy();
            masonry = element ? new Masonry(element, {
                itemSelector,
                columnWidth: itemSelector,
                gutter: 8,
                percentPosition: true,
            }) : null;
            if (element) observer.observe(element);
            return;
        }
        masonry?.reloadItems();
        masonry?.layout();
    }, { flush: 'post' });
    onBeforeUnmount(() => {
        observer.disconnect();
        masonry?.destroy();
    });
}
</script>

<template>
    <div class="main-container" :class="{ 'is-year-view': sort === 'year' }">
        <div id="version"> {{ $t('versionnumb') }}</div>
        <div class="place-card-container">
            <div class="placeview-topbutton-container">
                <button @click="toggleLanguage">
                    <div class="p-1 px-2 clickable category-button about-button placeview-topbutton"
                        style="float:left;">
                        {{ $t('languagebutton') }}</div>
                </button>
                <button @click="createPlaceURL()">
                    <div class="p-1 px-2 clickable category-button about-button placeview-topbutton"
                        style="float:left;">
                        {{ $t('editplace') }}</div>
                </button>
            </div>
            <div v-if="id">
                <PlaceViewCard :id="id" />
            </div>
        </div>
        <!-- Here we will show info of the place -->
        <div class="place-view">
            <div class="place-gallery-container">
                <!-- Gallery of objects will show here with the ability to sort by TYPE of object -->
                <div class="gallery-controls">
                    <details class="select-menu">
                        <summary class="dropdown theme-color-background">
                            {{ sort === 'type' ? $t('sortbytype') : $t('sortbyyear') }}
                        </summary>
                        <div class="select-menu-options">
                            <button type="button" :class="{ active: sort === 'type' }"
                                @click="selectSort('type', $event)">
                                {{ $t('sortbytype') }}
                            </button>
                            <button type="button" :class="{ active: sort === 'year' }"
                                @click="selectSort('year', $event)">
                                {{ $t('sortbyyear') }}
                            </button>
                        </div>
                    </details>

                    <details class="select-menu">
                        <summary class="dropdown theme-color-background">{{ selectedDatasetLabel }}</summary>
                        <div class="select-menu-options">
                            <button type="button" :class="{ active: selectedDatasetId === '' }"
                                @click="selectDataset('', $event)">
                                All datasets
                            </button>
                            <button type="button" v-for="dataset in datasets" :key="dataset.id"
                                :class="{ active: selectedDatasetId === dataset.id.toString() }"
                                @click="selectDataset(dataset.id.toString(), $event)">
                                {{ dataset.short_name }}
                            </button>
                        </div>
                    </details>
                </div>

                <div class="content-table" v-if="sort == 'type'">
                    <div class="type-row" v-if="documents.length > 0">
                        <div class="gallery-label">{{ $t('documents') }}</div>
                        <div class="type-items">
                            <a v-for="(document, index) in documents" :key="index" :href="document.upload" target="_top"
                                download>
                                <div class="image-placeholder document-placeholder">
                                    <div class="document-title">{{ document.title }}</div>
                                    <p class="documentlabel">{{ $t('type') }}:</p>
                                    <p class="documentdata theme-color-text">{{ document.type_names[0] }}</p>
                                    <p class="documentlabel">{{ $t('size') }}:</p>
                                    <p class="documentdata theme-color-text">{{ document.size }} MB</p>
                                    <p class="documentlabel">{{ $t('date') }}:</p>
                                    <p class="documentdata theme-color-text">{{ document.date }}</p>
                                </div>
                            </a>
                        </div>
                    </div>

                    <div class="type-row" v-if="panoramas.length > 0">
                        <div class="gallery-label circle-adapted">{{ $t('panoramas') }}</div>
                        <div class="type-items">
                            <div v-for="panorama in panoramas" :key="panorama.id"
                                class="image-placeholder square circle">
                                <a :href="`https://etruscan.dh.gu.se/viewer/?q=${id}/panorama&id=${panorama.id}`" target="_top">
                                    <div class="meta-data-overlay-center">
                                        <div class="meta-data-overlay-text">
                                            <div class="meta-center-type">Panorama</div>
                                            <div class="meta-center-title">{{ panorama.title }}</div>
                                        </div>
                                    </div>
                                    <div class="mesh">
                                        <img v-if="panorama.preview_image" :src="panorama.preview_image"
                                            :alt="panorama.title" class="image-square" />
                                    </div>
                                </a>
                            </div>
                        </div>
                    </div>

                    <div class="type-row" v-if="combined3DModels.length > 0">
                        <div class="gallery-label hexagon-adapted">{{ $t('threedmodels') }}</div>
                        <div class="type-items">
                            <div v-for="(model, index) in combined3DModels" :key="index"
                                class="image-placeholder square hexagon">

                                <a v-if="model.modelType === 'pointcloud'"
                                    :href="`https://etruscan.dh.gu.se/viewer/?q=${model.id}/pointcloud`" target="_top">
                                    <div class="meta-data-overlay-center">
                                        <div class="meta-data-overlay-text">
                                            <div class="meta-center-type">Pointcloud</div>
                                            <div class="meta-center-title">{{ model.title }}</div>
                                        </div>
                                    </div>
                                    <div class="pointcloud">
                                        <img v-if="model.preview_image" :src="model.preview_image" :alt="model.title"
                                            class="image-square" />
                                    </div>
                                </a>

                                <a v-else-if="model.modelType === 'texturedmesh'"
                                    :href="`https://etruscan.dh.gu.se/viewer/?q=${model.id}/texturedmesh`"
                                    target="_top">
                                    <div class="meta-data-overlay-center">
                                        <div class="meta-data-overlay-text">
                                            <div class="meta-center-type">Textured mesh</div>
                                            <div class="meta-center-title">{{ model.title }}</div>
                                        </div>
                                    </div>
                                    <div class="mesh">
                                        <img v-if="model.preview_image" :src="model.preview_image" :alt="model.title"
                                            class="image-square" />
                                    </div>
                                </a>
                            </div>
                        </div>
                    </div>

                    <div class="type-row" v-if="plans.length > 0">
                        <div class="gallery-label">{{ $t('drawings') }}</div>
                        <div class="type-items">
                            <div ref="plansGallery" class="plans-masonry-gallery">
                                <div v-for="(image, index) in plans" :key="index" class="plan-gallery__item">
                                    <div class="masonry-image" v-if="'iiif_file' in image"
                                        :style="getAspectStyle(image)">
                                        <a :href="`https://etruscan.dh.gu.se/viewer/?q=${id}/images&type_of_image=1&type_of_image=5&id=${image.id}`"
                                            target="_top">
                                            <div class="meta-data-overlay">
                                                <div class="meta-data-overlay-text">{{ image.title }}</div>
                                                <div class="meta-data-overlay-text"> {{ image.type_of_image[0].text }}
                                                </div>
                                            </div>
                                            <img :src="`${image.iiif_file}/full/200,/0/default.jpg`" :alt="image.title"
                                                :width="image.width" :height="image.height" class="image-square-plan" />
                                        </a>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="type-row" v-if="images.length > 0">
                        <div class="gallery-label photo-label">
                            <a :href="`${apiConfig.ADMIN_IMAGE}?q=${route.params.name}`">
                                <div>{{ $t('photographs') }}</div>
                            </a>
                            <button class="show-button theme-color-background" v-if="canShowMorePhotos"
                                @click="fetchMoreImages" :disabled="isLoading">
                                {{ $t('showall') }}
                            </button>
                        </div>
                        <div class="type-items">
                            <div ref="photoGallery" class="placeview-masonry-gallery">
                                <div v-for="(image, index) in images" :key="index" class="gallery__item">
                                    <div class="masonry-image" v-if="'iiif_file' in image"
                                        :style="getAspectStyle(image)">
                                        <a :href="`https://etruscan.dh.gu.se/viewer/?q=${id}/images&id=${image.id}`"
                                            target="_top">
                                            <div class="meta-data-overlay">
                                                <div class="meta-data-overlay-text">{{ image.title }}</div>
                                                <div class="meta-data-overlay-text">{{ image.type_of_image[0].text }}
                                                </div>
                                            </div>
                                            <img :src="`${image.iiif_file}/full/200,/0/default.jpg`" :alt="image.title"
                                                :width="image.width" :height="image.height"
                                                class="image-square-inner" />
                                        </a>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="type-row" v-if="observations.length > 0">
                        <div class="gallery-label">{{ $t('observations') }}</div>
                        <div class="type-items">
                            <div v-for="(observation, index) in observations" :key="index"
                                class="image-placeholder observation-placeholder">
                                <div class="observation-title">
                                    {{ observation.title }}
                                </div>
                                <div class="observation-date">
                                    {{ observation.date }}
                                </div>
                                <div class="observation-body" v-html="observation.observation">
                                </div>
                            </div>
                        </div>
                    </div>
                </div>


                <div class="content-table content-table-date" v-else-if="sort == 'year'">
                    <div class="type-row year-row" v-for="[year, items] in sortedGroupedByYear" :key="year">
                        <div class="gallery-label year-label">{{ year }}</div>
                        <div class="type-items year-items">
                            <div v-for="(item, index) in items" :key="index"
                                :class="(isImage(item) || isPointcloud(item) || isTexturedMeshModel(item) || isPanorama(item)) ? 'image-placeholder square' : ''">
                                <!-- If the item is an image -->
                                <div class="image-square" v-if="isImage(item) && !isPanorama(item)">
                                    <a v-if="item.iiif_file" :href="getYearImageViewerUrl(item)" target="_top">
                                        <div class="meta-data-overlay">
                                            <div class="meta-data-overlay-text">{{ item.title }}</div>
                                            <div class="meta-data-overlay-text">{{ item.type_of_image[0].text }}</div>
                                        </div>
                                        <img :src="`${item.iiif_file}/full/200,/0/default.jpg`" :alt="item.title"
                                            class="image-square-inner" />
                                    </a>
                                </div>

                                <!-- If the item is an observation -->
                                <div v-else-if="isObservation(item)" class="image-placeholder observation-placeholder">
                                    <div class="observation-title">
                                        {{ item.title }}
                                    </div>
                                    <div class="observation-date">
                                        {{ item.date }}
                                    </div>
                                    <div class="observation-body" v-html="item.observation">
                                    </div>
                                </div>

                                <!-- If the item is a model -->
                                <a v-else-if="isTexturedMeshModel(item)"
                                    :href="`https://etruscan.dh.gu.se/viewer/?q=${item.id}/texturedmesh`" target="_top">
                                    <div class="model-object">

                                        <img v-if="item.preview_image" :src="item.preview_image" :alt="item.title"
                                            class="image-square hexagon hexagon-small" />
                                    </div>
                                    <div class="meta-data-below-text meta-data-below-text-hexagon">
                                        <div class="meta-center-type">Textured mesh</div>
                                        <div class="meta-center-title">{{ item.title }}</div>
                                    </div>
                                </a>

                                <!-- If the item is a panorama -->
                                <a v-else-if="isPanorama(item)"
                                    :href="`https://etruscan.dh.gu.se/viewer/?q=${id}/panorama&id=${item.id}`" target="_top">
                                    <div class="model-object" :class="{ circle: !item.preview_image }">
                                        <img v-if="item.preview_image" :src="item.preview_image" :alt="item.title"
                                            class="image-square circle-small" />
                                    </div>
                                    <div class="meta-data-below-text meta-data-below-text-circle">
                                        <div class="meta-center-type">Panorama</div>
                                        <div class="meta-center-title">{{ item.title }}</div>
                                    </div>
                                </a>

                                <!-- If the item is a pointcloud -->
                                <a v-else-if="isPointcloud(item)"
                                    :href="`https://etruscan.dh.gu.se/viewer/?q=${item.id}/pointcloud`" target="_top">
                                    <div class="model-object">

                                        <img v-if="item.preview_image" :src="item.preview_image" :alt="item.title"
                                            class="image-square hexagon hexagon-small" />
                                    </div>
                                    <div class="meta-data-below-text meta-data-below-text-hexagon">
                                        <div class="meta-center-type">Pointcloud</div>
                                        <div class="meta-center-title">{{ item.title }}</div>
                                    </div>
                                </a>

                                <!-- If the item is an document -->
                                <a v-else-if="isDocument(item)" :href="item.upload" target="_top" download>
                                    <div class="image-placeholder document-placeholder">
                                        <div class="document-title">{{ item.title }}</div>
                                        <p class="documentlabel">{{ $t('type') }}:</p>
                                        <p class="documentdata theme-color-text">{{ item.type[0].text }}</p>
                                        <p class="documentlabel">{{ $t('size') }}:</p>
                                        <p class="documentdata theme-color-text">{{ item.size }} MB</p>
                                        <p class="documentlabel">{{ $t('published') }}:</p>
                                        <p class="documentdata theme-color-text">{{ item.date }}</p>
                                    </div>
                                </a>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
    <div class="placeview-map">
        <MapComponent />
    </div>
</template>

<style scoped>
.main-container {
    background-color: rgba(232, 228, 217, 0.5) !important;
    backdrop-filter: blur(10px) saturate(50%) brightness(100%);
}

.placeview-map {
    position: fixed;
    inset: 0;
    z-index: 0;
    pointer-events: none;
}

.gallery-controls {
    display: flex;
    gap: 10px;
    margin-left: 140px;
    margin-bottom: 15px;
    clear: both;
}

.gallery-controls .dropdown {
    float: none;
    margin: 0;
}

.select-menu {
    position: relative;
    display: inline-block;
}

.select-menu summary {
    display: block;
    cursor: pointer;
    list-style: none;
}

.select-menu summary::-webkit-details-marker {
    display: none;
}

.select-menu-options {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    z-index: 10000;
    min-width: 100%;
    overflow: hidden;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.95);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
}

.select-menu-options button {
    display: block;
    width: 100%;
    padding: 6px 14px;
    color: black;
    text-align: left;
    white-space: nowrap;
}

.select-menu-options button:hover,
.select-menu-options button.active {
    color: white;
    background-color: var(--theme-3);
}

.show-button {
    color: white;
    height: auto;
    border-radius: 4px;
    padding: 1px 6px;
    background-color: transparent;
    float: right;
    font-size: 0.85em;
    margin-top: 5px;
    transition: all 0.2s ease-in-out;
    min-width: 10px;
}

.show-button:hover {
    background-color: var(--theme-4) !important;
    transform: scale(1.05);
}

/* unvisited link */
a:link {
    font-weight: normal !important;
}

/* visited link */
a:visited {
    font-weight: normal !important;
}

.content-table {
    width: 100%;
    margin-left: 20px;
    clear: both;
    color: black;
}

.type-row {
    display: grid;
    grid-template-columns: 100px 1fr;
    gap: 20px;
    align-items: start;
    padding-top: 20px;
}

.type-items {
    min-width: 0;
}

.content-table .gallery-label {
    text-align: right;
    margin-top: 2px;
}

.photo-label {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: right;
}

.content-table-date {
    margin-bottom: 0;
}

.year-label {
    width: 100px;
    font-size: 1.5em;
    font-weight: 200;
}

.year-items {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
}

/* hide map zoom controls in placeview */
:deep(.ol-zoom) {
    display: none !important;
}

.gallery__item {
    width: 180px;
    margin-bottom: 10px;
    float: left;
}

.plan-gallery__item {
    width: 180px;
    margin-bottom: 10px;
    float: left;
}

.masonry-image {
    position: relative;
    width: 100%;
    background-color: rgba(232, 228, 217, 0.6);
    overflow: hidden;
}

.masonry-image a {
    display: block;
    height: 100%;
}

.masonry-image img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.masonry-image .meta-data-overlay {
    display: flex;
    flex-direction: column;
    justify-content: end;
    position: absolute;
    inset: 0;
    z-index: 2;
    bottom: 0px;
    opacity: 0.0;
    padding-bottom: 5px;
    background: rgba(0, 0, 0, 0.6);
    transition: all 0.2s ease-in-out;
    padding-bottom: 8px;
}

.masonry-image:hover .meta-data-overlay {
    opacity: 1.0;
}

.image-placeholder .meta-data-overlay {
    display: flex;
    flex-direction: column;
    justify-content: end;
    flex-wrap: nowrap;
    align-items: flex-start;
    opacity: 0.0;
    background: rgba(0, 0, 0, 0.6);
    transition: all 0.2s ease-in-out;
    padding-bottom: 8px;
}

.hexagon {
    clip-path: polygon(50% 0%, 95% 25%, 95% 75%, 50% 100%, 5% 75%, 5% 25%);
    background-color: rgb(180, 200, 180);
}

.heptagon {
    clip-path: polygon(50% 0%, 90% 20%, 100% 60%, 75% 100%, 25% 100%, 0% 60%, 10% 20%)
}

.hexagon-adapted {
    padding-top: 40px;
}

.hexagon-small {
    transform: scale(1.0);
    margin-top: 10px;
}

.circle {
    --circle-scale: 0.9;
    border-radius: 50%;
    background-color: rgb(180, 200, 180);
    transform: scale(var(--circle-scale));
}

.circle .meta-data-overlay-center .meta-data-overlay-text {
    transform: scale(calc(1 / var(--circle-scale)));
}

.circle-small {
    border-radius: 50%;
    background-color: rgb(180, 200, 180);
    transform: scale(0.95) !important;
    overflow: auto !important;
}

.circle-adapted {
    padding-top: 80px;
    overflow: hidden;
}

.model-object {
    width: 160px;
    height: 160px;
    margin-top: 5px;
}


.meta-data-overlay-center {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    position: absolute;
    bottom: 0px;
    opacity: 0.0;
    z-index: 10;
    padding: 0px;
    height: 100%;
    width: 100%;
    color: white;
    background: rgba(0, 0, 0, 0.6);
    transition: all 0.2s ease-in-out;
}

.image-placeholder:hover .meta-data-overlay-center {
    opacity: 1.0;
}

.plan-placeholder .meta-data-overlay {
    color: black;
    background: linear-gradient(rgba(255, 255, 255, 0.0) 50%, rgba(255, 255, 255, 0.8) 100%);
    transition: all 0.2s ease-in-out;
}

.image-placeholder:hover .meta-data-overlay {
    opacity: 1.0;
}

.meta-data-overlay .meta-data-overlay-text {
    font-size: 0.8em;
    width: auto;
}

.meta-data-below-text {
    font-size: 1.0em;
    width: 160px;
    height: 160px;
    position: relative;
    display: flex;
    flex-direction: column;
    flex-wrap: nowrap;
    align-items: center;
    justify-content: center;
    margin-top: -160px;
    opacity: 0.0;
    background-color: rgb(0, 0, 0, 0.6);
    transition: all 0.2s ease-in-out;
    transform: scale(1.05);
}

.meta-data-below-text:hover {
    opacity: 1.0;
}

.meta-data-below-text-hexagon {
    clip-path: polygon(50% 0%, 95% 25%, 95% 75%, 50% 100%, 5% 75%, 5% 25%);
}

.meta-data-below-text-circle {
    clip-path: circle(45%);
}

.meta-center-type {
    font-size: 1.0em;
    color: white;
    text-align: center;
}

.meta-center-title {
    font-size: 0.8em;
    color: rgb(200, 200, 200);
    text-align: center;
}


.pointcloud {
    transform: scale(1.15);
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-top: 0px;
    height: 100% !important;
}

.mesh {
    transform: scale(1.2);
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-top: 0px;
    height: 100% !important;
    width: auto !important;
}

.hexagon img {
    opacity: 1;
    object-fit: cover;
}

@media screen and (max-width: 900px) {

    #app .main-container {
        padding: 0px !important;
        height: 100dvh !important;
        min-height: 0 !important;
        overflow-y: auto !important;
        -webkit-overflow-scrolling: touch;
    }

    #app .place-gallery-container {
        padding: 0px !important;
        margin-left: 0px;
        float: none !important;
        overflow: visible !important;
        width: 100%;
    }

    #app .place-view {
        width: 100% !important;
        padding-top: 20px !important;
        margin-left: 0px !important;
        padding-bottom: 20px;
    }

    .content-table {
        margin-left: 0;
    }

    .type-row {
        grid-template-columns: 70px 1fr;
    }

    .type-row .gallery-label {
        margin-top: 12px;
    }

    .main-container.is-year-view .year-row {
        grid-template-columns: 55px 1fr;
        gap: 10px;
    }

    .main-container.is-year-view .year-label {
        width: 55px;
    }

    .gallery-controls {
        flex-wrap: wrap;
        margin-left: 15px;
        margin-bottom: 10px;
    }

    .square {
        width: 120px;
        height: 120px;
    }

    .gallery__item,
    .plan-gallery__item {
        width: 120px;
        margin-bottom: 8px;
    }

    .main-container.is-year-view .year-items .square,
    .main-container.is-year-view .year-items .model-object,
    .main-container.is-year-view .year-items .meta-data-below-text {
        width: 130px;
        height: 130px;
    }

    .type-row {
        padding-bottom: 10px;
    }

    .main-container.is-year-view .year-items .square {
        width: 140px;
        height: 140px;
    }

    .main-container.is-year-view .year-items .model-object {
        margin-top: 5px;
    }

    .main-container.is-year-view .year-items .meta-data-below-text {
        margin-top: -130px;
    }

    .placeview-masonry-gallery {
        width: 100%;
    }

    .document-placeholder {
        max-width: 280px;
    }

    .documentlabel {
        display: none;
    }

    .documentdata {
        display: none;
    }

    .observation-placeholder {
        max-width: 90%;
    }
}
</style>
