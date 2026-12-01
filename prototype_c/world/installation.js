import {UNIT_QUAD, applyHomography, rectifiedToWorld, solveHomography} from 'homography';

const DESK = {
  width: 96, height: 72, fieldWidth: 24, fieldHeight: 18, sourceLongSide: 360,
  worldWidth: 40, worldDepth: 32, worldMargin: 1.4, sampleMs: 110,
  foregroundDistance: 80, sceneChangeFraction: .03, minArea: 13, maxAreaFraction: 0.48, maxObjects: 12, footprintSide: 24,
  dwellMs: 3000, gapMs: 550, unlockMs: 1800, drift: 0.6, sizeDrift: 0.9, changedFraction: .28,
  moveSignalDistance: 1.25, movePauseMs: 550, entranceMs: 220, departureMs: 1500,
  store: 'ucug1505-prototype-c-desk-v2', cornerNames: ['左上角', '右上角', '右下角', '左下角']
};
const AUDIO = {
  fft: 2048, lowHz: 45, bassHz: 300, middleHz: 2000, highHz: 10000,
  wavePoints: 64, frequencyPoints: 32, sampleMs: 75, rmsGain: 4
};
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());
const silence = () => ({active: false, level: 0, low: 0, mid: 0, high: 0, wave: [], bands: []});
const darkDesk = () => ({
  active: false, calibrated: false, ready: false, present: false, objects: [], field: [], mask: [], motion: [],
  cols: DESK.fieldWidth, rows: DESK.fieldHeight
});

function isUsableQuad(quad) {
  if (!Array.isArray(quad) || quad.length !== UNIT_QUAD.length ||
    quad.some(p => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y) ||
      p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)) return false;
  return quad.every((point, i) => {
    const next = quad[(i + 1) % quad.length], last = quad[(i + 2) % quad.length];
    return (next.x - point.x) * (last.y - point.y) - (next.y - point.y) * (last.x - point.x) > 0.005;
  });
}

function readQuad(source) {
  try {
    const quad = JSON.parse(localStorage.getItem(DESK.store + '-' + source));
    if (isUsableQuad(quad)) return quad;
  } catch {}
  return null;
}

// Preserve this component's occupied pixels, including holes and concavities.
// Small pieces retain one cell per pixel. Larger pieces deposit into at most
// 24 × 24 cells, with one transferable 24-bit integer per row.
function printFootprint(queue, length, left, top, sw, sh) {
  const cols = Math.min(DESK.footprintSide, sw), rows = Math.min(DESK.footprintSide, sh);
  const lines = Array(rows).fill(0);
  for (let i = 0; i < length; i++) {
    const px = queue[i] % DESK.width, py = (queue[i] - px) / DESK.width;
    const x = Math.floor((px - left + 0.5) * cols / sw);
    const z = Math.floor((py - top + 0.5) * rows / sh);
    lines[z] |= 1 << x;
  }
  return {cols, lines};
}

const MONOLITH_KEY = DESK.store + '-monolith';
const MASK_SIDE = 30, MASK_ANGLES = 72, REGISTER_MS = 550;

function tokenSample(object) {
  return {color: object.color, aspect: object.width/object.depth, footprint: object.blocker.footprint};
}

// Rectified pixel cells have physical width and depth. Centre the silhouette
// on its mass, scale it to its radius, then rasterise it at the requested angle.
function tokenMask(sample, angle = 0) {
  const {cols, lines} = sample.footprint, rows = lines.length;
  const cellWidth = sample.aspect * rows/cols;
  let count = 0, cx = 0, cy = 0;
  for (let y=0;y<rows;y++) for (let x=0;x<cols;x++) {
    if (!(lines[y] & (1<<x))) continue;
    cx += (x+.5)*cellWidth; cy += y+.5; count++;
  }
  cx /= count; cy /= count;
  let radius = 0;
  for (let y=0;y<rows;y++) for (let x=0;x<cols;x++) {
    if (!(lines[y] & (1<<x))) continue;
    const farX=Math.abs((x+.5)*cellWidth-cx)+.5*cellWidth, farY=Math.abs(y+.5-cy)+.5;
    radius=Math.max(radius,Math.hypot(farX,farY));
  }
  const scale = 2*radius/MASK_SIDE, cos = Math.cos(angle), sin = Math.sin(angle);
  const mask = new Uint32Array(MASK_SIDE);
  for (let y=0;y<MASK_SIDE;y++) for (let x=0;x<MASK_SIDE;x++) {
    const dx = (x+.5-MASK_SIDE/2)*scale, dy = (y+.5-MASK_SIDE/2)*scale;
    const sx = Math.floor((cx+cos*dx+sin*dy)/cellWidth), sy = Math.floor(cy-sin*dx+cos*dy);
    if (sx>=0 && sx<cols && sy>=0 && sy<rows && (lines[sy] & (1<<sx))) mask[y] |= 1<<x;
  }
  return mask;
}

function rgbOf(color) {return [1,3,5].map(i=>parseInt(color.slice(i,i+2),16));}
function countBits(bits) {
  bits -= (bits >>> 1) & 0x55555555;
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return (((bits + (bits >>> 4)) & 0x0f0f0f0f)*0x01010101) >>> 24;
}
// After compensating for elongation, an ellipse has nearly even angular
// coverage, while the corners of a rectangular token have four strong lobes.
function cornerStrength(mask) {
  let xx=0,yy=0,xy=0;
  for(let y=0;y<MASK_SIDE;y++) for(let x=0;x<MASK_SIDE;x++) {
    if(!(mask[y] & (1<<x))) continue;
    const dx=x+.5-MASK_SIDE/2,dy=y+.5-MASK_SIDE/2;
    xx+=dx*dx;yy+=dy*dy;xy+=dx*dy;
  }
  const trace=xx+yy,gap=Math.hypot(xx-yy,2*xy);
  const aspect=Math.sqrt((trace+gap)/Math.max(1,trace-gap)),angle=.5*Math.atan2(2*xy,xx-yy);
  const cos=Math.cos(angle),sin=Math.sin(angle);
  let real=0,imag=0,weight=0;
  for(let y=0;y<MASK_SIDE;y++) for(let x=0;x<MASK_SIDE;x++) {
    if(!(mask[y] & (1<<x))) continue;
    const dx=x+.5-MASK_SIDE/2,dy=y+.5-MASK_SIDE/2;
    const u=(cos*dx+sin*dy)/aspect,v=cos*dy-sin*dx;
    const diff=u*u-v*v,cross=2*u*v;
    real+=diff*diff-cross*cross;imag+=2*diff*cross;weight+=diff*diff+cross*cross;
  }
  return Math.hypot(real,imag)/Math.max(1,weight);
}
function tokenMatcher(sample) {
  const fp=sample?.footprint;
  if (!/^#[a-f0-9]{6}$/i.test(sample?.color) || !Number.isFinite(sample.aspect) || sample.aspect<=0 ||
      !Number.isInteger(fp?.cols) || fp.cols<1 || fp.cols>DESK.footprintSide || !Array.isArray(fp.lines) ||
      fp.lines.length<1 || fp.lines.length>DESK.footprintSide ||
      !fp.lines.every(line=>Number.isInteger(line)&&line>=0&&line<2**fp.cols) || !fp.lines.some(Boolean)) return null;
  const reference=rgbOf(sample.color), total=reference.reduce((a,b)=>a+b,0);
  const rotations=Array.from({length:MASK_ANGLES},(_,i)=>tokenMask(sample,i*Math.PI*2/MASK_ANGLES));
  // A one-pixel shift affects a larger share of a narrow handle than a solid block.
  const filled=rotations[0].reduce((sum,row)=>sum+countBits(row),0)/(MASK_SIDE*MASK_SIDE);
  const minOverlap = filled < .30 ? .73 : .80;
  const corners=cornerStrength(rotations[0]);
  return object=>{
    const rgb=rgbOf(object.color), sum=rgb.reduce((a,b)=>a+b,0);
    if (Math.abs(total-sum)>Math.max(95,.46*Math.max(total,sum))) return false;
    // Chromaticity is more stable across light levels than raw channel distances.
    const difference=rgb.reduce((d,c,i)=>d+Math.abs((c+8)/(sum+24)-(reference[i]+8)/(total+24)),0);
    if (difference>.16) return false;
    const mask=tokenMask(tokenSample(object));
    if (filled>=.30 && Math.abs(cornerStrength(mask)-corners)>.24) return false;
    return rotations.some(rotation=>{
      let intersection=0,union=0;
      for (let y=0;y<MASK_SIDE;y++) {
        intersection+=countBits(mask[y]&rotation[y]);union+=countBits(mask[y]|rotation[y]);
      }
      return union>0 && intersection>=minOverlap*union;
    });
  };
}

// Components use the same rectified grid for collision, shape and the art print.
export function measureDesk(foreground, rgb, queue, visited) {
  const {width, height, worldWidth, worldDepth, worldMargin} = DESK;
  const objects = [];
  let occupiedEdge = false;
  visited.fill(0);
  for (let start = 0; start < foreground.length; start++) {
    if (!foreground[start] || visited[start]) continue;
    queue[0] = start;
    visited[start] = 1;
    let head = 0, tail = 1, sx = 0, sy = 0, r = 0, g = 0, b = 0;
    let left = width, top = height, right = 0, bottom = 0;
    while (head < tail) {
      const pixel = queue[head++], x = pixel % width, y = (pixel - x) / width;
      sx += x; sy += y;
      r += rgb[pixel * 3]; g += rgb[pixel * 3 + 1]; b += rgb[pixel * 3 + 2];
      left = Math.min(x, left); right = Math.max(x, right);
      top = Math.min(y, top); bottom = Math.max(y, bottom);
      if (x > 0) visit(pixel - 1);
      if (x < width - 1) visit(pixel + 1);
      if (y > 0) visit(pixel - width);
      if (y < height - 1) visit(pixel + width);
    }
    const sw = right - left + 1, sh = bottom - top + 1;
    const reachesIn = ((left <= 1 || right >= width-2) && sw >= width*.11) ||
      ((top <= 1 || bottom >= height-2) && sh >= height*.11);
    if (reachesIn && tail >= foreground.length*.022 && tail < foreground.length*.65) {
      occupiedEdge = true;
      continue;
    }
    if (tail < DESK.minArea || tail > foreground.length * DESK.maxAreaFraction) continue;
    const nx = (sx / tail + 0.5) / width, ny = (sy / tail + 0.5) / height;
    const footprintWidth = sw / width * (worldWidth - worldMargin * 2);
    const footprintDepth = sh / height * (worldDepth - worldMargin * 2);
    const eccentricity = Math.max(footprintWidth, footprintDepth) / Math.min(footprintWidth, footprintDepth);
    // The center of mass selects the gift location. An asymmetric print must
    // instead be drawn about its true bounding midpoint to stay under the object.
    const bounds = rectifiedToWorld((left + sw / 2) / width, (top + sh / 2) / height,
      worldWidth, worldDepth, worldMargin);
    objects.push({
      ...rectifiedToWorld(nx, ny, worldWidth, worldDepth, worldMargin), nx, ny,
      width: footprintWidth, depth: footprintDepth, area: tail,
      blocker: {...bounds, width: footprintWidth, depth: footprintDepth, footprint: printFootprint(queue, tail, left, top, sw, sh)},
      shape: eccentricity > 1.7 ? 'long' : (tail / (sw * sh) > 0.84 ? 'block' : 'round'),
      color: '#' + [r, g, b].map(c => Math.round(c / tail).toString(16).padStart(2, '0')).join('')
    });
    function visit(pixel) {
      if (foreground[pixel] && !visited[pixel]) {
        visited[pixel] = 1;
        queue[tail++] = pixel;
      }
    }
  }
  return {objects: objects.sort((a, b) => b.area - a.area).slice(0, DESK.maxObjects), occupiedEdge};
}

// Sample just outside the calibrated surface when that margin is visible to the camera.
// Four consecutive occupied strips on one edge can detect someone before their hand enters the table.
const EDGE_BINS = 24, EDGE_DEPTHS = [.025,.07];
export function perimeterProjection(matrix, width, height) {
  const offsets = [];
  for (let side = 0; side < 4; side++) for (let bin = 0; bin < EDGE_BINS; bin++) {
    const along = (bin+.5)/EDGE_BINS;
    for (const depth of EDGE_DEPTHS) {
      let x = along, y = side === 0 ? -depth : 1+depth;
      if (side >= 2) { x = side === 2 ? -depth : 1+depth; y = along; }
      const p = applyHomography(matrix,x,y);
      const visible = p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
      offsets.push(visible ? 4*(Math.round(p.y*(height-1))*width+Math.round(p.x*(width-1))) : -1);
    }
  }
  return Int32Array.from(offsets);
}
export function occupiedPerimeter(pixels, baseline, offsets) {
  let longest = 0, covered = 0, observed = 0;
  for (let side = 0; side < 4; side++) {
    let run = 0;
    for (let bin = 0; bin < EDGE_BINS; bin++) {
      let hits = 0, count = 0;
      for (let depth = 0; depth < EDGE_DEPTHS.length; depth++) {
        const idx = offsets[(side*EDGE_BINS+bin)*EDGE_DEPTHS.length+depth];
        if (idx < 0) continue;
        count++;
        if (Math.abs(pixels[idx]-baseline[idx])+Math.abs(pixels[idx+1]-baseline[idx+1])+
            Math.abs(pixels[idx+2]-baseline[idx+2]) > DESK.foregroundDistance) hits++;
      }
      if (count) observed++;
      if (count && hits === count) {covered++; run++; longest = Math.max(longest,run);}
      else run = 0;
    }
  }
  // A room-wide lighting/exposure change affects every edge together.
  return longest >= 4 && covered < observed*.8;
}

export function createPresenceTracker(onPresence) {
  let present = false, since = null, last = null;
  function update(occupied, now) {
    if (last === null || now-last > DESK.gapMs) since = null;
    last = now;
    if (occupied === present) {since = null; return;}
    since ??= now;
    if (now-since < (occupied ? DESK.entranceMs : DESK.departureMs)) return;
    present = occupied; since = null; onPresence(present);
  }
  function clear() {
    since = last = null;
    if (present) {present = false; onPresence(false);}
  }
  return {update,clear,get present(){return present;}};
}

export function createDeskTracker(onDrop, onSilhouettes, onObjectPlaced = () => {}) {
  let tracks = [], lastSample = null;
  function changedPrint(a, b) {
    if (a.cols === b.cols && a.lines.length === b.lines.length && a.lines.every((line,i) => line === b.lines[i])) return false;
    // Rotation can change a measured outline while its centroid and extent stay
    // still. Compare normalized area to ignore ordinary one-pixel edge flicker.
    const cols = Math.max(a.cols, b.cols), rows = Math.max(a.lines.length, b.lines.length);
    let different = 0, combined = 0;
    for (let y = 0; y < rows; y++) {
      const la = a.lines[Math.floor((y+.5) * a.lines.length / rows)];
      const lb = b.lines[Math.floor((y+.5) * b.lines.length / rows)];
      for (let x = 0; x < cols; x++) {
        const av = Boolean(la & (1 << Math.floor((x+.5) * a.cols / cols)));
        const bv = Boolean(lb & (1 << Math.floor((x+.5) * b.cols / cols)));
        if (av || bv) combined++;
        if (av !== bv) different++;
      }
    }
    return different > combined * DESK.changedFraction;
  }
  function clear() {
    tracks = []; lastSample = null;
    onSilhouettes([]);
  }
  function interrupt() {
    // An interrupted feed proves neither a new placement nor three seconds of stillness.
    lastSample = null;
    onSilhouettes([]);
  }
  function clearTokenVotes() {
    for (const track of tracks) {track.samples=track.tokenVotes=0;}
  }
  function resembles(a,b) {
    if (a.shape !== b.shape || Math.abs(a.width-b.width)>DESK.sizeDrift ||
        Math.abs(a.depth-b.depth)>DESK.sizeDrift || changedPrint(a.blocker.footprint,b.blocker.footprint)) return false;
    let difference = 0;
    for (const i of [1,3,5]) difference += Math.abs(parseInt(a.color.slice(i,i+2),16)-parseInt(b.color.slice(i,i+2),16));
    return difference < 50;
  }
  function update(objects, now) {
    const gap = lastSample === null ? Infinity : now - lastSample;
    lastSample = now;
    if (gap > DESK.gapMs) {
      for (const track of tracks) {track.seen = now; track.missing = true;}
    }
    tracks = tracks.filter(t => now - t.seen <= DESK.unlockMs);
    const unmatched = new Set(tracks), drops = [], active = [];
    const matches = new Map();
    for (const object of objects) {
      let track = null, best = Infinity;
      for (const previous of unmatched) {
        const distance = Math.hypot(object.x - previous.object.x, object.z - previous.object.z);
        const radius = Math.max(1.5, Math.max(object.width, object.depth) * 0.65);
        if (distance <= radius && distance < best) { track = previous; best = distance; }
      }
      if (track) {
        unmatched.delete(track);
        matches.set(object,track);
      }
    }
    const newObjects = objects.filter(o => !matches.has(o));
    for (const object of newObjects) {
      // A quick relocation can skip the tracking radius between samples. Reuse a
      // matching print only when both the old and new identification are unambiguous.
      const possible = [...unmatched].filter(t => resembles(t.object,object));
      if (possible.length !== 1 || newObjects.filter(o => resembles(possible[0].object,o)).length !== 1) continue;
      matches.set(object,possible[0]); unmatched.delete(possible[0]);
    }
    for (const track of unmatched) track.missing = true;
    for (const object of objects) {
      let track = matches.get(object);
      if (!track) {
        track = {origin: object, since: now, settled: false, signalAnchor: object, moving: false, tokenVotes:0, samples:0};
        tracks.push(track);
        onObjectPlaced(object);
      } else {
        if (track.missing && !track.settled) {track.origin = object; track.since = now;track.samples=track.tokenVotes=0;}
        track.missing = false;
        if (Math.hypot(object.x-track.signalAnchor.x,object.z-track.signalAnchor.z) >= DESK.moveSignalDistance) {
          if (!track.moving) onObjectPlaced(object);
          track.moving = true; track.movedAt = now; track.signalAnchor = object;
        } else if (track.moving && now-track.movedAt >= DESK.movePauseMs) {
          track.moving = false; track.signalAnchor = object;
        }
      }
      const anchor = track.origin;
      if ((!track.settled || track.rejected) && (Math.hypot(object.x - anchor.x, object.z - anchor.z) > DESK.drift ||
        Math.abs(object.width - anchor.width) > DESK.sizeDrift ||
        Math.abs(object.depth - anchor.depth) > DESK.sizeDrift ||
        changedPrint(anchor.blocker.footprint, object.blocker.footprint))) {
        track.origin = object; track.since = now; track.settled = false; track.rejected = false;
        track.samples=track.tokenVotes=0;
      }
      track.object = object; track.seen = now;
      const progress = clamp((now - track.since) / DESK.dwellMs);
      if (!track.settled) {track.samples++;if (object.shape==='monolith') track.tokenVotes++;}
      if (!track.settled && progress === 1) {
        track.settled = true;
        drops.push(track);
      }
      if (!track.settled || track.rejected) active.push(object);
      object.settled = track.settled && !track.rejected;
      object.progress = track.rejected ? 0 : progress;
    }
    // Release the corresponding physical blocker before the settlement decides where a gift can take root.
    onSilhouettes(active.map(object => object.blocker));
    for (const track of drops) {
      const {color,x,z}=track.object;
      const shape=track.tokenVotes>track.samples/2?'monolith':track.object.ordinaryShape||track.object.shape;
      track.rejected=onDrop({type:'drop',shape,color,x,z})?.ok===false;
      if(track.rejected){
        track.object.settled=false;track.object.progress=0;active.push(track.object);
      }
    }
    if(drops.some(track=>track.rejected))onSilhouettes(active.map(object=>object.blocker));
  }
  return {clear, interrupt, update, clearTokenVotes};
}

function sceneChanged(previous, pixels) {
  const required = Math.ceil(pixels.length / 4 * DESK.sceneChangeFraction);
  let changed = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const difference = Math.abs(pixels[i] - previous[i]) + Math.abs(pixels[i+1] - previous[i+1]) +
      Math.abs(pixels[i+2] - previous[i+2]);
    if (difference <= DESK.foregroundDistance) continue;
    changed++;
    if (changed >= required) return true;
  }
  return false;
}

export function createSensors({onDrop, onSilhouettes, onSound, onStatus = () => {}, onObjectPlaced,
  onPresence = () => {}, onSceneChange = () => {}}) {
  const preview = document.createElement('canvas');
  preview.setAttribute('aria-label', '桌面摄像头画面与四角标定');
  preview.width = 320; preview.height = 180;
  const context = preview.getContext('2d', {willReadFrequently: true});
  const video = document.createElement('video');
  video.playsInline = true; video.muted = true;
  const desk = createDeskTracker(onDrop, onSilhouettes, onObjectPlaced);
  let pauseBegan=null,pausedTime=0;
  function setDeskPaused(paused){
    const now=performance.now();
    if(paused&&pauseBegan===null)pauseBegan=now;
    if(!paused&&pauseBegan!==null){pausedTime+=now-pauseBegan;pauseBegan=null;}
  }
  const audience = createPresenceTracker(onPresence);
  const count = DESK.width * DESK.height, cells = DESK.fieldWidth * DESK.fieldHeight;
  const current = new Uint8Array(count * 3), foreground = new Uint8Array(count);
  const visited = new Uint8Array(count), queue = new Int32Array(count);
  const light = new Float32Array(cells), cover = new Float32Array(cells);
  let audio = silence(), vision = darkDesk();
  let micGeneration = 0, camGeneration = 0, stream = null, mic = null, audioContext = null;
  let mode = 'off', micStarting = false, cameraTimer = null, micTimer = null;
  let quad = UNIT_QUAD, corners = null, table = null, reference = null, seenFrame = false;
  let perimeter = null, framePixels = null, edgeReference = null;
  let etag = '', lastFrame = null, previousLight = null, stale = false, phoneRequest = null;
  let matchesMonolith = null, registration = null;
  try {matchesMonolith=tokenMatcher(JSON.parse(localStorage.getItem(MONOLITH_KEY)));} catch {}
  const cornerLabel = () => '请在预览中点选桌面' + DESK.cornerNames[corners.length] + '。';

  function monolithStatus() {
    return registration?.phase || (matchesMonolith?'ready':'none');
  }
  function registerMonolith() {
    if (!reference || !seenFrame || stale || corners) {
      onStatus('请先连接摄像头并记下空桌面，再登记巨碑物块。');return false;
    }
    registration={phase:'sampling',anchor:null,since:0,last:null};
    desk.clear();onStatus('请把巨碑样块单独放在桌面，松手静置。');return true;
  }
  function clearMonolith() {
    registration=null;matchesMonolith=null;desk.clearTokenVotes();
    try {localStorage.removeItem(MONOLITH_KEY);} catch {
      onStatus('本次展映已清除巨碑登记，浏览器未能清除保存的记录。');return true;
    }
    onStatus('巨碑物块登记已清除。');return true;
  }
  function readRegistration(objects, occupiedEdge, now) {
    const r=registration;
    if (r.last===null || now-r.last>DESK.gapMs) {r.anchor=null;r.since=now;}
    r.last=now;
    if (r.phase==='removing') {
      if (objects.length || occupiedEdge) r.since=now;
      else if (now-r.since>=REGISTER_MS) {
        registration=null;onStatus('巨碑物块已就绪。再次放下并静置三秒即可生成巨碑。');
      }
      return;
    }
    const object=objects[0];
    if (occupiedEdge || objects.length!==1) {r.anchor=null;return;}
    if (!r.anchor || Math.hypot(object.x-r.anchor.x,object.z-r.anchor.z)>DESK.drift ||
        Math.abs(object.width-r.anchor.width)>.45 || Math.abs(object.depth-r.anchor.depth)>.45 ||
        Math.abs(object.area-r.anchor.area)>.16*r.anchor.area) {
      r.anchor=object;r.since=now;return;
    }
    if (now-r.since<REGISTER_MS) return;
    const sample=tokenSample(object);matchesMonolith=tokenMatcher(sample);
    r.phase='removing';r.since=now;
    try {localStorage.setItem(MONOLITH_KEY,JSON.stringify(sample));} catch {
      onStatus('样块已识别，本次展映可用。浏览器未能保存登记，请拿走样块。');return;
    }
    onStatus('已记下巨碑物块的颜色和轮廓。请拿走样块。');
  }

  function stopMic() {
    ++micGeneration;
    clearInterval(micTimer); micTimer = null; micStarting = false;
    stopTracks(mic); mic = null;
    audioContext?.close().catch(() => {}); audioContext = null;
    audio = silence();
    onSound({type: 'sound', level: 0, low: 0, mid: 0, high: 0});
  }
  async function microphone() {
    if (mic || micStarting) { stopMic(); onStatus('麦克风已关闭。'); return false; }
    const generation = ++micGeneration;
    micStarting = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error('请用 localhost 或 HTTPS 打开游戏。');
      const acquired = await navigator.mediaDevices.getUserMedia({audio: {
        echoCancellation: false, noiseSuppression: false, autoGainControl: false
      }});
      if (generation !== micGeneration) { stopTracks(acquired); return false; }
      mic = acquired;
      audioContext = new AudioContext();
      const contextForMic = audioContext;
      const analyser = contextForMic.createAnalyser();
      analyser.fftSize = AUDIO.fft;
      contextForMic.createMediaStreamSource(mic).connect(analyser);
      const bins = new Uint8Array(analyser.frequencyBinCount), samples = new Uint8Array(analyser.fftSize);
      const binHz = contextForMic.sampleRate / analyser.fftSize;
      const band = (a, b) => {
        const lo = clamp(Math.floor(a / binHz), 0, bins.length - 1);
        const hi = clamp(Math.ceil(b / binHz), lo + 1, bins.length);
        let total = 0;
        for (let i = lo; i < hi; i++) total += bins[i] * bins[i];
        return Math.sqrt(total / (hi - lo)) / 255;
      };
      function readAudio() {
        analyser.getByteFrequencyData(bins); analyser.getByteTimeDomainData(samples);
        let square = 0;
        for (const value of samples) square += ((value - 128) / 128) ** 2;
        const level = clamp(Math.sqrt(square / samples.length) * AUDIO.rmsGain);
        const low = band(AUDIO.lowHz, AUDIO.bassHz), mid = band(AUDIO.bassHz, AUDIO.middleHz);
        const high = band(AUDIO.middleHz, AUDIO.highHz);
        const freq = index => AUDIO.lowHz * (AUDIO.highHz / AUDIO.lowHz) ** (index / AUDIO.frequencyPoints);
        audio = {
          active: true, level, low, mid, high,
          wave: Array.from({length: AUDIO.wavePoints}, (_, i) => samples[Math.floor(i * samples.length / AUDIO.wavePoints)]),
          bands: Array.from({length: AUDIO.frequencyPoints}, (_, i) => Math.round(255 * band(freq(i), freq(i + 1))))
        };
        onSound({type: 'sound', low, mid, high, level});
      }
      mic.getAudioTracks()[0].addEventListener('ended', () => {
        if (generation === micGeneration) { stopMic(); onStatus('麦克风已断开。'); }
      }, {once: true});
      await contextForMic.resume();
      if (generation !== micGeneration) return false;
      readAudio(); micTimer = setInterval(readAudio, AUDIO.sampleMs);
      micStarting = false; onStatus('麦克风已连接，现场声音正在进入聚落。'); return true;
    } catch (error) {
      if (generation === micGeneration) { stopMic(); onStatus('麦克风未开启。' + error.message); }
      return false;
    }
  }

  function rebuildProjection() {
    const matrix = solveHomography(UNIT_QUAD, quad);
    perimeter = perimeterProjection(matrix,preview.width,preview.height);
    table = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      const x = i % DESK.width, y = (i - x) / DESK.width;
      const p = applyHomography(matrix, (x + 0.5) / DESK.width, (y + 0.5) / DESK.height);
      const sx = Math.round(clamp(p.x) * (preview.width - 1));
      const sy = Math.round(clamp(p.y) * (preview.height - 1));
      table[i] = (sy * preview.width + sx) * 4;
    }
  }
  function clearBaseline() {
    reference = null; edgeReference = null; framePixels = null; previousLight = null; seenFrame = false;
    audience.clear(); vision.present = false;
    vision.ready = false; vision.objects = []; vision.mask = []; vision.motion = [];
    desk.clear();registration=null;
  }
  function updateCamera(image) {
    const rawWidth = image.videoWidth || image.width, rawHeight = image.videoHeight || image.height;
    if (!rawWidth || !rawHeight) return;
    const scale = Math.min(1, DESK.sourceLongSide / Math.max(rawWidth, rawHeight));
    const width = Math.max(2, Math.round(rawWidth * scale)), height = Math.max(2, Math.round(rawHeight * scale));
    if (preview.width !== width || preview.height !== height) {
      preview.width = width; preview.height = height; table = null;
      clearBaseline();
    }
    if (!table) rebuildProjection();
    context.drawImage(image, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    const now = performance.now();
    // Compare the full camera frame before rectification, recognition or preview overlays.
    if (framePixels && !stale && now-lastFrame <= DESK.unlockMs && sceneChanged(framePixels, pixels)) onSceneChange();
    framePixels = pixels;
    light.fill(0); cover.fill(0);
    const blockW = DESK.width / DESK.fieldWidth, blockH = DESK.height / DESK.fieldHeight;
    for (let i = 0; i < count; i++) {
      const src = table[i], idx = i * 3;
      const r = pixels[src], g = pixels[src + 1], b = pixels[src + 2];
      current[idx] = r; current[idx + 1] = g; current[idx + 2] = b;
      const hit = reference && Math.abs(r - reference[idx]) + Math.abs(g - reference[idx + 1]) +
        Math.abs(b - reference[idx + 2]) > DESK.foregroundDistance;
      foreground[i] = hit ? 1 : 0;
      const x = i % DESK.width, y = (i - x) / DESK.width;
      const cell = Math.floor(x / blockW) + Math.floor(y / blockH) * DESK.fieldWidth;
      light[cell] += r * 0.21 + g * 0.72 + b * 0.07;
      cover[cell] += foreground[i];
    }
    const area = blockW * blockH;
    const field = Array.from(light, sum => Math.round(sum / area));
    const mask = Array.from(cover, sum => Math.round(255 * sum / area));
    const motion = field.map((value, index) => previousLight ? Math.abs(previousLight[index] - value) : 0);
    previousLight = field; seenFrame = true; stale = false; lastFrame = now;
    const {objects,occupiedEdge} = reference ? measureDesk(foreground, current, queue, visited) : {objects: [],occupiedEdge: false};
    if (reference) audience.update(occupiedEdge || occupiedPerimeter(pixels,edgeReference,perimeter),lastFrame);
    if (registration) readRegistration(objects,occupiedEdge,lastFrame);
    else {
      if (matchesMonolith) for (const object of objects) {
        if (matchesMonolith(object)) {object.ordinaryShape=object.shape;object.shape='monolith';}
      }
      if(pauseBegan===null)desk.update(objects,lastFrame-pausedTime);
    }
    vision = {...vision, active: true, ready: !!reference, present: audience.present,
      objects: objects.map(({blocker, ...measurement}) => measurement), field, mask, motion};

    const points = corners || quad;
    context.strokeStyle = corners ? '#ffcc69' : '#adffd7';
    context.fillStyle = context.strokeStyle; context.lineWidth = 2;
    context.beginPath();
    points.forEach((p, i) => {
      if (i === 0) context.moveTo(p.x * width, p.y * height);
      else context.lineTo(p.x * width, p.y * height);
    });
    if (!corners) context.closePath();
    context.stroke();
    for (const p of points) {
      context.beginPath(); context.arc(p.x * width, p.y * height, 3, 0, Math.PI * 2); context.fill();
    }
  }
  function disconnectedFrame() {
    if (lastFrame === null || performance.now() - lastFrame < DESK.unlockMs || stale) return;
    stale = true; seenFrame = false; previousLight = null;
    vision = {...darkDesk(), calibrated: vision.calibrated};
    audience.clear();
    desk.interrupt();registration=null;
    context.clearRect(0, 0, preview.width, preview.height);
    onStatus('视频输入中断，正在等待新画面。');
  }
  function stopCamera() {
    ++camGeneration;
    clearInterval(cameraTimer); cameraTimer = null;
    phoneRequest?.abort(); phoneRequest = null;
    stopTracks(stream); stream = null; video.srcObject = null;
    mode = 'off'; etag = ''; corners = null; table = null; lastFrame = null; stale = false;
    clearBaseline(); vision = darkDesk();
    context.clearRect(0, 0, preview.width, preview.height);
  }
  async function camera(source = 'device') {
    stopCamera();
    if (source === 'off') { onStatus('桌面摄像头已关闭。'); return false; }
    const generation = camGeneration;
    try {
      mode = source;
      const stored = readQuad(source);
      vision.calibrated = !!stored; quad = stored || UNIT_QUAD;
      if (source === 'phone') {
        if (location.protocol === 'file:') throw Error('请先从本地展示服务打开游戏，再连接手机。');
        let receiving = false;
        async function poll() {
          disconnectedFrame();
          if (receiving) return;
          receiving = true;
          const controller = new AbortController();
          phoneRequest = controller;
          const timeout = setTimeout(() => controller.abort(), DESK.unlockMs);
          try {
            const response = await fetch('/api/frame.jpg', {
              cache: 'no-store', headers: etag ? {'If-None-Match': etag} : {}, signal: controller.signal
            });
            if (response.status !== 200 || generation !== camGeneration) return;
            const bitmap = await createImageBitmap(await response.blob());
            try {
              if (generation !== camGeneration) return;
              const first = !seenFrame;
              etag = response.headers.get('ETag') || '';
              updateCamera(bitmap);
              if (first) onStatus('已收到手机画面。请标定桌面四角并记下空桌面。');
            } finally { bitmap.close(); }
          } catch { /* The phone can join or reconnect after the exhibition starts. */ }
          finally {
            clearTimeout(timeout); if (phoneRequest === controller) phoneRequest = null;
            receiving = false;
          }
        }
        onStatus('等待手机推流。请用手机打开服务终端给出的 HTTPS 地址并开启传输。');
        cameraTimer = setInterval(poll, DESK.sampleMs); void poll();
      } else {
        if (!navigator.mediaDevices?.getUserMedia) throw Error('请用 localhost 或 HTTPS 打开游戏。');
        const acquired = await navigator.mediaDevices.getUserMedia({video: {facingMode: {ideal: 'environment'}}});
        if (generation !== camGeneration) { stopTracks(acquired); return false; }
        stream = acquired; video.srcObject = acquired; await video.play();
        if (generation !== camGeneration) return false;
        let videoTime = -1;
        function readVideo() {
          if (video.readyState >= 2 && video.currentTime !== videoTime) {
            videoTime = video.currentTime; updateCamera(video);
          } else disconnectedFrame();
        }
        stream.getVideoTracks()[0].addEventListener('ended', () => {
          if (generation === camGeneration) { stopCamera(); onStatus('摄像头已断开。'); }
        }, {once: true});
        readVideo(); cameraTimer = setInterval(readVideo, DESK.sampleMs);
        onStatus('已连接本机摄像头。请标定桌面四角并记下空桌面。');
      }
      return true;
    } catch (error) {
      if (generation === camGeneration) { stopCamera(); onStatus('摄像头未开启。' + error.message); }
      return false;
    }
  }
  function calibrate() {
    if (!seenFrame) { onStatus('请先连接摄像头，等待预览出现。'); return false; }
    clearBaseline(); corners = []; onStatus(cornerLabel()); return true;
  }
  function chooseCorner(event) {
    if (!corners || !vision.active) return;
    const box = preview.getBoundingClientRect();
    corners.push({x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height)});
    if (corners.length < UNIT_QUAD.length) { onStatus(cornerLabel()); return; }
    if (!isUsableQuad(corners)) {
      corners = []; onStatus('角点顺序交叉或区域过小。' + cornerLabel()); return;
    }
    quad = corners; corners = null; table = null;
    vision.calibrated = true; clearBaseline();
    try { localStorage.setItem(DESK.store + '-' + mode, JSON.stringify(quad)); } catch {}
    onStatus('标定已保存。请清空桌面，再记下空桌面。');
  }
  function background() {
    if (!seenFrame || corners) { onStatus('请等待摄像头画面，并完成当前四角标定。'); return false; }
    reference = current.slice(); edgeReference = framePixels;
    audience.clear(); vision.present = false; vision.ready = true; desk.clear();registration=null;
    onStatus('空桌面已记录。放入物件，静置三秒后会进入聚落。'); return true;
  }
  preview.addEventListener('pointerdown', chooseCorner);
  function dispose() {
    stopCamera(); stopMic(); preview.removeEventListener('pointerdown', chooseCorner);
  }
  return {microphone, camera, calibrate, background, preview, registerMonolith, clearMonolith,
    monolithStatus, hasMonolith:()=>!!matchesMonolith, setDeskPaused, resetDwell: desk.clear, sample: () => ({audio, vision}), dispose};
}
