import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Scene } from 'three';
import { Helicopter } from './helicopter.ts';
import { Physics, STEP } from './physics.ts';

const neutral = { pitch: 0, bank: 0, collective: 0 };
const radians = degrees => degrees * Math.PI / 180;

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
  tick({ ...neutral, bank: 1, pitch: 1 }, 45);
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

test('banking pivots in hover and turns harder with forward speed and more bank input', async () => {
  async function measure(pitch, bank) {
    const { helicopter, tick } = await setup();
    tick({ ...neutral, collective: 1 }, 75);
    tick({ ...neutral, pitch }, 120);
    const startYaw = helicopter.yaw;
    tick({ ...neutral, pitch, bank }, 30);
    return { bank: helicopter.bank, yawChange: helicopter.yaw - startYaw };
  }
  const hover = await measure(0, 1);
  const halfBank = await measure(1, .5);
  const fullBank = await measure(1, 1);
  const left = await measure(1, -1);
  assert.ok(hover.yawChange < -.3 && hover.bank > radians(5) && hover.bank < radians(10));
  assert.ok(fullBank.bank > radians(28) && fullBank.bank <= radians(33));
  assert.ok(fullBank.yawChange < Math.min(hover.yawChange, halfBank.yawChange) - .15);
  assert.ok(Math.abs(left.bank + fullBank.bank) < .001);
  assert.ok(Math.abs(left.yawChange + fullBank.yawChange) < .001);
});

test('the airframe pitches for thrust, levels on release, and cannot exit while tilted at ground level', async () => {
  const { physics, helicopter, tick } = await setup();
  tick({ ...neutral, collective: 1 }, 75);
  tick({ ...neutral, pitch: -1 }, 45);
  assert.ok(helicopter.pitchAngle < -radians(16));
  tick({ ...neutral, pitch: 1 }, 90);
  assert.ok(helicopter.pitchAngle > radians(16) && helicopter.pitchAngle <= radians(18));
  tick({ ...neutral, pitch: 1, bank: 1 }, 30);
  const { x, z } = helicopter.position;
  helicopter.body.setTranslation({ x, y: .71, z }, true);
  helicopter.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  tick(neutral, 2);
  assert.ok(helicopter.altitude < .13 && helicopter.speed < 1.55);
  assert.equal(helicopter.landed, false);
  assert.equal(helicopter.exit(physics), null);
  tick(neutral, 75);
  assert.ok(Math.abs(helicopter.bank) < radians(1) && Math.abs(helicopter.pitchAngle) < radians(1));
  assert.ok(helicopter.landed);
  assert.ok(helicopter.exit(physics));
});

test('the helicopter collides with a streamed building at flight height', async () => {
  const { physics, helicopter, tick } = await setup();
  physics.syncChunks(new Map([['building', { solids: [{ x: 0, y: 20, z: 20, w: 24, h: 40, d: 4 }] }]]));
  tick({ ...neutral, collective: 1 }, 65);
  tick({ ...neutral, pitch: 1 }, 100);
  assert.ok(helicopter.altitude > 10);
  assert.ok(helicopter.position.z > 12 && helicopter.position.z < 17, `z against the wall: ${helicopter.position.z}`);
});
