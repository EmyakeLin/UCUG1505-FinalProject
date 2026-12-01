import * as THREE from 'three';

/**
 * Live microphone acoustic field: gentle voices/music warm and expand sunlight comfort;
 * sudden loud sounds/claps startle nearby/awake balls and trigger a visible ground ripple.
 */
export function createMicAtmosphere({scene, worldAudio, sunCenters, onStateChange}) {
 let ctx = null;
 let stream = null;
 let analyser = null;
 let data = null;
 let active = false;
 let level = 0;
 let avgLevel = 0;
 let warmth = 0;
 let lastSpike = -Infinity;
 let wasAudioMuted = false;

 const rippleMaterial = new THREE.MeshBasicMaterial({
  color: 0xe8a855,
  transparent: true,
  opacity: 0,
  side: THREE.DoubleSide,
  depthWrite: false
 });
 const rippleMesh = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 48), rippleMaterial);
 rippleMesh.rotation.x = -Math.PI / 2;
 rippleMesh.position.y = 0.035;
 rippleMesh.visible = false;
 scene.add(rippleMesh);
 let rippleAge = Infinity;

 async function toggle() {
  if (active) {
   stop();
   return false;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
   onStateChange?.(false, '浏览器不支持麦克风权限（需 localhost）');
   return false;
  }
  try {
   stream = await navigator.mediaDevices.getUserMedia({audio: true, video: false});
   const AudioCtx = window.AudioContext || window.webkitAudioContext;
   ctx = new AudioCtx();
   const source = ctx.createMediaStreamSource(stream);
   analyser = ctx.createAnalyser();
   analyser.fftSize = 512;
   source.connect(analyser);
   data = new Uint8Array(analyser.fftSize);
   active = true;
   wasAudioMuted = worldAudio?.isMuted?.() ?? false;
   worldAudio?.setMuted?.(true); // Prevent speaker audio from feeding back into live mic
   onStateChange?.(true, '正在倾听环境声音…');
   return true;
  } catch (err) {
   onStateChange?.(false, '麦克风未开启：' + (err?.message || '权限被拒绝'));
   return false;
  }
 }

 function stop() {
  if (stream) {
   for (const track of stream.getTracks()) track.stop();
   stream = null;
  }
  if (ctx) {
   ctx.close().catch(() => {});
   ctx = null;
  }
  analyser = null;
  data = null;
  active = false;
  level = 0;
  warmth = 0;
  worldAudio?.setMuted?.(wasAudioMuted);
  onStateChange?.(false, '麦克风已关闭');
 }

 function step(dt, time, creatures, healthOf) {
  if (!active || !analyser || !data) {
   warmth = Math.max(0, warmth - dt * 0.8);
   return;
  }
  analyser.getByteTimeDomainData(data);
  let sumSq = 0;
  for (let i = 0; i < data.length; i++) {
   const v = (data[i] - 128) / 128;
   sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / data.length);
  const normalized = Math.min(1, rms * 4.5);
  level += (normalized - level) * Math.min(1, dt * 12);
  avgLevel += (normalized - avgLevel) * Math.min(1, dt * 1.4);

  const isSpike = normalized - avgLevel > 0.2 && normalized > 0.34 && time - lastSpike > 2.4;
  if (isSpike) {
   lastSpike = time;
   rippleAge = 0;
   const anchor = sunCenters[0] || {x: 0, z: 0};
   rippleMesh.position.set(anchor.x, 0.035, anchor.z);
   rippleMesh.visible = true;
   for (const creature of creatures) {
    if (healthOf(creature).state !== 'awake') continue;
    creature.stress = Math.min(1, (creature.stress || 0) + 0.45);
    creature.lastStartle = time;
   }
  } else if (level > 0.06) {
   warmth = Math.min(1, warmth + dt * 0.9 * level);
   for (const creature of creatures) {
    if (healthOf(creature).state !== 'awake') continue;
    creature.mood.comfort = Math.min(1, (creature.mood.comfort ?? 0.5) + dt * 0.04 * warmth);
    creature.mood.safety = Math.min(1, creature.mood.safety + dt * 0.025 * warmth);
   }
  } else {
   warmth = Math.max(0, warmth - dt * 0.45);
  }
 }

 function draw(dt) {
  if (rippleAge < 0.85) {
   rippleAge += dt;
   const t = rippleAge / 0.85;
   rippleMesh.scale.setScalar(2 + t * 24);
   rippleMaterial.opacity = (1 - t) * 0.55;
  } else {
   rippleMesh.visible = false;
  }
 }

 return {
  toggle,
  stop,
  step,
  draw,
  isActive: () => active,
  warmth: () => warmth,
  level: () => level
 };
}
