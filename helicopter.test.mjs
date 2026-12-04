import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Scene } from 'three';
import { Helicopter } from './helicopter.ts';
import { Physics, STEP } from './physics.ts';

const neutral = { pitch: 0, yaw: 0, collective: 0 };

async function setup() {
  const physics = await Physics.create(25, 25, -80, 80, 80);
  const helicopter = new Helicopter(physics.world, new Scene(), { x: 0, z: 0, yaw: 0, color: 0xe7a247 });
  const tick = (input, steps) => {
    for (let i = 0; i < steps; i++) physics.step(0, 0, () => helicopter.step(input, STEP));
    helicopter.sync(STEP, input !== null);
  };
  return { physics, helicopter, tick };
}

test('the helicopter lifts, banks into turns, hovers, and only allows exit when landed', async () => {
  const { physics, helicopter, tick } = await setup();
  tick(null, 35);
  assert.ok(helicopter.landed);
  assert.ok(helicopter.exit(physics));
  tick({ ...neutral, collective: 1 }, 90);
  assert.ok(helicopter.altitude > 12, `climb altitude: ${helicopter.altitude}`);
  assert.equal(helicopter.exit(physics), null);
  tick({ ...neutral, yaw: 1, pitch: 1 }, 45);
  assert.ok(helicopter.yaw < -.8);
  assert.ok(helicopter.position.x < -4 && helicopter.position.z > 4);
  tick(neutral, 180);
  const altitude = helicopter.altitude;
  assert.ok(helicopter.speed < 1);
  tick(neutral, 90);
  assert.ok(Math.abs(helicopter.altitude - altitude) < .1);
  assert.equal(helicopter.exit(physics), null);
  tick({ ...neutral, collective: -1 }, 300);
  assert.ok(helicopter.altitude < .13, `landing altitude: ${helicopter.altitude}`);
  assert.ok(helicopter.landed);
  const exit = helicopter.exit(physics);
  assert.ok(exit && exit.y < .1);
});

test('the helicopter collides with a streamed building at flight height', async () => {
  const { physics, helicopter, tick } = await setup();
  physics.syncChunks(new Map([['building', { solids: [{ x: 0, y: 20, z: 20, w: 24, h: 40, d: 4 }] }]]));
  tick({ ...neutral, collective: 1 }, 65);
  tick({ ...neutral, pitch: 1 }, 100);
  assert.ok(helicopter.altitude > 10);
  assert.ok(helicopter.position.z > 12 && helicopter.position.z < 17, `z against the wall: ${helicopter.position.z}`);
});
