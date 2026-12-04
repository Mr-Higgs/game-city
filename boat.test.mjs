import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { addPierColliders, Boat, pier } from './boat.ts';
import { CITY_EDGE, COAST } from './districts.ts';
import { CAPSULE_BASE, Physics, STEP } from './physics.ts';
import { parked } from './vehicle.ts';

test('the pier connects the shore to the berth without opening the rest of the beach', async () => {
  const wall = COAST + 5;
  const physics = await Physics.create(pier.start - 4, pier.z, -CITY_EDGE, wall, CITY_EDGE, pier);
  addPierColliders(physics.world, wall);
  const boat = new Boat(physics.world, new Scene());
  const feet = () => {
    const { x, y, z } = physics.translation();
    return new Vector3(x, y - CAPSULE_BASE, z);
  };
  assert.equal(boat.canBoard(feet()), false);
  for (let i = 0; i < 800; i++) physics.step(5, 0);
  const end = feet();
  assert.ok(end.x > pier.end - 1 && end.x < pier.end);
  assert.ok(Math.abs(end.y - pier.deck) < .08);
  assert.equal(boat.canBoard(end), true);
  const exit = boat.exit(physics);
  assert.ok(exit && boat.canBoard(exit));
  physics.setOnFoot({ x: wall - 5, y: .1, z: pier.z + 9 });
  for (let i = 0; i < 120; i++) physics.step(5, 0);
  assert.ok(feet().x < wall);
  assert.equal(boat.canBoard(feet()), false);
});

test('the skiff floats, steers, brakes, reverses and disembarks only at the pier', async () => {
  const wall = COAST + 5;
  const physics = await Physics.create(pier.start - 4, pier.z, -CITY_EDGE, wall, CITY_EDGE, pier);
  addPierColliders(physics.world, wall);
  const boat = new Boat(physics.world, new Scene());
  const drive = (throttle, steer, steps, handbrake = false) => {
    for (let i = 0; i < steps; i++) {
      physics.step(0, 0, () => boat.step({ throttle, steer, handbrake }, STEP));
      assert.ok(boat.position.x > COAST + 14);
      assert.ok(boat.position.x > pier.end || Math.abs(boat.position.z - pier.z) > pier.halfWidth);
    }
  };
  const start = boat.position.clone();
  drive(1, 0, 180);
  assert.ok(boat.position.x > pier.end + 10 && boat.speed > 10);
  assert.ok(Math.abs(boat.body.translation().y - start.y) < .001);
  drive(0, 0, 150, true);
  assert.ok(boat.speed < .1);
  assert.equal(boat.exit(physics), null);
  const offshore = boat.position.x;
  drive(-1, 0, 90);
  assert.ok(boat.position.x < offshore - 2);
  drive(1, 1, 120);
  assert.ok(Math.abs(boat.yaw - Math.PI / 2) > .4);
  boat.reset();
  physics.step(0, 0, () => boat.step(parked, STEP));
  assert.deepEqual(boat.position, start);
  assert.ok(boat.exit(physics));
});
