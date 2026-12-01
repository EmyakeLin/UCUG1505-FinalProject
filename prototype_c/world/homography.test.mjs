import test from 'node:test';
import assert from 'node:assert/strict';
import {UNIT_QUAD, solveHomography, applyHomography, rectifiedToWorld, classifySilhouette, filterNewCameraBlobs} from './homography.mjs';

test('solveHomography maps an oblique quad accurately back to the unit square', () => {
 const skewed = [
  {x: 0.22, y: 0.18},
  {x: 0.80, y: 0.24},
  {x: 0.92, y: 0.86},
  {x: 0.10, y: 0.78}
 ];
 const H = solveHomography(skewed, UNIT_QUAD);
 assert(H);
 for (let i = 0; i < 4; i++) {
  const mapped = applyHomography(H, skewed[i].x, skewed[i].y);
  assert(Math.abs(mapped.x - UNIT_QUAD[i].x) < 1e-6);
  assert(Math.abs(mapped.y - UNIT_QUAD[i].y) < 1e-6);
 }
 // Reject collinear/degenerate quads cleanly.
 assert.equal(solveHomography([{x: 0, y: 0}, {x: 0.5, y: 0}, {x: 1, y: 0}, {x: 0, y: 1}], UNIT_QUAD), null);
});

test('rectifiedToWorld preserves orientation and respects world bounds margin', () => {
 const topLeft = rectifiedToWorld(0, 0, 72, 64, 2);
 const bottomRight = rectifiedToWorld(1, 1, 72, 64, 2);
 assert.equal(topLeft.x, -34);
 assert.equal(topLeft.z, -30);
 assert.equal(bottomRight.x, 34);
 assert.equal(bottomRight.z, 30);
});

test('classifySilhouette matches building size first before color preference', () => {
 const tinyWarm = classifySilhouette({width: 2.5, depth: 2.5, r: 0.9, g: 0.4, b: 0.2, seed: 1});
 const tinyDark = classifySilhouette({width: 3.5, depth: 3.5, r: 0.1, g: 0.1, b: 0.12, seed: 0});
 const mediumItem = classifySilhouette({width: 7.2, depth: 6.4, r: 0.5, g: 0.5, b: 0.5, seed: 0});
 const largeItem = classifySilhouette({width: 10.5, depth: 10.0, r: 0.5, g: 0.5, b: 0.5, seed: 0});

 assert(['bowl', 'sunlight', 'monolith', 'nest'].includes(tinyWarm[0]));
 assert.equal(tinyDark[0], 'monolith');
 assert(['repair_workshop', 'welcome_station', 'quiet_garden', 'material_processing', 'energy_research', 'community_kitchen', 'workshop'].includes(mediumItem[0]));
 assert(['ball_home', 'community_plaza', 'public_forum', 'ball_restaurant'].includes(largeItem[0]));
 assert.equal(new Set(largeItem).size, 18);
});

test('filterNewCameraBlobs remembers static objects across jitter and brief occlusion while allowing second objects', () => {
 const zones = [{x: -10, z: 5, width: 4.5, depth: 4.5, absentTime: 0}];
 // Slight jitter at same spot stays ignored, while a new object elsewhere is returned.
 const next = filterNewCameraBlobs(
  [{x: -8.6, z: 6.1, width: 5.2, depth: 4.8}, {x: 12, z: -4, width: 4, depth: 4}],
  zones,
  0.14
 );
 assert.equal(next.length, 1);
 assert.equal(next[0].x, 12);
 assert.equal(zones[0].absentTime, 0);

 // Brief occlusion (< 2.8s) keeps the zone remembered.
 filterNewCameraBlobs([], zones, 1.0);
 assert.equal(zones.length, 1);
 // Continuous removal >= 2.8s clears the zone.
 filterNewCameraBlobs([], zones, 2.0);
 assert.equal(zones.length, 0);
});
