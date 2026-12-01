import test from 'node:test';
import assert from 'node:assert/strict';
import {beaconExposure, createColony, cropRegrowthFactor} from './colony.mjs';
import {createExhibitClock, DAY_STORY_SECONDS} from './exhibit-clock.mjs';

test('the dedicated prop always produces a monolith on valid ground and never substitutes a smaller gift', () => {
  const game = createColony({seed: 19});
  const first = game.state.entities.find(site => site.kind === 'monolith');
  const oldIds = game.state.entities.map(site => site.id);
  const prop = {type: 'drop', shape: 'monolith'};
  for (const color of ['#ff2000', '#40bb30', '#2033ff']) {
    const occupied = {...prop, x: first.x, z: first.z, color};
    assert.equal(game.inspectDrop(occupied).ok, false);
    assert.equal(game.command(occupied).ok, false);
  }
  assert.deepEqual(game.state.entities.map(site => site.id), oldIds);
  const open = [];
  for (let x = -15; x <= 15; x += 3) {
    for (let z = -12; z <= 12; z += 3) {
      const space = {...prop, x, z};
      if (!game.inspectDrop(space).ok) continue;
      for (const color of ['#ff2000', '#40bb30', '#2033ff']) {
        assert.equal(game.inspectDrop({...space, color}).kind, 'monolith');
      }
      open.push(space);
    }
  }
  assert.ok(open.length > 2);
  const second = game.command(open[0]);
  assert.ok(second.ok);
  assert.equal(second.kind, 'monolith');
  game.setSilhouettes([]);
  const restored = createColony({saved: game.state});
  assert.equal(restored.restored, true);
  assert.deepEqual(restored.state.entities.filter(site => site.kind === 'monolith').map(site => site.id),
    [first.id, second.id]);
});

test('a second monolith covers its own neighbourhood and also brings fallout to that soil', () => {
  const game = createColony({seed: 19}), state = game.state;
  const westernTree = state.entities.find(site => site.kind === 'tree' && site.x === -12);
  const easternTree = state.entities.find(site => site.kind === 'tree' && site.x === 11);
  state.energy.pollution = .65;
  const before = [westernTree, easternTree].map(site => ({
    exposure: beaconExposure(state, site), regrowth: cropRegrowthFactor(state, site)
  }));
  assert.ok(game.command({type: 'drop', shape: 'monolith', x: -15, z: -9}).ok);
  assert.ok(beaconExposure(state, westernTree) > before[0].exposure);
  assert.ok(cropRegrowthFactor(state, westernTree) < before[0].regrowth);
  assert.equal(beaconExposure(state, easternTree), before[1].exposure);
  assert.equal(cropRegrowthFactor(state, easternTree), before[1].regrowth);
});

test('servicing one filter leaves an unmaintained monolith emitting ash', () => {
  function emit(extraSource) {
    const game = createColony({seed: 19}), state = game.state;
    const first = state.entities.find(site => site.kind === 'monolith');
    const other = extraSource && game.command({type: 'drop', shape: 'monolith', x: 13, z: 11});
    if (extraSource) assert.equal(other.kind, 'monolith');
    Object.assign(state.ball, {x: first.x, z: first.z + first.radius + .72, cargo: {kind: 'stone', amount: 2}});
    assert.ok(game.command({type: 'possess'}).ok);
    assert.ok(game.command({type: 'interact', kind: 'serviceFilter', targetId: first.id}).ok);
    assert.equal(first.filter, .3);
    if (extraSource) assert.equal(state.entities.find(site => site.id === other.id).filter, 0);
    assert.ok(game.command({type: 'power', mode: 'on'}).ok);
    game.step(60);
    assert.ok(first.filter < .3 && first.filter > 0);
    return state.energy.pollution;
  }
  assert.ok(emit(true) > emit(false));
});

test('a settlement relying on one monolith can reach day eight, and a resident-run filter route changes its winter', () => {
  function winter(withOre) {
    const game = createColony({seed: 19}), clock = createExhibitClock();
    if (withOre) {
      clock.interact();
      game.step(clock.advance(3), 3);
      const gift = game.command({type: 'drop', shape: 'long', color: '#00cc00', x: 2, z: 4});
      assert.equal(gift.kind, 'ore');
    }
    let dayEight;
    for (let i = 0; i < 600 && !game.state.ended; i++) {
      game.step(clock.advance(1), 1);
      if (!dayEight && game.state.elapsed >= 8 * DAY_STORY_SECONDS) {
        dayEight = {working: game.state.residents.filter(person => !person.ailing).length,
          families: game.state.residents.length, pollution: game.state.energy.pollution};
      }
    }
    assert.ok(game.state.ended);
    return {dayEight, state: game.state};
  }
  const unassisted = winter(false), maintained = winter(true);
  assert.equal(unassisted.dayEight.working, unassisted.dayEight.families);
  assert.equal(unassisted.state.ending.id, 'dependence');
  assert.ok(maintained.state.energy.cleaned > 0);
  assert.ok(maintained.state.energy.pollution < unassisted.state.energy.pollution);
  assert.equal(maintained.state.ending.id, 'grove');
});
