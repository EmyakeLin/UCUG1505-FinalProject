// Pure math for 4-point planar homography and silhouette-to-building black-box mapping.
export const UNIT_QUAD = [
 {x: 0, y: 0},
 {x: 1, y: 0},
 {x: 1, y: 1},
 {x: 0, y: 1}
];

function gaussianSolve(matrix, rhs) {
 const n = rhs.length;
 const a = matrix.map((row, i) => [...row, rhs[i]]);
 for (let col = 0; col < n; col++) {
  let pivot = col;
  let best = Math.abs(a[col][col]);
  for (let row = col + 1; row < n; row++) {
   const value = Math.abs(a[row][col]);
   if (value > best) {
    best = value;
    pivot = row;
   }
  }
  if (best < 1e-9) return null;
  if (pivot !== col) {
   const temp = a[col];
   a[col] = a[pivot];
   a[pivot] = temp;
  }
  const div = a[col][col];
  for (let k = col; k <= n; k++) a[col][k] /= div;
  for (let row = 0; row < n; row++) {
   if (row === col) continue;
   const factor = a[row][col];
   if (Math.abs(factor) < 1e-12) continue;
   for (let k = col; k <= n; k++) a[row][k] -= factor * a[col][k];
  }
 }
 return a.map(row => row[n]);
}

/**
 * Solve 3x3 homography matrix mapping srcQuad[i] -> dstQuad[i] for i = 0..3.
 * Returns flat 9-element array or null if degenerate.
 */
export function solveHomography(srcQuad, dstQuad) {
 if (!Array.isArray(srcQuad) || !Array.isArray(dstQuad) || srcQuad.length !== 4 || dstQuad.length !== 4) return null;
 const matrix = [];
 const rhs = [];
 for (let i = 0; i < 4; i++) {
  const s = srcQuad[i];
  const d = dstQuad[i];
  if (!s || !d || !Number.isFinite(s.x) || !Number.isFinite(s.y) || !Number.isFinite(d.x) || !Number.isFinite(d.y)) {
   return null;
  }
  matrix.push([s.x, s.y, 1, 0, 0, 0, -d.x * s.x, -d.x * s.y]);
  rhs.push(d.x);
  matrix.push([0, 0, 0, s.x, s.y, 1, -d.y * s.x, -d.y * s.y]);
  rhs.push(d.y);
 }
 const h = gaussianSolve(matrix, rhs);
 return h ? [...h, 1] : null;
}

/**
 * Apply 3x3 homography matrix H to point (u, v).
 */
export function applyHomography(H, u, v) {
 if (!H || H.length !== 9) return null;
 const w = H[6] * u + H[7] * v + H[8];
 if (!Number.isFinite(w) || Math.abs(w) < 1e-7) return null;
 return {
  x: (H[0] * u + H[1] * v + H[2]) / w,
  y: (H[3] * u + H[4] * v + H[5]) / w
 };
}

/**
 * Map normalized rectified plane coordinate (nx, ny in 0..1) into world (x, z).
 */
export function rectifiedToWorld(nx, ny, worldWidth, worldDepth, margin = 1.6) {
 const usableW = Math.max(4, worldWidth - margin * 2);
 const usableD = Math.max(4, worldDepth - margin * 2);
 return {
  x: (nx - 0.5) * usableW,
  z: (ny - 0.5) * usableD
 };
}

// Exact GLB footprint table (D units, measured from prototype_b/assets/models/*.glb).
export const BUILDING_FOOTPRINTS = [
 {key: 'arch', w: 5.89, d: 2.17, area: 12.78, tags: ['elongated', 'play']},
 {key: 'monolith', w: 3.92, d: 3.92, area: 15.37, tags: ['dark', 'compact']},
 {key: 'bowl', w: 4.0, d: 4.0, area: 16.0, tags: ['warm', 'compact']},
 {key: 'sunlight', w: 4.4, d: 4.4, area: 19.36, tags: ['warm', 'compact']},
 {key: 'nest', w: 5.22, d: 4.64, area: 24.22, tags: ['green', 'compact']},
 {key: 'repair_workshop', w: 7.1, d: 6.11, area: 43.38, tags: ['cool', 'medium']},
 {key: 'welcome_station', w: 7.4, d: 6.4, area: 47.36, tags: ['cool', 'medium']},
 {key: 'quiet_garden', w: 7.4, d: 6.4, area: 47.36, tags: ['green', 'dark', 'medium']},
 {key: 'material_processing', w: 7.6, d: 6.31, area: 47.96, tags: ['medium']},
 {key: 'energy_research', w: 7.6, d: 6.31, area: 47.96, tags: ['dark', 'cool', 'medium']},
 {key: 'community_kitchen', w: 7.8, d: 6.4, area: 49.92, tags: ['warm', 'green', 'medium']},
 {key: 'workshop', w: 8.42, d: 6.93, area: 58.35, tags: ['green', 'medium']},
 {key: 'learning_room', w: 9.0, d: 7.6, area: 68.4, tags: ['cool', 'medium']},
 {key: 'medical_station', w: 8.4, d: 8.2, area: 68.88, tags: ['cool', 'medium']},
 {key: 'ball_home', w: 9.2, d: 10.78, area: 99.18, tags: ['warm', 'large']},
 {key: 'community_plaza', w: 10.0, d: 10.5, area: 105.0, tags: ['large']},
 {key: 'public_forum', w: 10.0, d: 10.5, area: 105.0, tags: ['large']},
 {key: 'ball_restaurant', w: 11.0, d: 9.65, area: 106.15, tags: ['warm', 'large']}
];

/**
 * Return a prioritized black-box list of candidate building keys matching the placed object's real size
 * (area + aspect ratio first, with subtle color/seed variation).
 */
export function classifySilhouette({width = 4.0, depth = 4.0, r = 0.5, g = 0.5, b = 0.5, seed = 0} = {}) {
 const w = Math.max(1.0, Number.isFinite(width) ? width : 4.0);
 const d = Math.max(1.0, Number.isFinite(depth) ? depth : 4.0);
 const area = w * d;
 const aspect = Math.max(w, d) / Math.min(w, d);
 const lum = 0.299 * r + 0.587 * g + 0.114 * b;

 const colorTag =
  lum < 0.28 ? 'dark' :
  r - b > 0.14 ? 'warm' :
  g - r > 0.06 && g >= b ? 'green' :
  b - r > 0.08 ? 'cool' : '';

 const scored = BUILDING_FOOTPRINTS.map((entry, idx) => {
  const areaDiff = Math.abs(Math.log(area / entry.area));
  const entryAspect = Math.max(entry.w, entry.d) / Math.min(entry.w, entry.d);
  const aspectDiff = Math.abs(Math.log(aspect / entryAspect));
  const colorBonus = colorTag && entry.tags.includes(colorTag) ? 0.28 : 0;
  const seedJitter = (((idx + 1) * 37 + Math.abs(Math.floor(seed)) * 13) % 11) * 0.015;
  const cost = areaDiff * 2.5 + aspectDiff * 0.9 - colorBonus + seedJitter;
  return {key: entry.key, cost};
 });

 scored.sort((a, b) => a.cost - b.cost);
 return scored.map(item => item.key);
}

/**
 * Test whether a detected blob belongs to an already-remembered physical object on the desk.
 */
export function matchesRememberedZone(blob, zone) {
 if (!blob || !zone) return false;
 const tolX = Math.max(3.2, zone.width * 0.75 + 2.2);
 const tolZ = Math.max(3.2, zone.depth * 0.75 + 2.2);
 return Math.abs(blob.x - zone.x) <= tolX && Math.abs(blob.z - zone.z) <= tolZ;
}

/**
 * Update remembered desk objects against current camera blobs.
 * Objects remain remembered while present (even with minor jitter/brief occlusion)
 * and only clear after continuous absence >= clearAfterSeconds.
 */
export function filterNewCameraBlobs(blobs = [], zones = [], dt = 0.14, clearAfterSeconds = 2.8) {
 for (let i = zones.length - 1; i >= 0; i--) {
  const zone = zones[i];
  const present = blobs.some(blob => matchesRememberedZone(blob, zone));
  if (present) {
   zone.absentTime = 0;
  } else {
   zone.absentTime = (zone.absentTime || 0) + dt;
   if (zone.absentTime >= clearAfterSeconds) zones.splice(i, 1);
  }
 }
 return blobs.filter(blob => !zones.some(zone => matchesRememberedZone(blob, zone)));
}
