// Each sheet is an instrument. The sound sheet projects a pressure membrane,
// the optical sheet prints isolines of rectified light, and the colony sheet
// traces the residents as living cells. All coordinates below are local to A.
const TAU = Math.PI * 2;
const INK = {
  ground: '#092e32', shadow: '#051f26', under: '#19494a', grid: '#54837a',
  mint: '#abedd0', ivory: '#e7efd4', amber: '#f6bb70', moss: '#72bc9f'
};
const PRINT = {
  density: 1.6, grainTile: 64, membraneRibs: 46, membraneSamples: 104, membraneMeridians: 18,
  contourStep: 0.09, echoHalfLife: 0.63, maxFrame: 0.15, cellFilaments: 26
};
const clamp = (value, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, value));

function paper(canvas) {
  const context = canvas.getContext('2d', {alpha: false});
  const tile = document.createElement('canvas');
  tile.width = tile.height = PRINT.grainTile;
  const brush = tile.getContext('2d');
  const ink = brush.createImageData(tile.width, tile.height);
  let s = 37;
  for (let p = 0; p < ink.data.length; p += 4) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const luminous = (s >>> 24) > 127;
    ink.data[p] = ink.data[p + 1] = ink.data[p + 2] = luminous ? 255 : 0;
    ink.data[p + 3] = (s >>> 27) * 0.44;
  }
  brush.putImageData(ink, 0, 0);
  const grain = context.createPattern(tile, 'repeat');
  let background;
  function begin() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w <= 1 || h <= 1) return null;
    const scale = Math.min(window.devicePixelRatio || 1, PRINT.density);
    const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
    if (!background || canvas.width !== width || canvas.height !== height) {
      canvas.width = width; canvas.height = height;
      context.setTransform(width / w, 0, 0, height / h, 0, 0);
      background = context.createRadialGradient(w * 0.48, h * 0.46, 0, w * 0.48, h * 0.46, w * 0.68);
      background.addColorStop(0, INK.under);
      background.addColorStop(0.59, INK.ground); background.addColorStop(1, INK.shadow);
    }
    context.globalAlpha = 1;
    context.fillStyle = background; context.fillRect(0, 0, w, h);
    context.lineWidth = 1;
    return {c: context, w, h, u: Math.min(w, h)};
  }
  function finish(w, h) {
    context.globalAlpha = 1;
    context.fillStyle = grain; context.fillRect(0, 0, w, h);
  }
  return {begin, finish};
}

function arc(c, x, y, r) {
  c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke();
}
function dot(c, x, y, r) {
  c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
}
function line(c, ax, ay, bx, by) {
  c.moveTo(ax, ay); c.lineTo(bx, by);
}
function sampleLoop(sequence, phase, fallback) {
  if (!sequence?.length) return fallback;
  const index = ((phase % 1 + 1) % 1) * sequence.length;
  const i = Math.floor(index), part = index - i;
  return sequence[i] * (1 - part) + sequence[(i + 1) % sequence.length] * part;
}

function cymatics(sheet, audio, t) {
  const surface = sheet.begin();
  if (!surface) return;
  const {c, w, h, u} = surface;
  const cx = w * 0.5, cy = h * 0.51;
  const live = audio?.active === true;
  const {level = 0, low = 0, mid = 0, high = 0} = live ? audio : {};
  const rx = Math.min(w * 0.40, h * 0.84);
  const ry = Math.min(h * 0.38, rx * 0.73);
  const tilt = 0.30 + 0.13 * Math.sin(t * 0.12);
  const ca = Math.cos(tilt), sa = Math.sin(tilt);

  // Engraved axes remain when the microphone falls silent.
  c.strokeStyle = INK.grid; c.lineWidth = 0.6; c.globalAlpha = 0.40;
  c.beginPath();
  line(c, w * 0.06, cy, w * 0.14, cy); line(c, w * 0.86, cy, w * 0.94, cy);
  for (let i = -3; i <= 3; i++) {
    const y = cy + i * u * 0.065, tick = i === 0 ? u * 0.03 : u * 0.012;
    line(c, w * 0.07, y, w * 0.07 + tick, y); line(c, w * 0.93 - tick, y, w * 0.93, y);
  }
  c.stroke();

  function project(angle, f) {
    const rad = 0.24 + f * 0.72;
    const taper = Math.sin(f * Math.PI);
    const phase = angle / TAU;
    const pressure = (sampleLoop(audio?.wave, phase, 128) - 128) / 128;
    const spectrum = sampleLoop(audio?.bands, phase + f * 0.12, 0) / 255;
    const lobes = low * Math.sin(angle * 3 - t * 1.8) +
      mid * Math.cos(angle * 5 + f * TAU - t) + high * Math.sin(angle * 9 + t * 2.3);
    const membrane = taper * (0.11 * Math.cos(angle * 2 + f * TAU - t * 0.33) +
      lobes * 0.29 + pressure * 0.54 + spectrum * 0.24);
    const x = Math.cos(angle) * rad, y = Math.sin(angle) * rad;
    return [
      cx + rx * (x * ca - y * sa),
      cy + ry * ((x * sa + y * ca) * 0.67 + membrane - taper * (0.14 + level * 0.22))
    ];
  }
  const ribs = live ? PRINT.membraneRibs : 20;
  for (let i = 0; i < ribs; i++) {
    const f = i / (ribs - 1), accent = live && i % 11 === 0;
    c.globalAlpha = live ? 0.38 + 0.36 * (1 - f) : 0.21 + 0.18 * f;
    c.strokeStyle = accent ? INK.amber : (i % 3 ? INK.mint : INK.ivory);
    c.lineWidth = accent ? 1.05 : 0.7;
    c.beginPath();
    for (let k = 0; k <= PRINT.membraneSamples; k++) {
      const [x, y] = project(k / PRINT.membraneSamples * TAU, f);
      if (k === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.closePath(); c.stroke();
  }
  c.globalAlpha = live ? 0.32 : 0.15; c.strokeStyle = INK.moss; c.lineWidth = 0.55;
  c.beginPath();
  for (let i = 0; i < PRINT.membraneMeridians; i++) {
    const angle = TAU * i / PRINT.membraneMeridians;
    for (let k = 0; k < ribs; k++) {
      const [x, y] = project(angle, k / (ribs - 1));
      if (!k) c.moveTo(x, y); else c.lineTo(x, y);
    }
  }
  c.stroke();
  sheet.finish(w, h);
}

// Intersect each grid cell's four actual camera samples with an ink level.
// For ambiguous saddles the center brightness decides which arms meet.
function contour(c, field, threshold, cols, rows, x0, y0, dx, dy) {
  c.beginPath();
  for (let y = 0; y < rows - 1; y++) for (let x = 0; x < cols - 1; x++) {
    const i = y * cols + x;
    const a = field[i], b = field[i + 1], d = field[i + cols], e = field[i + cols + 1];
    const mask = +(a >= threshold) | (+(b >= threshold) << 1) |
      (+(e >= threshold) << 2) | (+(d >= threshold) << 3);
    if (mask === 0 || mask === 15) continue;
    const px = x0 + x * dx, py = y0 + y * dy;
    const points = [];
    if ((a >= threshold) !== (b >= threshold)) points.push([px + dx * (threshold - a) / (b - a), py]);
    if ((b >= threshold) !== (e >= threshold)) points.push([px + dx, py + dy * (threshold - b) / (e - b)]);
    if ((d >= threshold) !== (e >= threshold)) points.push([px + dx * (threshold - d) / (e - d), py + dy]);
    if ((a >= threshold) !== (d >= threshold)) points.push([px, py + dy * (threshold - a) / (d - a)]);
    if (points.length === 4 && ((a + b + d + e) / 4 >= threshold) === (a >= threshold)) points.push(points.shift());
    for (let k = 0; k < points.length; k += 2) line(c, ...points[k], ...points[k + 1]);
  }
  c.stroke();
}

function opticalPrint(sheet) {
  let afterimage = new Float32Array(0), terrain = new Float32Array(0), prior = null;
  return function drawVision(vision, dt) {
    const surface = sheet.begin();
    if (!surface) return;
    const {c, w, h, u} = surface;
    const cols = vision?.cols || 24, rows = vision?.rows || 18;
    const live = vision?.active && vision.field?.length === cols * rows;
    const margin = u * 0.115, dx = (w - 2 * margin) / (cols - 1), dy = (h - 2 * margin) / (rows - 1);
    if (!live || afterimage.length !== cols * rows) {
      if (afterimage.length !== cols * rows) {
        afterimage = new Float32Array(cols * rows); terrain = new Float32Array(cols * rows);
      } else if (prior) afterimage.fill(0);
      prior = null;
    }
    if (live) {
      const attenuation = 0.5 ** (dt / PRINT.echoHalfLife);
      // Sequence-less snapshots may be shared or cloned on every frame.
      // New motion comes only from a changed measured light value.
      for (let i = 0; i < terrain.length; i++) {
        const motion = prior ? Math.abs(vision.field[i] - prior[i]) / 88 : 0;
        afterimage[i] = Math.max(afterimage[i] * attenuation, clamp(motion));
        terrain[i] = clamp(0.57 * vision.field[i] / 255 + 0.31 * (vision.mask?.[i] || 0) / 255 +
          0.12 * afterimage[i]);
      }
      prior = vision.field;
    }
    c.fillStyle = INK.moss;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y * cols + x, value = live ? terrain[i] : 0;
      c.globalAlpha = 0.18 + value * 0.49;
      const px = margin + x * dx, py = margin + y * dy;
      const rad = live ? 0.6 + value * 1.1 : 0.7;
      c.fillRect(px - rad / 2, py - rad / 2, rad, rad);
      if (live && afterimage[i] > 0.12) {
        c.globalAlpha = afterimage[i] * 0.7;
        c.fillStyle = INK.amber; dot(c, px, py, 0.9 + afterimage[i] * 1.8);
        c.fillStyle = INK.moss;
      }
    }
    if (live) {
      for (let value = PRINT.contourStep; value < 1; value += PRINT.contourStep) {
        c.globalAlpha = 0.4 + value * 0.6; c.lineWidth = 0.7 + value * 0.7;
        c.strokeStyle = value > 0.60 ? INK.ivory : INK.mint;
        contour(c, terrain, value, cols, rows, margin, margin, dx, dy);
      }
      c.strokeStyle = INK.amber; c.globalAlpha = 0.72; c.lineWidth = 1;
      contour(c, afterimage, 0.28, cols, rows, margin, margin, dx, dy);
      for (const obj of vision.objects || []) {
        const x = margin + obj.nx * (w - 2 * margin), y = margin + obj.ny * (h - 2 * margin);
        c.globalAlpha = obj.settled ? 0.85 : 0.5;
        c.strokeStyle = obj.settled ? INK.ivory : INK.amber;
        const radius = u * 0.019;
        c.beginPath(); c.arc(x, y, radius, -TAU / 4, -TAU / 4 + TAU * (0.07 + obj.progress * 0.92)); c.stroke();
      }
    }
    c.globalAlpha = 0.58; c.lineWidth = 0.8; c.strokeStyle = INK.grid;
    c.beginPath();
    for (const [sx, sy] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
      const x = sx < 0 ? margin * 0.6 : w - margin * 0.6, y = sy < 0 ? margin * 0.6 : h - margin * 0.6;
      c.moveTo(x - sx * u * 0.045, y); c.lineTo(x, y); c.lineTo(x, y - sy * u * 0.045);
    }
    c.stroke();
    sheet.finish(w, h);
  };
}

function seedFor(id) {
  let seed = 2166136261;
  for (const ch of String(id)) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
  return (seed >>> 0) / 4294967296;
}
function colonyPrint(sheet, state, t) {
  const surface = sheet.begin();
  if (!surface) return;
  const {c, w, h, u} = surface;
  const residents = state?.residents || [], n = residents.length;
  // Anchor each cell to its live position. A little optical separation lets two
  // residents standing at one work site retain their individual membranes.
  const cells = residents.map(resident => {
    const seed = seedFor(resident.id), phase = seed * TAU;
    const mood = clamp(resident.mood), energy = clamp(resident.energy);
    const x = w * (0.5 + 0.77 * resident.x / 40) + Math.cos(phase) * u * 0.042;
    const y = h * (0.5 + 0.72 * resident.z / 32) + Math.sin(phase) * u * 0.042;
    const radius = u * clamp(0.15 / Math.sqrt(Math.max(1, n) / 3), 0.035, 0.12) * (0.64 + energy * 0.51);
    return {x, y, radius, mood, energy, phase};
  });
  for (let i = 0; i < cells.length; i++) {
    const a = cells[i];
    for (let j = i + 1; j < cells.length; j++) {
      const b = cells[j], distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (distance > u * 0.43) continue;
      const proximity = 1 - distance / (u * 0.43);
      const bend = u * 0.036 * Math.sin(a.phase - b.phase + t * 0.32);
      c.lineWidth = 0.6 + proximity; c.strokeStyle = INK.moss; c.globalAlpha = 0.1 + proximity * 0.52;
      c.beginPath(); c.moveTo(a.x, a.y);
      c.quadraticCurveTo((a.x + b.x) / 2 + bend, (a.y + b.y) / 2 - bend, b.x, b.y); c.stroke();
    }
  }
  for (const cell of cells) {
    const {x, y, radius, mood, energy, phase} = cell;
    const pulse = t * (0.67 + 1.9 * energy) + phase;
    const shell = angle => radius * (1 + 0.08 * Math.sin(pulse + angle * 3) +
      (1 - mood) * 0.22 * Math.cos(angle * 5 - pulse * 1.4));
    c.lineWidth = 0.75;
    for (let ring = 0; ring < 4; ring++) {
      const frac = 0.69 + ring * 0.11;
      c.strokeStyle = ring === 3 ? INK.ivory : INK.moss;
      c.globalAlpha = 0.24 + ring * 0.13;
      c.beginPath();
      for (let k = 0; k <= 40; k++) {
        const a = TAU * k / 40, r = shell(a) * frac;
        const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        if (!k) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.closePath(); c.stroke();
    }
    c.strokeStyle = mood < 0.43 ? INK.amber : INK.mint; c.globalAlpha = 0.6;
    c.beginPath();
    for (let k = 0; k < PRINT.cellFilaments; k++) {
      const angle = phase + k * TAU / PRINT.cellFilaments;
      const r = shell(angle), stretch = 1.12 + 0.22 * energy + 0.11 * Math.sin(angle * 4 - pulse);
      const ax = Math.cos(angle), ay = Math.sin(angle);
      c.moveTo(x + ax * r, y + ay * r);
      c.quadraticCurveTo(x + ax * r * stretch, y + ay * r * stretch,
        x + ax * r * stretch - ay * radius * 0.15, y + ay * r * stretch + ax * radius * 0.15);
    }
    c.stroke();
    c.globalAlpha = 0.84; c.fillStyle = mood < 0.43 ? INK.amber : INK.ivory;
    const nx = x + Math.cos(pulse) * radius * 0.20, ny = y + Math.sin(pulse * 0.74) * radius * 0.17;
    dot(c, nx, ny, Math.max(1, radius * (0.12 + mood * 0.09)));
    c.strokeStyle = INK.moss; c.globalAlpha = 0.5; arc(c, nx, ny, radius * 0.35);
  }
  sheet.finish(w, h);
}

export function createInputArt({sound, video, life}) {
  const acoustic = paper(sound), population = paper(life), optical = opticalPrint(paper(video));
  let time = 0;
  return function draw(state, sample, dt) {
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, PRINT.maxFrame);
    time += step;
    cymatics(acoustic, sample?.audio, time);
    optical(sample?.vision, step);
    colonyPrint(population, state, time);
  };
}
