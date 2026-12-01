import test from 'node:test';
import assert from 'node:assert/strict';
import {createColony, ROUND_SECONDS} from './colony.mjs';
import {createExhibitClock, DAY_STORY_SECONDS} from './exhibit-clock.mjs';

test('placing a fruit tree within reach can save the same starving resident who otherwise dies', () => {
  const initial = createColony({seed: 19}).state;
  initial.residents = initial.residents.slice(0, 1);
  const patient = initial.residents[0];
  Object.assign(patient, {x: -6, z: 7, satiety: 0, health: .26, strain: .7, ailing: true});
  initial.resources.food = 0;
  // The existing fruit tree is across the island, too far from the patient to forage there.
  initial.entities = initial.entities.filter(site => !site.capacity || site.kind === 'ore' ||
    (site.kind === 'tree' && site.x === 11));

  const rescued = createColony({saved: initial}), alone = createColony({saved: initial});
  const clock = createExhibitClock();
  clock.interact();
  const dwell = clock.advance(3);
  rescued.step(dwell, 3);
  alone.step(dwell, 3);
  const gift = rescued.command({type: 'drop', shape: 'round', color: '#00cc00', x: -5, z: 9});
  assert.equal(gift.kind, 'tree');
  let resumedWork = false;
  for (let second = 0; second < 550 && !rescued.state.ended; second++) {
    const elapsed = clock.advance(1);
    rescued.step(elapsed, 1);
    alone.step(elapsed, 1);
    const survivor = rescued.state.residents.find(person => person.id === patient.id);
    if (survivor && !survivor.ailing && survivor.health > patient.health) resumedWork = true;
  }
  assert.ok(resumedWork, 'the resident eats the fruit, recovers and leaves sick leave');
  assert.equal(rescued.state.elapsed, ROUND_SECONDS);
  assert.equal(rescued.state.deceased.length, 0);
  assert.equal(alone.state.ending?.id, 'extinction');
  assert.deepEqual(alone.state.deceased.map(person => [person.id, person.cause]), [[patient.id, 'hunger']]);
});

test('cold and pollution can separately kill a resting resident with food still available', () => {
  for (const cause of ['cold', 'pollution']) {
    const setup = createColony({seed: 19});
    if (cause === 'cold') setup.step(440);
    const before = setup.state;
    const patient = before.residents[0];
    before.resources.food = 6;
    if (cause === 'cold') {
      before.entities = before.entities.filter(site => site.kind !== 'home');
      before.energy.warmth = 0;
      before.energy.pollution = 0;
    } else {
      before.energy.warmth = 1;
      before.energy.pollution = 1;
    }
    Object.assign(patient, {x: 3, z: 6, satiety: 1, health: .001, strain: 1, ailing: true, job: null});
    const game = createColony({saved: before});
    assert.ok(game.command({type: 'power', mode: cause === 'cold' ? 'off' : 'on'}).ok);
    game.step(5);
    const {state} = game;
    assert.equal(state.ended, false);
    assert.equal(state.deceased.length, 1, cause);
    assert.equal(state.deceased[0].cause, cause);
    assert.equal(state.deceased[0].id, patient.id);
    assert.ok(!state.residents.some(person => person.id === patient.id));
    const restored = createColony({saved: state});
    assert.equal(restored.restored, true);
    assert.deepEqual(restored.state.deceased, state.deceased);
    restored.step(1);
    assert.equal(restored.state.deceased.length, 1);
    assert.ok(!restored.state.residents.some(person => person.id === patient.id));
  }
});

test('an extinction saves its actual time and cannot run on or duplicate its casualties', () => {
  const game = createColony({seed: 4}), state = game.state;
  state.resources.food = 0;
  for (const person of state.residents) Object.assign(person, {satiety: 0, health: .001, strain: 1, ailing: true});
  const ids = state.residents.map(person => person.id).sort();
  game.step(ROUND_SECONDS);
  assert.equal(state.ending?.id, 'extinction');
  assert.equal(state.residents.length, 0);
  assert.deepEqual(state.deceased.map(person => person.id).sort(), ids);
  assert.ok(state.elapsed > 0 && state.elapsed < DAY_STORY_SECONDS);
  assert.ok(Math.abs(Math.max(...state.deceased.map(person => person.time)) - state.elapsed) < 1e-6);
  const restored = createColony({saved: JSON.parse(JSON.stringify(state))});
  assert.equal(restored.restored, true);
  restored.step(ROUND_SECONDS);
  assert.equal(restored.state.elapsed, state.elapsed);
  assert.deepEqual(restored.state.deceased, state.deceased);
  assert.equal(restored.state.ending.id, 'extinction');
});

test('a healthy settlement can cross the eighth dawn in an older save with no death records', () => {
  const game = createColony({seed: 7});
  assert.ok(game.command({type: 'drop', shape: 'long', color: '#00cc00', x: 2, z: 4}).ok);
  game.step(7 * DAY_STORY_SECONDS - .1);
  const prior = game.state;
  delete prior.deceased;
  for (const person of prior.residents) delete person.health;
  const resumed = createColony({saved: prior});
  assert.equal(resumed.restored, true);
  const ids = resumed.state.residents.map(person => person.id);
  resumed.step(.2);
  assert.deepEqual(resumed.state.residents.map(person => person.id), ids);
  assert.ok(resumed.state.residents.every(person => person.health > 0));
  assert.deepEqual(resumed.state.deceased, []);
});
