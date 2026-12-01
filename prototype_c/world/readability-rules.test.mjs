import test from 'node:test';
import assert from 'node:assert/strict';
import {creatureAppearance, creatureCueIcon, comaUrgency, environmentCues} from './readability-rules.mjs';

test('creatureAppearance reflects energy, fatigue, satiety, mood, and startle within bounded ranges', () => {
 const thriving = creatureAppearance({
  energy: 0.9,
  fatigue: 0.1,
  satiety: 0.9,
  mood: {pleasure: 0.7, arousal: 0.7, safety: 0.85},
  sunComfort: 0.6,
  action: 'date'
 });
 const depleted = creatureAppearance({
  energy: 0.1,
  fatigue: 0.9,
  satiety: 0.1,
  mood: {pleasure: -0.4, arousal: 0.2, safety: 0.2},
  stress: 0.7,
  startleAge: 0.4
 });

 assert(thriving.vitality > 0.98 && depleted.vitality >= 0.86 && depleted.vitality < 0.9);
 assert.equal(thriving.lowEnergyPulse, 0);
 assert(depleted.lowEnergyPulse > 0.6);
 assert(depleted.drowsiness > 0.8 && thriving.drowsiness === 0);
 assert(thriving.plumpness > depleted.plumpness);
 assert(depleted.hungerShiver > 0.5 && thriving.hungerShiver === 0);
 assert(depleted.surpriseBoost > 0 && thriving.surpriseBoost === 0);
 assert(thriving.blushOpacity > depleted.blushOpacity && depleted.blushOpacity >= 0.52);
 assert(depleted.uneaseSway > 0.3 && depleted.uneaseSway <= 0.6 && thriving.uneaseSway === 0);
});

test('creatureCueIcon enforces priority order and keeps calm idle clutter-free', () => {
 assert.equal(creatureCueIcon({healthState: 'coma', energy: 0, noticedComa: 1}), null);
 assert.equal(creatureCueIcon({healthState: 'awake', action: 'idle', energy: 0.8, fatigue: 0.2, satiety: 0.7}), null);
 assert.equal(creatureCueIcon({healthState: 'awake', action: 'eat', satiety: 0.1, energy: 0.1, noticedComa: 2}), 'alert');
 assert.equal(creatureCueIcon({healthState: 'awake', action: 'idle', energy: 0.2, satiety: 0.1}), 'energy');
 assert.equal(creatureCueIcon({healthState: 'awake', action: 'go-eat', energy: 0.8, satiety: 0.5}), 'food');
 assert.equal(creatureCueIcon({healthState: 'awake', action: 'go-sleep', energy: 0.8, satiety: 0.8}), 'sleep');
 assert.equal(creatureCueIcon({healthState: 'awake', action: 'idle', navFailures: 1, energy: 0.8, satiety: 0.8}), 'curious');
 assert.equal(creatureCueIcon({healthState: 'awake', action: 'deliver', energy: 0.8, satiety: 0.8}), 'work');
 assert.equal(creatureCueIcon({healthState: 'awake', speaking: true, energy: 0.8, satiety: 0.8}), 'chat');
});

test('comaUrgency and environmentCues scale cleanly across day, winter, and empty bowls', () => {
 assert.equal(comaUrgency({state: 'awake', nightSeconds: 500}), 0);
 assert.equal(comaUrgency({state: 'coma', nightSeconds: 540}, 1080), 0.5);
 assert.equal(comaUrgency({state: 'coma', nightSeconds: 2000}, 1080), 1);

 const calmNoon = environmentCues({winter: 0, darkness: 0, danger: 0}, [3, 1.5]);
 assert.equal(calmNoon.frostStrength, 0);
 assert.equal(calmNoon.snowIntensity, 0);
 assert.equal(calmNoon.sunAuraStrength, 0);
 assert.equal(calmNoon.emptyBowls, 0);

 const winterNight = environmentCues({winter: 1, darkness: 1, danger: 3}, [0.2, 0.4, 2]);
 assert.equal(winterNight.frostStrength, 1);
 assert.equal(winterNight.snowIntensity, 1);
 assert.equal(winterNight.sunAuraStrength, 1);
 assert.equal(winterNight.emptyBowls, 2);
});
