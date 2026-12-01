// One unit of colony elapsed time represents sixteen minutes on the ten-day calendar.
export const DAY_STORY_SECONDS = 90;
export const STORY_MINUTES_PER_SECOND = 24 * 60 / DAY_STORY_SECONDS;
export const PACE = Object.freeze({fast: 30, present: 12, slow: 1});
const DAYS = 10;
const IDLE = 20, NORMAL_RAMP = 10, QUICK_RAMP = 1;

export function worldTime(storySeconds) {
  const elapsed = Number.isFinite(storySeconds) ? Math.max(0, storySeconds) : 0;
  if (elapsed >= DAYS * DAY_STORY_SECONDS) return {day: DAYS, hour: 24, minute: 0, dayFraction: 1};
  const dayIndex = Math.floor(elapsed / DAY_STORY_SECONDS);
  const withinDay = elapsed - dayIndex * DAY_STORY_SECONDS;
  const minuteOfDay = Math.floor(withinDay * STORY_MINUTES_PER_SECOND);
  return {day: dayIndex + 1, hour: Math.floor(minuteOfDay / 60), minute: minuteOfDay % 60,
    dayFraction: withinDay / DAY_STORY_SECONDS};
}

function validRate(value) {
  return Number.isFinite(value) && value >= PACE.slow && value <= PACE.fast;
}
function validSnapshot(saved) {
  if (saved?.version !== 1 || typeof saved.present !== 'boolean' || typeof saved.manual !== 'boolean' ||
      ![saved.rate, saved.target, saved.manualRate].every(validRate) ||
      !Number.isFinite(saved.idleSeconds) || saved.idleSeconds < 0 || saved.idleSeconds > IDLE) return false;
  const curve = saved.curve;
  if (curve === null) return saved.rate === saved.target;
  return !saved.manual && validRate(curve?.from) && [QUICK_RAMP, NORMAL_RAMP].includes(curve.duration) &&
    Number.isFinite(curve.elapsed) && curve.elapsed >= 0 && curve.elapsed < curve.duration;
}
// Cubic smoothstep and its integral give the same time advance at any frame rate.
const smooth = t => t * t * (3 - 2 * t);
const area = t => t * t * t * (1 - t / 2);

export function createExhibitClock(saved) {
  const state = {present: false, manual: false, idleSeconds: IDLE,
    rate: PACE.fast, target: PACE.fast, manualRate: PACE.fast};
  let curve = null;
  if (validSnapshot(saved)) {
    for (const key of Object.keys(state)) state[key] = saved[key];
    curve = saved.curve && {...saved.curve};
  }
  function snapshot() {
    return {version: 1, ...state, curve: curve && {...curve}};
  }
  function hold(rate) {
    curve = null;
    state.rate = state.target = rate;
  }
  function approach(target, duration) {
    if (state.manual) return;
    if (state.rate === target) { hold(target); return; }
    if (state.target === target && curve && curve.duration - curve.elapsed <= duration) return;
    curve = {from: state.rate, elapsed: 0, duration};
    state.target = target;
  }
  function returnToRoomPace() {
    approach(state.present ? PACE.present : PACE.fast, NORMAL_RAMP);
  }
  function presence(present) {
    if (state.present === present || typeof present !== 'boolean') return;
    state.present = present;
    if (present) {
      state.idleSeconds = 0;
      approach(PACE.slow, NORMAL_RAMP);
    } else if (state.idleSeconds >= IDLE) {
      returnToRoomPace();
    }
  }
  function interact() {
    state.idleSeconds = 0;
    approach(PACE.slow, QUICK_RAMP);
  }
  function setRate(rate) {
    if (!state.manual || !Number.isFinite(rate)) return;
    state.manualRate = Math.max(PACE.slow, Math.min(PACE.fast, rate));
    hold(state.manualRate);
  }
  function setManual(enabled, rate) {
    if (typeof enabled !== 'boolean') return;
    if (enabled) {
      if (!state.manual) {
        state.manual = true;
        setRate(state.rate);
      }
      if (rate !== undefined) setRate(rate);
    } else if (state.manual) {
      state.manual = false;
      if (state.idleSeconds < IDLE) approach(PACE.slow, NORMAL_RAMP);
      else returnToRoomPace();
    }
  }
  function integrate(seconds) {
    if (!curve || seconds <= 0) return state.rate * seconds;
    const {from, duration, elapsed} = curve;
    const end = Math.min(duration, elapsed + seconds), moving = end - elapsed;
    const delta = state.target - from;
    const minutes = from * moving + delta * duration * (area(end / duration) - area(elapsed / duration));
    if (end === duration) {
      hold(state.target);
      return minutes + state.rate * (seconds - moving);
    }
    curve.elapsed = end;
    state.rate = from + delta * smooth(end / duration);
    return minutes;
  }
  function advance(realSeconds) {
    if (!Number.isFinite(realSeconds) || realSeconds <= 0) return 0;
    // Split at the exact idle threshold even if the two screens were hidden for hours.
    const untilIdle = Math.min(realSeconds, IDLE - state.idleSeconds);
    let minutes = integrate(untilIdle);
    if (untilIdle > 0) {
      state.idleSeconds = Math.min(IDLE, state.idleSeconds + untilIdle);
      if (state.idleSeconds === IDLE) returnToRoomPace();
    }
    minutes += integrate(realSeconds - untilIdle);
    return minutes / STORY_MINUTES_PER_SECOND;
  }
  return {state, snapshot, presence, interact, setManual, setRate, advance};
}
