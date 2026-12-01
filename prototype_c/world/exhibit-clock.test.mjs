import test from 'node:test';
import assert from 'node:assert/strict';
import {createExhibitClock, DAY_STORY_SECONDS, PACE, STORY_MINUTES_PER_SECOND, worldTime} from './exhibit-clock.mjs';

function near(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) < tolerance, `expected ${expected}, received ${actual}`);
}
const minutes = (clock, seconds) => clock.advance(seconds) * STORY_MINUTES_PER_SECOND;

test('a quiet exhibit advances one calendar day in 48 seconds and finishes day ten at 8 minutes', () => {
  const clock = createExhibitClock();
  assert.equal(clock.advance(48), DAY_STORY_SECONDS);
  assert.equal(clock.advance(432), 9 * DAY_STORY_SECONDS);
  assert.deepEqual(worldTime(0), {day: 1, hour: 0, minute: 0, dayFraction: 0});
  assert.deepEqual(worldTime(89.999).hour, 23);
  assert.deepEqual(worldTime(90), {day: 2, hour: 0, minute: 0, dayFraction: 0});
  assert.equal(worldTime(899.999).day, 10);
  assert.equal(worldTime(899.999).minute, 59);
  assert.deepEqual(worldTime(900), {day: 10, hour: 24, minute: 0, dayFraction: 1});
});

test('first proximity eases down for ten seconds, holds until twenty, then eases to occupied pace', () => {
  const clock = createExhibitClock();
  clock.presence(true);
  assert.equal(clock.state.rate, PACE.fast);
  const first = minutes(clock, 2);
  near(clock.state.rate, 30 - 29 * .104);
  assert.ok(clock.state.rate > 30 - 29 * .2);
  near(first + minutes(clock, 8), 155);
  assert.equal(clock.state.rate, 1);
  clock.presence(true); // a persistent presence sample must not restart the idle timer
  near(minutes(clock, 9.999), 9.999);
  assert.equal(clock.state.target, 1);
  minutes(clock, .001);
  assert.equal(clock.state.target, 12);
  near(minutes(clock, 10), 65);
  assert.equal(minutes(clock, 5), 60);
  assert.equal(clock.advance(120), DAY_STORY_SECONDS);
});

test('an object interrupts a partial entrance ramp and continuous input extends attention without restarting the curve', () => {
  const clock = createExhibitClock();
  clock.presence(true);
  clock.advance(5);
  near(clock.state.rate, 15.5);
  clock.interact();
  near(clock.state.rate, 15.5);
  const first = minutes(clock, .5);
  near(clock.state.rate, 8.25);
  clock.interact();
  near(first + minutes(clock, .5), 8.25);
  assert.equal(clock.state.rate, 1);
  for (let i = 0; i < 80; i++) {clock.interact(); clock.advance(.75);}
  assert.equal(clock.state.rate, 1);
  assert.equal(clock.state.idleSeconds, .75);
  assert.equal(minutes(clock, 19.25), 19.25);
  assert.equal(clock.state.target, PACE.present);
});

test('departure selects empty-room pace at timeout and interrupts an already active return ramp', () => {
  const clock = createExhibitClock();
  clock.presence(true);
  clock.interact();
  clock.advance(7);
  clock.presence(false);
  clock.advance(12.9);
  assert.equal(clock.state.rate, 1);
  clock.advance(.1);
  assert.equal(clock.state.target, 30);
  clock.advance(5);
  const entranceRate = clock.state.rate;
  clock.presence(true);
  near(clock.state.rate, entranceRate);
  clock.advance(25);
  near(clock.state.rate, 6.5);
  clock.presence(false);
  near(clock.state.rate, 6.5);
  clock.advance(10);
  assert.equal(clock.state.rate, 30);
});

test('the operator selects manual control before scrubbing; returning to automatic preserves the current speed', () => {
  const clock = createExhibitClock();
  clock.setRate(14);
  assert.equal(clock.state.rate, 30);
  clock.presence(true);
  clock.advance(5);
  clock.setManual(true);
  near(clock.state.rate, 15.5);
  clock.setRate(8);
  assert.equal(minutes(clock, 2), 16);
  clock.interact();
  assert.equal(minutes(clock, 4), 32);
  clock.setManual(false);
  assert.equal(clock.state.rate, 8);
  assert.equal(clock.state.target, 1);
  clock.advance(10);
  assert.equal(clock.state.rate, 1);
  clock.setManual(true, 200);
  assert.equal(clock.state.rate, 30);
  clock.setRate(-2);
  assert.equal(clock.state.rate, 1);
  clock.advance(30);
  clock.setManual(false);
  assert.equal(clock.state.target, 12);
});

test('integration and interruptions are independent of browser frame rate, reload or a long gap', () => {
  function route(clock, step, reload) {
    let total = 0;
    function run(seconds) {
      let left = seconds;
      while (left > 0) {
        const span = Math.min(step, left);
        total += clock.advance(span);
        left -= span;
      }
      if (reload) clock = createExhibitClock(JSON.parse(JSON.stringify(clock.snapshot())));
    }
    clock.presence(true); run(3.83); clock.interact(); run(.29); clock.interact();
    run(9.12); clock.presence(false); run(12.5); clock.presence(true); run(7.07);
    clock.setManual(true, 9.6); run(3.04); clock.setManual(false); run(31.86);
    clock.presence(false); run(8.32); run(70);
    return {total, rate: clock.state.rate};
  }
  const one = route(createExhibitClock(), Infinity, false);
  for (const fps of [10, 24, 60, 120]) {
    const stepped = route(createExhibitClock(), 1 / fps, true);
    near(stepped.total, one.total);
    near(stepped.rate, one.rate);
  }
  const clock = createExhibitClock();
  clock.interact(); const initial = minutes(clock, .36);
  const snapshot = JSON.parse(JSON.stringify(clock.snapshot()));
  near(initial + minutes(createExhibitClock(snapshot), 3600 - .36), 15.5 + 19 + 155 + 3570 * 30);
  const malformed = {...snapshot, curve: {...snapshot.curve, duration: 0}};
  assert.equal(createExhibitClock(malformed).state.rate, PACE.fast);
});
