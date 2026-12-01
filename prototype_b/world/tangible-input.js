import * as THREE from 'three';
import {classifySilhouette, filterNewCameraBlobs} from 'homography';

const CHARGE_SECONDS = 3.0;
const COLLIDER_THROTTLE = 0.18;
const CAMERA_STILL_MOVE = 0.65;
const CAMERA_STILL_SIZE = 0.45;
const CAMERA_LOST_GRACE = 0.45;
const CAMERA_ZONE_CLEAR = 2.8;

/**
 * Manages live silhouette obstacles (from mouse/touch direct-drop or camera blobs),
 * 3-second stillness charging rings, and automatic black-box solidification.
 */
export function createTangibleInput(api) {
 const ray = new THREE.Raycaster();
 const pointer = new THREE.Vector2();
 const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
 const hit = new THREE.Vector3();

 // Live silhouette visual group (dark translucent block + outline + charging progress halo).
 const group = new THREE.Group();
 group.visible = false;
 api.scene.add(group);

 const blockGeometry = new THREE.BoxGeometry(1, 0.56, 1);
 const blockMaterial = new THREE.MeshToonMaterial({
  color: 0x2c3630,
  transparent: true,
  opacity: 0.62,
  depthWrite: false
 });
 const blockMesh = new THREE.Mesh(blockGeometry, blockMaterial);
 blockMesh.position.y = 0.28;
 blockMesh.castShadow = false;
 group.add(blockMesh);

 const outlineMesh = new THREE.Mesh(
  blockGeometry,
  new THREE.MeshBasicMaterial({color: 0x1d2420, side: THREE.BackSide, transparent: true, opacity: 0.5})
 );
 outlineMesh.scale.set(1.03, 1.05, 1.03);
 blockMesh.add(outlineMesh);

 // Radial charging ring shader (0..1 clockwise fill over CHARGE_SECONDS, no text required).
 const chargeMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  uniforms: {
   progress: {value: 0},
   pulse: {value: 0},
   color: {value: new THREE.Color(0x6b9872)}
  },
  vertexShader: 'varying vec2 vUv; void main(){vUv=uv*2.0-1.0;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
  fragmentShader: [
   'varying vec2 vUv; uniform float progress; uniform float pulse; uniform vec3 color;',
   'void main(){',
   ' float r=length(vUv);',
   ' if(r<0.70||r>0.96)discard;',
   ' float ring=smoothstep(0.70,0.74,r)*(1.0-smoothstep(0.92,0.96,r));',
   ' float angle=mod(atan(vUv.x,vUv.y)+6.2831853,6.2831853)/6.2831853;',
   ' float filled=step(angle,progress);',
   ' float bgAlpha=0.18*ring;',
   ' float fgAlpha=(0.65+0.25*pulse)*ring*filled;',
   ' gl_FragColor=vec4(color,max(bgAlpha,fgAlpha));',
   '}'
  ].join('')
 });
 const chargeRing = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), chargeMaterial);
 chargeRing.rotation.x = -Math.PI / 2;
 chargeRing.position.y = 0.025;
 group.add(chargeRing);

 // Brief celebratory burst ring on solidification or dissolve.
 const burstMaterial = new THREE.MeshBasicMaterial({
  color: 0x8fb889,
  transparent: true,
  opacity: 0,
  side: THREE.DoubleSide,
  depthWrite: false
 });
 const burstRing = new THREE.Mesh(new THREE.RingGeometry(0.75, 1.0, 48), burstMaterial);
 burstRing.rotation.x = -Math.PI / 2;
 burstRing.position.y = 0.03;
 burstRing.visible = false;
 api.scene.add(burstRing);

 let active = null; // {source: 'mouse'|'camera', x, z, width, depth, r, g, b, stillTime, stableX, stableZ, stableW, stableD}
 let dragging = false;
 let dragStart = null;
 let cameraEnabled = false;
 let cameraLostTime = 0;
 let rememberedZones = []; // Remembered physical items left on desk so they never re-trigger
 let lastTerrainSync = -Infinity;
 let terrainDirty = false;
 let burstState = null; // {x, z, size, age, color}
 let seedCounter = 1;

 function worldPoint(event) {
  const bounds = api.canvas.getBoundingClientRect();
  pointer.set(
   (event.clientX - bounds.left) / bounds.width * 2 - 1,
   -(event.clientY - bounds.top) / bounds.height * 2 + 1
  );
  ray.setFromCamera(pointer, api.camera);
  if (!ray.ray.intersectPlane(plane, hit)) return null;
  const margin = 1.6;
  return {
   x: THREE.MathUtils.clamp(hit.x, api.bounds.minX + margin, api.bounds.maxX - margin),
   z: THREE.MathUtils.clamp(hit.z, api.bounds.minZ + margin, api.bounds.maxZ - margin)
  };
 }

 function syncCollider(force = false) {
  const now = api.now();
  if (!force && (!terrainDirty || now - lastTerrainSync < COLLIDER_THROTTLE)) return;
  const box = active ? {x: active.x, z: active.z, width: active.width, depth: active.depth} : null;
  api.setTransientBox(box);
  api.replanWalkers?.(box);
  lastTerrainSync = now;
  terrainDirty = false;
 }

 function triggerBurst(x, z, size, colorHex) {
  burstState = {x, z, size: Math.max(1.5, size), startTime: api.now(), color: colorHex};
  burstRing.visible = true;
  burstRing.position.set(x, 0.032, z);
  burstMaterial.color.setHex(colorHex);
 }

 function clearActive() {
  active = null;
  dragging = false;
  dragStart = null;
  group.visible = false;
  syncCollider(true);
 }

 function updateVisuals(time) {
  if (burstState) {
   const age = Math.max(0, time - burstState.startTime);
   const t = age / 0.7;
   if (t >= 1) {
    burstState = null;
    burstRing.visible = false;
   } else {
    burstRing.scale.setScalar(burstState.size * (0.65 + t * 0.9));
    burstMaterial.opacity = (1 - t) * 0.65;
   }
  }
  if (!active) {
   group.visible = false;
   return;
  }
  group.visible = true;
  group.position.set(active.x, 0, active.z);
  blockMesh.scale.set(active.width, 0.56, active.depth);
  const progress = THREE.MathUtils.clamp(active.stillTime / CHARGE_SECONDS, 0, 1);
  const radius = Math.max(active.width, active.depth) * 0.68 + 0.65;
  chargeRing.scale.setScalar(radius);
  chargeMaterial.uniforms.progress.value = dragging ? 0 : progress;
  chargeMaterial.uniforms.pulse.value = 0.5 + 0.5 * Math.sin(time * 6);
  chargeMaterial.uniforms.color.value.setHex(progress > 0.7 ? 0xe6b45a : 0x6b9872);
  blockMaterial.opacity = 0.52 + 0.16 * Math.sin(time * 3);
 }

 function trySolidify() {
  if (!active) return;
  const target = {...active};
  // Clear transient box before inspectDraft tests real world geometry.
  api.setTransientBox(null);

  const candidates = classifySilhouette({
   width: target.width,
   depth: target.depth,
   r: target.r,
   g: target.g,
   b: target.b,
   seed: seedCounter++
  }).slice(0, 6);

  const offsets = [
   {dx: 0, dz: 0},
   {dx: 1.5, dz: 0}, {dx: 0, dz: 1.5}
  ];

  let committed = false;
  for (const key of candidates) {
   const draft = api.draft(key);
   if (!draft) continue;
   let placed = false;
   for (const offset of offsets) {
    const pt = {
     x: THREE.MathUtils.clamp(target.x + offset.dx, api.bounds.minX + 2, api.bounds.maxX - 2),
     z: THREE.MathUtils.clamp(target.z + offset.dz, api.bounds.minZ + 2, api.bounds.maxZ - 2)
    };
    api.position(draft, pt);
    if (!api.inspect(draft, true)) {
     api.commit(draft);
     api.onSolidified?.(draft, pt);
     triggerBurst(pt.x, pt.z, Math.max(target.width, target.depth), 0x8fb889);
     placed = true;
     committed = true;
     break;
    }
   }
   if (placed) break;
   api.discard(draft);
  }

  if (!committed) {
   triggerBurst(target.x, target.z, Math.max(target.width, target.depth), 0xc97b55);
   api.onBlocked?.();
  }

  if (target.source === 'camera') {
   rememberedZones.push({
    x: target.x,
    z: target.z,
    width: target.width,
    depth: target.depth,
    absentTime: 0
   });
  }
  active = null;
  dragging = false;
  group.visible = false;
  api.replanWalkers?.();
 }

 function step(dt) {
  if (!active || dragging) return;
  active.stillTime += dt;
  if (active.stillTime >= CHARGE_SECONDS) {
   trySolidify();
  }
 }

 function setCameraEnabled(enabled) {
  cameraEnabled = Boolean(enabled);
  if (!cameraEnabled && active?.source === 'camera') {
   clearActive();
   rememberedZones = [];
  }
 }

 function resetCameraMemory() {
  rememberedZones = [];
  if (active?.source === 'camera') clearActive();
 }

 function setCameraBlob(inputBlobs, dt = 0.14) {
  if (!cameraEnabled) return;
  const blobs = Array.isArray(inputBlobs) ? inputBlobs : (inputBlobs ? [inputBlobs] : []);
  const freshBlobs = filterNewCameraBlobs(blobs, rememberedZones, dt, CAMERA_ZONE_CLEAR);

  let blob = null;
  if (freshBlobs.length) {
   if (active?.source === 'camera') {
    blob = freshBlobs.find(item => Math.hypot(item.x - active.x, item.z - active.z) < 4.2) || null;
   }
   if (!blob && (!active || cameraLostTime >= CAMERA_LOST_GRACE)) {
    blob = freshBlobs[0];
   }
  }

  if (!blob) {
   cameraLostTime += dt;
   if (active?.source === 'camera' && cameraLostTime >= CAMERA_LOST_GRACE) {
    clearActive();
   }
   return;
  }
  cameraLostTime = 0;

  const clampedX = THREE.MathUtils.clamp(blob.x, api.bounds.minX + 2, api.bounds.maxX - 2);
  const clampedZ = THREE.MathUtils.clamp(blob.z, api.bounds.minZ + 2, api.bounds.maxZ - 2);
  const clampedW = THREE.MathUtils.clamp(blob.width, 1.4, 15.0);
  const clampedD = THREE.MathUtils.clamp(blob.depth, 1.4, 15.0);

  if (!active || active.source !== 'camera') {
   active = {
    source: 'camera',
    x: clampedX,
    z: clampedZ,
    width: clampedW,
    depth: clampedD,
    r: blob.r ?? 0.5,
    g: blob.g ?? 0.5,
    b: blob.b ?? 0.5,
    stillTime: 0,
    stableX: clampedX,
    stableZ: clampedZ,
    stableW: clampedW,
    stableD: clampedD
   };
   terrainDirty = true;
   syncCollider(true);
   api.onAppear?.({x: active.x, z: active.z});
   return;
  }

  active.x += (clampedX - active.x) * 0.35;
  active.z += (clampedZ - active.z) * 0.35;
  active.width += (clampedW - active.width) * 0.3;
  active.depth += (clampedD - active.depth) * 0.3;
  active.r = blob.r ?? active.r;
  active.g = blob.g ?? active.g;
  active.b = blob.b ?? active.b;

  const moved = Math.hypot(active.x - active.stableX, active.z - active.stableZ);
  const resized = Math.abs(active.width - active.stableW) + Math.abs(active.depth - active.stableD);
  if (moved > CAMERA_STILL_MOVE || resized > CAMERA_STILL_SIZE) {
   active.stillTime = 0;
   active.stableX = active.x;
   active.stableZ = active.z;
   active.stableW = active.width;
   active.stableD = active.depth;
   terrainDirty = true;
   syncCollider(false);
  } else if (moved > 0.28 || resized > 0.25) {
   terrainDirty = true;
   syncCollider(false);
  }
 }

 // Direct canvas interaction (zero-camera fallback & simultaneous manual drop).
 function canUseCanvasPointer() {
  return !api.isCardBuilding() && !api.isDrawerOpen() && !api.isPaused();
 }

 api.canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0 || !canUseCanvasPointer()) return;
  const pt = worldPoint(event);
  if (!pt) return;
  if (active && active.source === 'mouse') {
   const insideActive =
    Math.abs(pt.x - active.x) <= active.width * 0.55 + 0.5 &&
    Math.abs(pt.z - active.z) <= active.depth * 0.55 + 0.5;
   if (insideActive) {
    clearActive();
    return;
   }
  }
  dragging = true;
  dragStart = pt;
  active = {
   source: 'mouse',
   x: pt.x,
   z: pt.z,
   width: 2.2,
   depth: 2.2,
   r: 0.45,
   g: 0.52,
   b: 0.48,
   stillTime: 0,
   stableX: pt.x,
   stableZ: pt.z,
   stableW: 2.2,
   stableD: 2.2
  };
  terrainDirty = true;
  syncCollider(true);
 });

 window.addEventListener('pointermove', event => {
  if (!dragging || !dragStart || !active || active.source !== 'mouse') return;
  const pt = worldPoint(event);
  if (!pt) return;
  const span = Math.hypot(pt.x - dragStart.x, pt.z - dragStart.z);
  if (span > 0.35) {
   active.x = (dragStart.x + pt.x) * 0.5;
   active.z = (dragStart.z + pt.z) * 0.5;
   active.width = THREE.MathUtils.clamp(Math.abs(pt.x - dragStart.x), 1.4, 15.0);
   active.depth = THREE.MathUtils.clamp(Math.abs(pt.z - dragStart.z), 1.4, 15.0);
   active.stillTime = 0;
   terrainDirty = true;
   syncCollider(false);
  }
 });

 window.addEventListener('pointerup', () => {
  if (!dragging) return;
  dragging = false;
  dragStart = null;
  if (active) {
   active.stillTime = 0;
   terrainDirty = true;
   syncCollider(true);
   api.onAppear?.({x: active.x, z: active.z});
  }
 });

 return {
  step,
  draw: updateVisuals,
  setCameraEnabled,
  setCameraBlob,
  resetCameraMemory,
  clear: clearActive,
  hasActive: () => Boolean(active)
 };
}
