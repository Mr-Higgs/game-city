import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CAPSULE_BASE, Physics } from './physics.ts';

test('the player is grounded, jumps, and lands back on the street', async () => {
  const physics = await Physics.create(0, 0, -20, 20, 20);
  for (let i = 0; i < 30; i++) physics.step(0, 0);
  assert.equal(physics.grounded, true);
  const ground = physics.translation().y;
  assert.ok(Math.abs(ground - CAPSULE_BASE) < .05);
  physics.queueJump();
  let highest = ground;
  for (let i = 0; i < 90; i++) {
    physics.step(0, 0);
    highest = Math.max(highest, physics.translation().y);
  }
  assert.ok(highest - ground > 1);
  assert.equal(physics.grounded, true);
  assert.ok(Math.abs(physics.translation().y - ground) < .01);
});

test('streamed buildings stop movement and shorten the camera until removed', async () => {
  const physics = await Physics.create(0, 0, -20, 20, 20);
  const wall = { x: 0, y: 1.5, z: -4, w: 3, h: 3, d: 2 };
  physics.syncChunks(new Map([['north', { solids: [wall] }]]));
  for (let i = 0; i < 90; i++) physics.step(0, -7);
  const nearWall = physics.translation();
  assert.ok(nearWall.z < -2 && nearWall.z > -3);
  const origin = { x: 0, y: 1.4, z: 0 };
  const north = { x: 0, y: 0, z: -1 };
  assert.ok(physics.cameraDistance(origin, north, 6) < 3);
  physics.syncChunks(new Map());
  for (let i = 0; i < 30; i++) physics.step(0, -7);
  assert.ok(physics.translation().z < -5);
  assert.equal(physics.cameraDistance(origin, north, 6), 6);
});

test('an overhead awning stops a jump and shortens the orbit camera ray', async () => {
  const physics = await Physics.create(0, 0, -20, 20, 20);
  const awning = { x: 0, y: 2.63, z: 0, w: 1.96, h: .12, d: 3 };
  physics.syncChunks(new Map([['awning', { solids: [awning] }]]));
  for (let i = 0; i < 30; i++) physics.step(0, 0);
  physics.queueJump();
  let highest = 0;
  for (let i = 0; i < 60; i++) {
    physics.step(0, 0);
    highest = Math.max(highest, physics.translation().y);
  }
  assert.ok(highest > 1.35 && highest + CAPSULE_BASE < 2.57);
  assert.ok(physics.cameraDistance({ x: 0, y: 1.18, z: 0 }, { x: 0, y: .8, z: .6 }, 5.35) < 1.75);
});
