import * as THREE from 'three';
import {environmentCues} from 'readability-rules';
import {SUNLIGHT_FIELD} from 'energy-rules';

/**
 * Diegetic world-level visual indicators (sunlight sanctuary glow, winter frost/snow, empty bowl rings)
 * plus optional gentle Web Audio synthesized cues.
 */
export function createAtmosphere({scene, WORLD_WIDTH, WORLD_DEPTH, sunCenters, foodSites, reduced}) {
 // Soft outer frost border overlay that subtly tints ground edges as winter & dark nights intensify.
 const frostMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: {
   strength: {value: 0},
   halfSize: {value: new THREE.Vector2(WORLD_WIDTH * 0.5, WORLD_DEPTH * 0.5)}
  },
  vertexShader: 'varying vec2 worldXZ; void main(){vec4 world=modelMatrix*vec4(position,1.0);worldXZ=world.xz;gl_Position=projectionMatrix*viewMatrix*world;}',
  fragmentShader: 'varying vec2 worldXZ; uniform float strength; uniform vec2 halfSize; void main(){if(strength<=0.005)discard;vec2 norm=abs(worldXZ)/halfSize;float edge=smoothstep(0.45,1.02,max(norm.x,norm.y));float alpha=edge*strength*0.34;gl_FragColor=vec4(0.76,0.87,0.96,alpha);}'
 });
 const frostOverlay = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_WIDTH + 1, WORLD_DEPTH + 1), frostMaterial);
 frostOverlay.rotation.x = -Math.PI / 2;
 frostOverlay.position.y = -0.026;
 scene.add(frostOverlay);

 // Lightweight drifting winter snowflakes.
 const flakeCount = 140;
 const flakePositions = new Float32Array(flakeCount * 3);
 const flakeSeeds = Array.from({length: flakeCount}, (_, i) => ({
  x: (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1,
  z: (Math.sin(i * 78.233) * 19341.123 % 1 + 1) % 1,
  y: (Math.sin(i * 39.425) * 8191.7 % 1 + 1) % 1,
  speed: 0.75 + (i % 5) * 0.22,
  drift: (i % 7 - 3) * 0.12
 }));
 for (let i = 0; i < flakeCount; i++) {
  flakePositions[i * 3] = (flakeSeeds[i].x - 0.5) * WORLD_WIDTH;
  flakePositions[i * 3 + 1] = 0.5 + flakeSeeds[i].y * 12;
  flakePositions[i * 3 + 2] = (flakeSeeds[i].z - 0.5) * WORLD_DEPTH;
 }
 const snowGeometry = new THREE.BufferGeometry();
 snowGeometry.setAttribute('position', new THREE.BufferAttribute(flakePositions, 3));
 const snowMaterial = new THREE.PointsMaterial({
  color: 0xf6fbff,
  size: 0.24,
  transparent: true,
  opacity: 0,
  depthWrite: false
 });
 const snowPoints = new THREE.Points(snowGeometry, snowMaterial);
 snowPoints.visible = false;
 scene.add(snowPoints);

 // Ambient sanctuary halos around sunlight centers (visible automatically during dusk/night/winter danger).
 const sunHalos = [];
 const sunGeo = new THREE.RingGeometry(SUNLIGHT_FIELD.radius - 0.14, SUNLIGHT_FIELD.radius + 0.08, 48);
 function addSunCenter(point) {
  const mat = new THREE.MeshBasicMaterial({
   color: 0xf7b955,
   transparent: true,
   opacity: 0,
   side: THREE.DoubleSide,
   depthWrite: false
  });
  const mesh = new THREE.Mesh(sunGeo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(point.x, -0.022, point.z);
  mesh.visible = false;
  scene.add(mesh);
  sunHalos.push(mesh);
 }
 for (const center of sunCenters) addSunCenter(center);

 // Gentle empty-bowl ground rings so food scarcity is visible without reading HUD text.
 const bowlRingGeo = new THREE.RingGeometry(1.18, 1.38, 32);
 const bowlAlerts = new Map();
 function ensureBowlAlert(site) {
  if (bowlAlerts.has(site)) return bowlAlerts.get(site);
  const mat = new THREE.MeshBasicMaterial({
   color: 0xc97b55,
   transparent: true,
   opacity: 0,
   side: THREE.DoubleSide,
   depthWrite: false
  });
  const mesh = new THREE.Mesh(bowlRingGeo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(site.point.x, -0.02, site.point.z);
  mesh.visible = false;
  scene.add(mesh);
  bowlAlerts.set(site, mesh);
  return mesh;
 }
 for (const site of foodSites) ensureBowlAlert(site);

 function draw(time, climate, micWarmth = 0) {
  const cues = environmentCues(climate, foodSites.map(site => site.state.bowl));
  frostMaterial.uniforms.strength.value = cues.frostStrength;

  // Snowflakes drift downward when snowIntensity > 0.02.
  const showSnow = cues.snowIntensity > 0.02;
  snowPoints.visible = showSnow;
  if (showSnow) {
   snowMaterial.opacity = cues.snowIntensity * 0.72;
   if (!reduced.matches) {
    const pos = snowGeometry.attributes.position.array;
    for (let i = 0; i < flakeCount; i++) {
     const seed = flakeSeeds[i];
     let y = pos[i * 3 + 1] - 0.028 * seed.speed;
     let x = pos[i * 3] + Math.sin(time * 0.9 + i) * 0.008 + seed.drift * 0.008;
     if (y < 0.1) {
      y = 12.5;
      x = (seed.x - 0.5) * WORLD_WIDTH;
     }
     pos[i * 3] = x;
     pos[i * 3 + 1] = y;
    }
    snowGeometry.attributes.position.needsUpdate = true;
   }
  }

  const combinedSunAura = Math.min(1, cues.sunAuraStrength + micWarmth * 0.65);
  for (let i = 0; i < sunHalos.length; i++) {
   const halo = sunHalos[i];
   const active = combinedSunAura > 0.03;
   halo.visible = active;
   if (active) {
    const breathe = 0.85 + Math.sin(time * 1.5 + i) * 0.15;
    halo.material.opacity = combinedSunAura * 0.36 * breathe;
    halo.scale.setScalar(1 + micWarmth * 0.25);
   }
  }

  for (const site of foodSites) {
   const ring = ensureBowlAlert(site);
   const empty = (site.state.bowl || 0) < 0.5;
   ring.visible = empty;
   if (empty) {
    ring.material.opacity = 0.14 + 0.14 * Math.max(0, Math.sin(time * 2.2));
   }
  }
 }

 return {addSunCenter, addFoodSite: ensureBowlAlert, draw};
}

/**
 * Minimal, zero-asset Web Audio synthesizer for soft diegetic world feedback.
 */
export function createWorldAudio() {
 let ctx = null;
 let muted = false;
 let lastCueAt = 0;

 function ensureContext() {
  if (muted || typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!ctx) ctx = new AudioCtx();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx.state === 'running' ? ctx : null;
 }

 function unlock() {
  const AudioCtx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AudioCtx) return;
  if (!ctx) ctx = new AudioCtx();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
 }

 function tone(freq, duration = 0.14, gainPeak = 0.025, type = 'sine', endFreq = freq, delay = 0) {
  const audioCtx = ensureContext();
  if (!audioCtx) return;
  const now = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
 }

 function cue(kind) {
  const now = performance.now();
  if (now - lastCueAt < 380) return;
  lastCueAt = now;
  if (kind === 'alert') {
   tone(640, 0.12, 0.028, 'triangle', 520, 0);
   tone(740, 0.14, 0.024, 'triangle', 680, 0.09);
  } else if (kind === 'curious') {
   tone(520, 0.13, 0.022, 'sine', 690, 0);
  } else if (kind === 'energy') {
   tone(440, 0.12, 0.02, 'triangle', 360, 0);
  } else if (kind === 'food') {
   tone(490, 0.11, 0.02, 'sine', 560, 0);
  } else if (kind === 'sleep') {
   tone(340, 0.18, 0.016, 'sine', 290, 0);
  } else if (kind === 'work') {
   tone(420, 0.09, 0.016, 'sine', 470, 0);
  }
 }

 function joy() {
  tone(587, 0.12, 0.022, 'sine', 659, 0);
  tone(784, 0.16, 0.02, 'sine', 880, 0.09);
 }

 function collapse() {
  tone(330, 0.28, 0.032, 'triangle', 175, 0);
 }

 function wake() {
  tone(440, 0.16, 0.024, 'sine', 554, 0);
  tone(659, 0.22, 0.024, 'sine', 659, 0.1);
 }

 function place() {
  tone(260, 0.1, 0.024, 'sine', 210, 0);
 }

 function solidify() {
  tone(523, 0.15, 0.024, 'sine', 523, 0);
  tone(659, 0.16, 0.022, 'sine', 659, 0.08);
  tone(784, 0.24, 0.024, 'sine', 784, 0.16);
 }

 return {
  unlock,
  cue,
  joy,
  collapse,
  wake,
  place,
  solidify,
  setMuted(value) { muted = Boolean(value); },
  isMuted: () => muted
 };
}
