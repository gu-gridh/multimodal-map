// Outline of an ore region on a lead isotope chart: the ellipse holding 95% of its ore
// samples, if they were normally spread around their mean. Ore regions often have a few
// samples far off (radiogenic ores, entry errors) that would blow the ellipse up, so those
// are left out first: samples beyond the 99.9% ellipse of all samples.

const CHI2_95 = 5.991;  // chi-square, 2 degrees of freedom: 95%
const CHI2_999 = 13.82; // 99.9%
const MIN_SAMPLES = 4;

const meanCov = (pts) => {
  const n = pts.length;
  const mx = pts.reduce((a, p) => a + p[0], 0) / n;
  const my = pts.reduce((a, p) => a + p[1], 0) / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (const [x, y] of pts) {
    sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); syy += (y - my) ** 2;
  }
  return { mx, my, a: sxx / (n - 1), b: sxy / (n - 1), c: syy / (n - 1) };
};

// Squared Mahalanobis distance of p from the mean.
const mahalanobis2 = ({ mx, my, a, b, c }, [x, y]) => {
  const det = a * c - b * b;
  if (det <= 0) return 0;
  const dx = x - mx, dy = y - my;
  return (c * dx * dx - 2 * b * dx * dy + a * dy * dy) / det;
};

// [[x, y], ...] around the ellipse, or null when there are too few samples.
export const ellipse = (points, steps = 72) => {
  if (points.length < MIN_SAMPLES) return null;
  let stats = meanCov(points);
  const kept = points.filter((p) => mahalanobis2(stats, p) <= CHI2_999);
  if (kept.length >= MIN_SAMPLES && kept.length < points.length) stats = meanCov(kept);
  const { mx, my, a, b, c } = stats;
  // Axes of the ellipse: the eigenvectors of the covariance matrix
  const mid = (a + c) / 2, diff = Math.sqrt(((a - c) / 2) ** 2 + b * b);
  const l1 = mid + diff, l2 = Math.max(mid - diff, 0);
  if (!(l1 > 0)) return null;
  const angle = 0.5 * Math.atan2(2 * b, a - c);
  const r1 = Math.sqrt(CHI2_95 * l1), r2 = Math.sqrt(CHI2_95 * l2);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const out = [];
  for (let i = 0; i < steps; i++) {
    const t = (2 * Math.PI * i) / steps;
    const u = r1 * Math.cos(t), v = r2 * Math.sin(t);
    out.push([mx + u * cos - v * sin, my + u * sin + v * cos]);
  }
  return out;
};

// [min, max] of the ellipse's points along one axis (0 = x, 1 = y).
export const extent = (pts, axis) => [Math.min(...pts.map((p) => p[axis])), Math.max(...pts.map((p) => p[axis]))];
