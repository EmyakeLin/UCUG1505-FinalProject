import * as THREE from 'three';
import {creatureAppearance, creatureCueIcon, comaUrgency} from 'readability-rules';
import {healthOf} from 'winter-rules';
import {satietyOf} from 'nutrition-rules';
import {feelings, romanceState} from 'romance-rules';

const BUBBLE_COLORS = {
 ink: '#465348',
 paper: '#fff9e9',
 alert: '#c95c48',
 energy: '#d99a32',
 food: '#6b9872',
 sleep: '#647ca8',
 curious: '#577b82',
 work: '#8f7754'
};

function drawBubbleFrame(ctx) {
 ctx.clearRect(0, 0, 128, 80);
 ctx.fillStyle = BUBBLE_COLORS.paper;
 ctx.strokeStyle = BUBBLE_COLORS.ink;
 ctx.lineWidth = 5;
 ctx.beginPath();
 ctx.ellipse(64, 32, 54, 25, 0, 0, Math.PI * 2);
 ctx.fill();
 ctx.stroke();
 ctx.beginPath();
 ctx.moveTo(39, 49);
 ctx.lineTo(31, 70);
 ctx.lineTo(62, 55);
 ctx.fill();
}

function makeBubbleTexture(kind) {
 const canvas = document.createElement('canvas');
 canvas.width = 128;
 canvas.height = 80;
 const ctx = canvas.getContext('2d');
 drawBubbleFrame(ctx);
 ctx.lineCap = 'round';
 ctx.lineJoin = 'round';

 if (kind === 'chat') {
  ctx.fillStyle = BUBBLE_COLORS.ink;
  for (const x of [42, 64, 86]) {
   ctx.beginPath();
   ctx.arc(x, 32, 5, 0, Math.PI * 2);
   ctx.fill();
  }
 } else if (kind === 'alert') {
  ctx.strokeStyle = BUBBLE_COLORS.alert;
  ctx.fillStyle = BUBBLE_COLORS.alert;
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.moveTo(64, 15);
  ctx.lineTo(64, 35);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(64, 46, 3.8, 0, Math.PI * 2);
  ctx.fill();
 } else if (kind === 'energy') {
  ctx.fillStyle = BUBBLE_COLORS.energy;
  ctx.strokeStyle = BUBBLE_COLORS.ink;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(68, 12);
  ctx.lineTo(49, 34);
  ctx.lineTo(62, 34);
  ctx.lineTo(57, 51);
  ctx.lineTo(79, 28);
  ctx.lineTo(66, 28);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
 } else if (kind === 'food') {
  // Simple rice ball / warm meal icon
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = BUBBLE_COLORS.ink;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(64, 13);
  ctx.quadraticCurveTo(84, 34, 80, 46);
  ctx.quadraticCurveTo(64, 51, 48, 46);
  ctx.quadraticCurveTo(44, 34, 64, 13);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = BUBBLE_COLORS.food;
  ctx.fillRect(55, 36, 18, 11);
 } else if (kind === 'sleep') {
  ctx.fillStyle = BUBBLE_COLORS.sleep;
  ctx.beginPath();
  ctx.arc(58, 32, 14, 0.35 * Math.PI, 1.65 * Math.PI, false);
  ctx.arc(65, 29, 11, 1.5 * Math.PI, 0.5 * Math.PI, true);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = BUBBLE_COLORS.sleep;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(74, 22);
  ctx.lineTo(84, 22);
  ctx.lineTo(74, 31);
  ctx.lineTo(84, 31);
  ctx.stroke();
 } else if (kind === 'curious') {
  ctx.strokeStyle = BUBBLE_COLORS.curious;
  ctx.fillStyle = BUBBLE_COLORS.curious;
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.arc(63, 24, 9, Math.PI * 0.95, Math.PI * 0.25, false);
  ctx.quadraticCurveTo(69, 32, 63, 37);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(63, 46, 3.5, 0, Math.PI * 2);
  ctx.fill();
 } else if (kind === 'work') {
  // Small leaf / sprout icon representing care & production
  ctx.strokeStyle = BUBBLE_COLORS.work;
  ctx.fillStyle = BUBBLE_COLORS.food;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(64, 48);
  ctx.lineTo(64, 28);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(55, 27, 9, 5.5, -0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(73, 24, 9, 5.5, 0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
 }

 const texture = new THREE.CanvasTexture(canvas);
 texture.colorSpace = THREE.SRGBColorSpace;
 return texture;
}

const ACUTE_CUES = new Set(['alert', 'energy', 'food', 'sleep']);
const GAZE_ACTIONS = new Set(['go-discover', 'go-medical', 'go-eat', 'go-charge', 'go-sleep']);

export function createCreatureCues() {
 const textures = {
  chat: makeBubbleTexture('chat'),
  alert: makeBubbleTexture('alert'),
  energy: makeBubbleTexture('energy'),
  food: makeBubbleTexture('food'),
  sleep: makeBubbleTexture('sleep'),
  curious: makeBubbleTexture('curious'),
  work: makeBubbleTexture('work')
 };
 const ringGeometry = new THREE.RingGeometry(0.48, 0.68, 32);
 const trackers = new Map();

 function attach(creature) {
  const ringMaterial = new THREE.MeshBasicMaterial({
   color: 0x7ea8c4,
   transparent: true,
   opacity: 0,
   side: THREE.DoubleSide,
   depthWrite: false
  });
  const statusRing = new THREE.Mesh(ringGeometry, ringMaterial);
  statusRing.rotation.x = -Math.PI / 2;
  statusRing.position.y = 0.028;
  statusRing.visible = false;
  creature.root.add(statusRing);

  creature.statusRing = statusRing;
  creature.bubble.material = new THREE.SpriteMaterial({
   map: textures.chat,
   transparent: true,
   depthWrite: false
  });
  trackers.set(creature, {
   lastAction: creature.action,
   lastNoticedComa: null,
   lastStartle: -Infinity,
   lastHealthState: healthOf(creature).state,
   lastJoyStart: -Infinity,
   cueKind: null,
   cueStart: -Infinity,
   cueUntil: -Infinity,
   nextRemind: 0
  });
 }

 function triggerCue(tracker, creature, kind, time, duration = 2.1, audio = null) {
  tracker.cueKind = kind;
  tracker.cueStart = time;
  tracker.cueUntil = time + duration;
  tracker.nextRemind = time + (ACUTE_CUES.has(kind) ? 7.5 : 10);
  if (audio) audio.cue(kind);
 }

 function startGaze(creature, targetPoint, positionOf, time, duration = 0.45) {
  if (!targetPoint) return;
  const origin = positionOf(creature);
  const dx = targetPoint.x - origin.x;
  const dz = targetPoint.z - origin.z;
  if (Math.hypot(dx, dz) < 0.08) return;
  creature.gazeAngle = Math.atan2(dx, dz);
  creature.gazeUntil = Math.max(creature.gazeUntil || 0, time + duration);
 }

 function step(creatures, time, audio, provisions, positionOf) {
  for (const creature of creatures) {
   const tracker = trackers.get(creature);
   if (!tracker) continue;
   const health = healthOf(creature);
   const healthState = health.state;

   if (tracker.lastHealthState === 'awake' && healthState === 'coma') {
    audio?.collapse();
   } else if (tracker.lastHealthState === 'coma' && healthState === 'awake') {
    audio?.wake();
   }
   tracker.lastHealthState = healthState;

   if (creature.joyStart > tracker.lastJoyStart && time - creature.joyStart < 0.5) {
    tracker.lastJoyStart = creature.joyStart;
    audio?.joy();
   }

   if (healthState !== 'awake') {
    tracker.cueKind = null;
    tracker.cueUntil = -Infinity;
    continue;
   }

   const startleAge = time - (creature.lastStartle ?? -Infinity);
   const noticedComa = health.noticedComa ?? null;
   const socialSpeaking = time < (creature.speakingUntil || 0);
   const working = Boolean(provisions?.working?.(creature));
   const desiredCue = creatureCueIcon({
    healthState,
    action: creature.action,
    energy: creature.energy,
    fatigue: creature.fatigue,
    satiety: satietyOf(creature),
    noticedComa,
    startleAge,
    navFailures: creature.navFailures || 0,
    speaking: socialSpeaking,
    working,
    socialMode: creature.socialJob?.mode
   });

   const actionChanged = creature.action !== tracker.lastAction;
   const newlyNoticedComa = noticedComa !== null && noticedComa !== tracker.lastNoticedComa;
   const newlyStartled = creature.lastStartle > tracker.lastStartle && startleAge < 0.5;

   if (newlyNoticedComa && creatures[noticedComa]) {
    startGaze(creature, positionOf(creatures[noticedComa]), positionOf, time, 0.5);
   } else if (actionChanged && GAZE_ACTIONS.has(creature.action)) {
    const target = creature.goal || creature.slot?.point;
    startGaze(creature, target, positionOf, time, 0.42);
   }

   if (newlyStartled || newlyNoticedComa) {
    triggerCue(tracker, creature, 'alert', time, 2.2, audio);
   } else if (desiredCue && desiredCue !== 'chat') {
    if (desiredCue !== tracker.cueKind && (actionChanged || time >= tracker.cueUntil)) {
     triggerCue(tracker, creature, desiredCue, time, 2.1, audio);
    } else if (ACUTE_CUES.has(desiredCue) && time >= tracker.nextRemind && time >= tracker.cueUntil) {
     triggerCue(tracker, creature, desiredCue, time, 1.85, null);
    }
   }

   tracker.lastAction = creature.action;
   tracker.lastNoticedComa = noticedComa;
   tracker.lastStartle = creature.lastStartle ?? -Infinity;

   if (time < (creature.gazeUntil || 0) && Number.isFinite(creature.gazeAngle)) {
    const diff = Math.atan2(Math.sin(creature.gazeAngle - creature.turn), Math.cos(creature.gazeAngle - creature.turn));
    creature.turn += diff * 0.22;
   }
  }
 }

 function draw(creature, time, motion, context) {
  const tracker = trackers.get(creature);
  if (!tracker) return;
  const {health, sunComfort, speaking, creatures, positionOf, medicalRescuing} = context;
  const awake = health.state === 'awake';
  const appearance = creatureAppearance({
   energy: creature.energy,
   fatigue: creature.fatigue,
   satiety: satietyOf(creature),
   mood: creature.mood,
   healthState: health.state,
   action: creature.action,
   startleAge: time - (creature.lastStartle ?? -Infinity),
   sunComfort
  });

  if (awake) {
   // Body color vitality & low-energy warning shimmer (when not monolith-charging).
   creature.bodyMesh.material.color.copy(creature.baseColor).multiplyScalar(appearance.vitality);
   if (appearance.lowEnergyPulse > 0 && creature.chargeGlow < 0.1) {
    const flicker = Math.max(0, Math.sin(time * 5.2 + creature.phase)) * appearance.lowEnergyPulse * 0.16;
    creature.bodyMesh.material.emissive.setHex(0xe8a855);
    creature.bodyMesh.material.emissiveIntensity = flicker;
   }

   // Gentle satiety plumpness & soft posture cues without distorting innocent eyes.
   const plump = appearance.plumpness;
   creature.pose.scale.x *= plump;
   creature.pose.scale.z *= plump;
   if (appearance.uneaseSway > 0 || appearance.hungerShiver > 0) {
    const amp = Math.max(appearance.uneaseSway * 0.012, appearance.hungerShiver * 0.008) * motion;
    creature.pose.rotation.z += Math.sin(time * 8 + creature.phase) * amp;
   }
   if (appearance.drowsiness > 0 && creature.sleep < 0.5) {
    const nod = Math.max(0, Math.sin(time * 1.2 + creature.phase)) * appearance.drowsiness * 0.09 * motion;
    creature.pose.rotation.x += nod;
   }
   if (appearance.surpriseBoost > 0 && creature.sleep < 0.3) {
    for (const eye of creature.eyes) eye.scale.y *= 1 + appearance.surpriseBoost;
   }

   if (creature.cheeks) {
    for (const cheek of creature.cheeks) {
     cheek.visible = true;
     cheek.material.opacity = appearance.blushOpacity;
    }
   }

   // Multi-icon overhead bubble with smooth pop-in scale.
   let activeKind = null;
   let popAge = 1;
   if (speaking) {
    activeKind = 'chat';
   } else if (time < tracker.cueUntil && tracker.cueKind) {
    activeKind = tracker.cueKind;
    popAge = Math.max(0, time - tracker.cueStart);
   }
   creature.bubble.visible = Boolean(activeKind);
   if (activeKind) {
    if (creature.bubble.material.map !== textures[activeKind]) {
     creature.bubble.material.map = textures[activeKind];
     creature.bubble.material.needsUpdate = true;
    }
    const pop = popAge < 0.2 ? 0.55 + Math.sin(popAge / 0.2 * Math.PI * 0.5) * 0.52 : 1;
    creature.bubble.scale.set(0.9 * pop, 0.56 * pop, 1);
   }
  } else {
   if (creature.cheeks) for (const cheek of creature.cheeks) cheek.visible = false;
  }

  // Ground-level status ring: coma frost urgency, low-energy pulse, or warm peer affinity.
  const ring = creature.statusRing;
  if (!ring) return;
  if (health.state === 'coma') {
   const urgency = comaUrgency(health);
   const pulse = 0.65 + Math.sin(time * (2.2 + urgency * 3)) * 0.35;
   const beingRescued = Boolean(health.clinic || medicalRescuing);
   ring.visible = true;
   ring.material.color.setHex(beingRescued ? 0xe6b46c : 0x7ea8c4);
   ring.material.opacity = (0.24 + urgency * 0.52) * pulse;
   const scale = 1 + urgency * 0.65 + (beingRescued ? 0.08 * Math.sin(time * 4) : 0);
   ring.scale.setScalar(scale);
   return;
  }
  if (!awake) {
   ring.visible = false;
   return;
  }
  if (appearance.lowEnergyPulse > 0) {
   ring.visible = true;
   ring.material.color.setHex(0xe8a855);
   ring.material.opacity = (0.14 + 0.22 * Math.max(0, Math.sin(time * 4.5 + creature.phase))) * appearance.lowEnergyPulse;
   ring.scale.setScalar(0.96 + 0.08 * Math.sin(time * 4.5));
   return;
  }
  // Subtle warm proximity glow when near a close friend or partner.
  const pos = positionOf(creature);
  const partnerIdx = romanceState(creature).partner;
  const nearClosePeer = creatures.some(other => {
   if (other === creature || healthOf(other).state !== 'awake') return false;
   const otherPos = positionOf(other);
   if (Math.hypot(otherPos.x - pos.x, otherPos.z - pos.z) > 2.3) return false;
   return partnerIdx === other.index || (feelings(creature, other)?.affection || 0) >= 0.34;
  });
  if (nearClosePeer) {
   ring.visible = true;
   ring.material.color.setHex(0xed9eac);
   ring.material.opacity = 0.16 + 0.06 * Math.sin(time * 2.4 + creature.phase);
   ring.scale.setScalar(1.04);
  } else {
   ring.visible = false;
  }
 }

 function noticePoint(creatures, point, positionOf, time) {
  let count = 0;
  for (const creature of creatures) {
   if (count >= 2 || healthOf(creature).state !== 'awake') continue;
   if (!['idle', 'wander', 'sun', 'toy-rest'].includes(creature.action)) continue;
   const pos = positionOf(creature);
   if (Math.hypot(point.x - pos.x, point.z - pos.z) > 9) continue;
   startGaze(creature, point, positionOf, time, 0.55);
   const tracker = trackers.get(creature);
   if (tracker && time >= tracker.cueUntil) {
    triggerCue(tracker, creature, 'curious', time, 1.8, null);
    count++;
   }
  }
 }

 return {attach, step, draw, noticePoint};
}
