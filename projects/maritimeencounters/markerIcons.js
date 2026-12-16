import L from "leaflet";
import { maritimeencountersStore } from "./store";

// Distinct colours, so the same type keeps its colour in the markers, the
// legend, the dropdown and the site card.
const PALETTE = [
  "#e6194b", "#4363d8", "#3cb44b", "#f58231", "#911eb4", "#42d4f4",
  "#f032e6", "#9a6324", "#469990", "#800000", "#000075", "#808000",
];

// Resources (data types) take the first colours, so no two of them share one
// (there are fewer of them than colours); the other site types come after and
// may repeat colours. Each group keeps the API's order (most sites first).
export function typeColor(text) {
  const types = maritimeencountersStore().siteTypes;
  const ordered = [...types.filter((t) => t.is_data_type), ...types.filter((t) => !t.is_data_type)];
  const index = ordered.findIndex((t) => t.text === text);
  return index === -1 ? "#666" : PALETTE[index % PALETTE.length];
}

// ---- Pie-chart marker ----

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(cx, cy, r, startAngle, endAngle) {
  const s = polarToCartesian(cx, cy, r, endAngle);
  const e = polarToCartesian(cx, cy, r, startAngle);
  const large = endAngle - startAngle <= 180 ? "0" : "1";
  return `M ${cx} ${cy} L ${s.x} ${s.y} A ${r} ${r} 0 ${large} 0 ${e.x} ${e.y} Z`;
}

const pieIcons = new Map();

// Round marker split into one slice per type, in the type colours, with the
// number of types in the middle. `selected` makes it larger with a dark ring.
// Icons are cached, so the same types always give the same icon object.
export function pieIcon(types, selected = false) {
  const key = `${types.join("|")}#${selected}`;
  if (pieIcons.has(key)) return pieIcons.get(key);

  const n = types.length;
  const size = 32 + n * 4 + (selected ? 10 : 0);
  const half = size / 2;
  const r = half - (selected ? 4 : 2);

  // A single type is a full circle; an arc from 0 to 360 degrees would draw nothing.
  const segments = n === 1
    ? `<circle cx="${half}" cy="${half}" r="${r}" fill="${typeColor(types[0])}" stroke="white" stroke-width="1"/>`
    : types
        .map((t, i) => {
          const a0 = (360 / n) * i;
          const a1 = (360 / n) * (i + 1);
          return `<path d="${describeArc(half, half, r, a0, a1)}" fill="${typeColor(t)}" stroke="white" stroke-width="1"/>`;
        })
        .join("");
  const ring = selected
    ? `<circle cx="${half}" cy="${half}" r="${r + 1.5}" fill="none" stroke="#222" stroke-width="3"/>`
    : "";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    ${segments}
    ${ring}
    <circle cx="${half}" cy="${half}" r="${half / 2}" fill="white" stroke="#333" stroke-width="1"/>
    <text x="${half}" y="${half + 4}" text-anchor="middle" font-size="11" font-weight="bold" fill="#333">${n}</text>
  </svg>`;

  const icon = L.divIcon({
    html: svg,
    className: "pie-marker-icon",
    iconSize: [size, size],
    iconAnchor: [half, half],
  });
  pieIcons.set(key, icon);
  return icon;
}
