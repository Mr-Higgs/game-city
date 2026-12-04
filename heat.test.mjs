import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Heat } from './heat.ts';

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
