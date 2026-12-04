import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Heat, patrolPursuitSpeed, recklessSpeed } from './heat.ts';

test('pedestrian hits raise wanted heat, with a higher penalty if seen by a patrol', () => {
  const reported = new Heat();
  reported.reportPedestrianHit(false);
  assert.equal(reported.stars, 1);
  assert.equal(reported.reason, 'Pedestrian hit');
  const witnessed = new Heat();
  witnessed.reportPedestrianHit(true);
  assert.equal(witnessed.stars, 2);
  witnessed.respawn = 1;
  witnessed.reportPedestrianHit(true);
  assert.equal(witnessed.stars, 2);
});

test('vehicle collisions and reckless driving raise heat to at most five stars', () => {
  const heat = new Heat();
  heat.step(.1, 9, 9, false, false, false);
  assert.equal(heat.stars, 2);
  for (let i = 0; i < 100; i++) heat.step(.1, 25, 0, true, true, false);
  assert.equal(heat.stars, 5);
  assert.equal(heat.points, 120);
});

test('heat decays only after time out of sight and detention respawns the player', () => {
  const heat = new Heat();
  heat.raise(8, 'Reported');
  for (let i = 0; i < 100; i++) heat.step(.1, 0, 0, false, true, false);
  assert.equal(heat.stars, 1);
  for (let i = 0; i < 90; i++) heat.step(.1, 0, 0, false, false, false);
  assert.equal(heat.stars, 0);
  heat.raise(8, 'Reported');
  for (let i = 0; i < 30; i++) heat.step(.1, 0, 0, false, true, true);
  assert.equal(heat.status, 'Busted');
  let respawns = 0;
  for (let i = 0; i < 30; i++) if (heat.step(.1, 0, 0, false, false, false)) respawns++;
  assert.equal(respawns, 1);
  assert.equal(heat.stars, 0);
});

test('a nearby patrol can detain a walking player but not a sprinting player', () => {
  const heat = new Heat();
  heat.raise(8, 'Reported');
  for (let i = 0; i < 10; i++) heat.step(.1, 4.55, 0, false, true, true, false);
  assert.equal(heat.status, 'Being detained');
  for (let i = 0; i < 40; i++) heat.step(.1, 8.8, 0, false, true, true, false);
  assert.equal(heat.arrest, 0);
  assert.equal(heat.respawn, 0);
  for (let i = 0; i < 30; i++) heat.step(.1, 4.55, 0, false, true, true, false);
  assert.equal(heat.status, 'Busted');
});

test('wanted status distinguishes being spotted, breaking sight and cooling off', () => {
  const heat = new Heat();
  heat.raise(32, 'Harbor patrol alerted');
  assert.equal(heat.status, 'Harbor patrol alerted');
  heat.step(.1, 15, 0, false, true, false);
  assert.equal(heat.status, 'Patrol has spotted you');
  heat.step(5, 15, 0, false, false, false);
  assert.equal(heat.status, 'Out of patrol sight');
  assert.equal(heat.points, 32);
  heat.step(1.1, 15, 0, false, false, false);
  assert.equal(heat.status, 'Laying low');
  assert.ok(heat.points < 32);
  heat.step(.1, 15, 0, false, true, false);
  assert.equal(heat.status, 'Patrol has spotted you');
  heat.reset();
  assert.equal(heat.status, 'Clear');
});

test('detention progress fills toward arrest and drains when the player moves', () => {
  const heat = new Heat();
  heat.raise(8, 'Reported');
  heat.step(.9, 0, 0, false, true, true);
  assert.equal(heat.arrestProgress, 1 / 3);
  heat.step(.5, 8, 0, false, true, true);
  assert.equal(heat.arrestProgress, 0);
  heat.step(2.8, 0, 0, false, true, true);
  assert.equal(heat.arrestProgress, 1);
  heat.step(2.4, 0, 0, false, false, false);
  assert.equal(heat.arrestProgress, 0);
});

test('two-star heat decays through one star only after staying out of patrol sight', () => {
  const heat = new Heat();
  heat.raise(32, 'Harbor patrol alerted');
  heat.step(5, 8.8, 0, false, false, false, false);
  assert.equal(heat.stars, 2);
  heat.step(1, 8.8, 0, false, true, false, false);
  heat.step(6, 8.8, 0, false, false, false, false);
  assert.equal(heat.points, 32);
  heat.step(2, 8.8, 0, false, false, false, false);
  assert.equal(heat.stars, 1);
  assert.equal(heat.status, 'Laying low');
  heat.step(5, 8.8, 0, false, false, false, false);
  assert.equal(heat.stars, 0);
  assert.equal(heat.status, 'Clear');
  assert.equal(heat.respawn, 0);
});

test('low-heat drivers can outrun patrols below reckless speed without weakening heavy pursuits', () => {
  const speeds = [1, 2, 3].map(stars => patrolPursuitSpeed(stars, true));
  assert.deepEqual(speeds, [14.5, 15.5, 16.5]);
  assert.ok(speeds.every(speed => speed < recklessSpeed));
  assert.ok(patrolPursuitSpeed(4, true) > recklessSpeed);
  assert.ok(patrolPursuitSpeed(5, true) > patrolPursuitSpeed(4, true));
  assert.equal(patrolPursuitSpeed(2, false), 6.5);
});
