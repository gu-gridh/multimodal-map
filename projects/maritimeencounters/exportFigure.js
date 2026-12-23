// Downloads for the similarity page: files, charts (SVG and PNG) and the map (PNG with
// the OpenStreetMap basemap, or SVG on Natural Earth coastlines and borders).
//
// The map is drawn from a "figure": what the map shows, as lines and points in the
// map's pixel coordinates, built by SimilarityMap.vue. The same figure is drawn to a
// canvas (PNG) or written as SVG, so both match the screen.
import * as echarts from "echarts/core";
import { SVGRenderer, CanvasRenderer } from "echarts/renderers";
import { LegendComponent } from "echarts/components";
import landUrl from "./geo/ne_50m_land_europe.json?url";
import bordersUrl from "./geo/ne_50m_admin_0_boundary_lines_land_europe.json?url";

echarts.use([SVGRenderer, CanvasRenderer, LegendComponent]);

export const download = (content, filename, type) => {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const slug = (text) =>
  String(text).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");

// ---- Charts ----

// A chart as vector SVG: the same option drawn again by ECharts' SVG renderer.
export const chartSvg = (option, width, height) => {
  const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width, height });
  chart.setOption({ ...option, animation: false, backgroundColor: "#ffffff" });
  const svg = chart.renderToSVGString();
  chart.dispose();
  return svg;
};

// A chart as PNG at three times the given size, drawn again off screen.
export const chartPng = (option, width, height) => {
  const el = document.createElement("div");
  const chart = echarts.init(el, null, { renderer: "canvas", width, height });
  chart.setOption({ ...option, animation: false, backgroundColor: "#ffffff" });
  const url = chart.getDataURL({ type: "png", pixelRatio: 3, backgroundColor: "#ffffff" });
  chart.dispose();
  return fetch(url).then((r) => r.blob());
};

// ---- Map ----

const LAND = "#ececec";
const LAND_STROKE = "#b9b9b9";
const BORDER = "#c4c4c4";
const TEXT = "#191919";

let geography = null;
const loadGeography = async () => {
  if (!geography) {
    const [land, borders] = await Promise.all([fetch(landUrl), fetch(bordersUrl)].map((p) => p.then((r) => r.json())));
    geography = { land, borders };
  }
  return geography;
};

const fmt = (n) => Math.round(n * 10) / 10;
const escapeXml = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));

// Rings or lines of a GeoJSON geometry as lists of [lng, lat].
const parts = (geometry) => {
  switch (geometry.type) {
    case "Polygon": return geometry.coordinates;
    case "MultiPolygon": return geometry.coordinates.flat();
    case "LineString": return [geometry.coordinates];
    case "MultiLineString": return geometry.coordinates;
    default: return [];
  }
};

const pathData = (geometry, project, close) =>
  parts(geometry).map((ring) =>
    ring.map(([lng, lat], i) => {
      const [x, y] = project(lat, lng);
      return `${i ? "L" : "M"}${fmt(x)} ${fmt(y)}`;
    }).join("") + (close ? "Z" : "")
  ).join("");

// Legend in the lower left corner: [{ kind: "dot" | "ring" | "line" | "number", color, label, ... }]
const LEGEND = { pad: 10, row: 18, font: 12 };
const legendSize = (legend) => ({
  width: 26 + Math.max(...legend.map((l) => l.label.length)) * LEGEND.font * 0.55 + LEGEND.pad * 2,
  height: legend.length * LEGEND.row + LEGEND.pad * 2 - 4,
});

const svgPoint = (p, [x, y]) => {
  const common = `fill="${p.fill}" fill-opacity="${p.opacity ?? 1}" stroke="${p.stroke}" stroke-width="${p.strokeWidth ?? 1}"`;
  let out = `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${p.r}" ${common}/>`;
  if (p.label) {
    out += `<text x="${fmt(x)}" y="${fmt(y)}" text-anchor="middle" dominant-baseline="central" ` +
      `font-family="Helvetica, Arial, sans-serif" font-size="${p.r + 2}" font-weight="700" fill="${p.labelColor || TEXT}">${escapeXml(p.label)}</text>`;
  }
  return out;
};

// Lower left corner of the frame: its left edge and bottom edge, in map pixels.
const svgLegend = (legend, left, bottom) => {
  if (!legend.length) return "";
  const { width, height: h } = legendSize(legend);
  const x0 = left + 12, y0 = bottom - h - 12;
  let out = `<g font-family="Helvetica, Arial, sans-serif" font-size="${LEGEND.font}" fill="${TEXT}">` +
    `<rect x="${x0}" y="${y0}" width="${fmt(width)}" height="${h}" rx="6" fill="#ffffff" fill-opacity="0.92" stroke="#d0d0d0"/>`;
  legend.forEach((l, i) => {
    const cx = x0 + LEGEND.pad + 8, cy = y0 + LEGEND.pad + 6 + i * LEGEND.row;
    if (l.kind === "line") {
      out += `<line x1="${cx - 8}" y1="${cy}" x2="${cx + 8}" y2="${cy}" stroke="${l.color}" stroke-width="2.5"${l.dash ? ` stroke-dasharray="${l.dash}"` : ""}/>`;
    } else {
      out += svgPoint({ r: l.r || 5, fill: l.kind === "ring" ? "#ffffff" : l.color, stroke: l.kind === "ring" ? l.color : l.edge || "#ffffff",
        strokeWidth: l.kind === "ring" ? 1.5 : 1, label: l.number, labelColor: TEXT }, [cx, cy]);
    }
    out += `<text x="${cx + 16}" y="${cy}" dominant-baseline="central">${escapeXml(l.label)}</text>`;
  });
  return out + "</g>";
};

const svgFeatures = (figure) => {
  const { project } = figure;
  let out = "";
  for (const l of figure.lines) {
    const [x1, y1] = project(...l.a), [x2, y2] = project(...l.b);
    out += `<line x1="${fmt(x1)}" y1="${fmt(y1)}" x2="${fmt(x2)}" y2="${fmt(y2)}" stroke="${l.color}" ` +
      `stroke-width="${l.width}" stroke-opacity="${l.opacity ?? 1}"${l.dash ? ` stroke-dasharray="${l.dash}"` : ""} stroke-linecap="round"/>`;
  }
  for (const p of figure.points) out += svgPoint(p, project(p.lat, p.lng));
  return out;
};

// The map as SVG: coastlines and borders from Natural Earth, then the figure.
// Only figure.crop, the part of the map not covered by the page's controls.
export const mapSvg = async (figure) => {
  const { land, borders } = await loadGeography();
  const { project, crop } = figure;
  const { x, y, width, height } = crop;
  const landPaths = land.features.map((f) => pathData(f.geometry, project, true)).join("");
  const borderPaths = borders.features.map((f) => pathData(f.geometry, project, false)).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}">` +
    `<defs><clipPath id="frame"><rect x="${x}" y="${y}" width="${width}" height="${height}"/></clipPath></defs>` +
    `<g clip-path="url(#frame)">` +
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#ffffff"/>` +
    `<path d="${landPaths}" fill="${LAND}" stroke="${LAND_STROKE}" stroke-width="0.6" fill-rule="evenodd"/>` +
    `<path d="${borderPaths}" fill="none" stroke="${BORDER}" stroke-width="0.5"/>` +
    svgFeatures(figure) +
    svgLegend(figure.legend, x, y + height) +
    `<text x="${x + width - 6}" y="${y + height - 6}" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="9" fill="#777777">Coastlines and borders: Natural Earth</text>` +
    `</g></svg>`;
};

// The map as PNG: the basemap tiles as shown, then the figure drawn on top, at `scale`.
// Only figure.crop, the part of the map not covered by the page's controls.
export const mapPng = async (figure, mapContainer, scale = 2) => {
  const { width, height, crop } = figure;
  const canvas = document.createElement("canvas");
  canvas.width = crop.width * scale;
  canvas.height = crop.height * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.translate(-crop.x, -crop.y);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  // Tiles are loaded with crossOrigin, so drawing them keeps the canvas exportable.
  const box = mapContainer.getBoundingClientRect();
  for (const img of mapContainer.querySelectorAll(".leaflet-tile-pane img.leaflet-tile-loaded")) {
    const r = img.getBoundingClientRect();
    ctx.drawImage(img, r.left - box.left, r.top - box.top, r.width, r.height);
  }

  // The features and legend: the SVG drawn onto the canvas.
  const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    svgFeatures(figure) + svgLegend(figure.legend, crop.x, crop.y + crop.height) +
    `<rect x="${crop.x + crop.width - 182}" y="${crop.y + crop.height - 17}" width="182" height="17" fill="#ffffff" fill-opacity="0.8"/>` +
    `<text x="${crop.x + crop.width - 6}" y="${crop.y + crop.height - 5}" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="10" fill="#444444">© OpenStreetMap contributors</text></svg>`;
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([overlay], { type: "image/svg+xml" }));
  await img.decode();
  ctx.drawImage(img, 0, 0, width, height);
  URL.revokeObjectURL(img.src);

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
};
