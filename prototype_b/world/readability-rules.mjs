// Pure-data state-to-visual mapping for diegetic creature and world readability.
const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
const smoothstep = (edge0, edge1, x) => {
 const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0));
 return t * t * (3 - 2 * t);
};

/**
 * Compute diegetic body, face, and posture parameters from a creature's internal state.
 */
export function creatureAppearance(state = {}) {
 const energy = clamp(state.energy ?? 1);
 const fatigue = clamp(state.fatigue ?? 0);
 const satiety = clamp(state.satiety ?? 0.6);
 const mood = state.mood || {};
 const pleasure = clamp(mood.pleasure ?? 0, -1, 1);
 const arousal = clamp(mood.arousal ?? 0.5);
 const safety = clamp(mood.safety ?? 0.7);
 const stress = clamp(state.stress ?? 0);
 const sunComfort = clamp(state.sunComfort ?? 0);
 const startleAge = Number.isFinite(state.startleAge) ? Math.max(0, state.startleAge) : Infinity;
 const awake = (state.healthState ?? 'awake') === 'awake';

 const vitality = awake ? 0.86 + 0.14 * smoothstep(0.05, 0.48, energy) : 0.4;
 const lowEnergyPulse = awake && energy < 0.3 ? clamp((0.3 - energy) / 0.3) : 0;
 const drowsiness = awake ? clamp((fatigue - 0.55) / 0.42) : 0;
 const plumpness = 0.94 + satiety * 0.10;
 const hungerShiver = awake && satiety < 0.22 ? clamp((0.22 - satiety) / 0.22) : 0;

 const surpriseBoost = awake && startleAge < 0.75 ? (1 - startleAge / 0.75) * 0.22 : 0;
 const blushBase = 0.58 + Math.max(0, pleasure) * 0.24 + sunComfort * 0.18 + (state.action === 'date' ? 0.22 : 0);
 const blushOpacity = awake ? clamp(blushBase, 0.52, 1) : 0;
 const uneaseSway = awake ? clamp(Math.max(stress * 0.5, (0.4 - safety) * 0.6, startleAge < 1.2 ? (1 - startleAge / 1.2) * 0.5 : 0)) : 0;

 return {
  vitality,
  lowEnergyPulse,
  drowsiness,
  plumpness,
  hungerShiver,
  surpriseBoost,
  blushOpacity,
  uneaseSway
 };
}

const ALERT_ACTIONS = new Set(['go-medical', 'medical', 'medical-tow']);
const ENERGY_ACTIONS = new Set(['go-charge', 'go-recover']);
const FOOD_ACTIONS = new Set(['go-eat', 'eat-raw', 'eat-carried']);
const FOOD_SOCIAL_MODES = new Set(['dine', 'collect', 'eat-carried', 'eat-raw']);
const CURIOUS_ACTIONS = new Set(['go-discover', 'discover', 'go-guide']);
const WORK_ACTIONS = new Set(['go-work', 'work', 'load', 'deliver', 'unload', 'return-cart']);

/**
 * Select the single highest-priority non-verbal icon for a creature's overhead bubble, or null when calm.
 */
export function creatureCueIcon(state = {}) {
 if ((state.healthState ?? 'awake') !== 'awake') return null;
 const action = state.action || 'idle';
 const energy = clamp(state.energy ?? 1);
 const fatigue = clamp(state.fatigue ?? 0);
 const satiety = clamp(state.satiety ?? 0.6);
 const startleAge = Number.isFinite(state.startleAge) ? Math.max(0, state.startleAge) : Infinity;

 if (state.noticedComa !== null && state.noticedComa !== undefined || startleAge < 2.2 || ALERT_ACTIONS.has(action)) {
  return 'alert';
 }
 if (ENERGY_ACTIONS.has(action) || energy < 0.26 && !['charge', 'charge-rest', 'recover', 'eat'].includes(action)) {
  return 'energy';
 }
 if (
  FOOD_ACTIONS.has(action) ||
  action === 'go-provision' && FOOD_SOCIAL_MODES.has(state.socialMode) ||
  satiety < 0.25 && !['eat', 'provision'].includes(action)
 ) {
  return 'food';
 }
 if (action === 'go-sleep' || fatigue > 0.78 && action !== 'sleep') {
  return 'sleep';
 }
 if (CURIOUS_ACTIONS.has(action) || (state.navFailures || 0) > 0) {
  return 'curious';
 }
 if (WORK_ACTIONS.has(action) || state.working && ['go-provision', 'go-society'].includes(action)) {
  return 'work';
 }
 if (state.speaking || action === 'chat') {
  return 'chat';
 }
 return null;
}

/**
 * Normalize cumulative night coma duration into 0..1 rescue urgency.
 */
export function comaUrgency(health, deathNightSeconds = 1080) {
 if (!health || health.state !== 'coma' || deathNightSeconds <= 0) return 0;
 return clamp((health.nightSeconds || 0) / deathNightSeconds);
}

/**
 * Compute world-level atmospheric cue strengths from climate and food bowl levels.
 */
export function environmentCues(climate = {}, bowlAmounts = []) {
 const winter = clamp(climate.winter ?? 0);
 const darkness = clamp(climate.darkness ?? 0);
 const danger = Math.max(0, Number.isFinite(climate.danger) ? climate.danger : 0);

 const frostStrength = clamp(winter * 0.65 + darkness * 0.35 * (0.25 + winter * 0.75));
 const snowIntensity = clamp((winter - 0.15) / 0.85 * (0.45 + darkness * 0.55));
 const sunAuraStrength = clamp(danger / 3 * 0.75 + winter * 0.35);
 const emptyBowls = Array.isArray(bowlAmounts) ? bowlAmounts.filter(amount => (amount || 0) < 0.5).length : 0;

 return {frostStrength, snowIntensity, sunAuraStrength, emptyBowls};
}
