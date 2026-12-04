import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Scene } from 'three';
import { CAPSULE_BASE, Physics, STEP } from './physics.ts';
import { Vehicle, carTypes, parked } from './vehicle.ts';

test('cars accelerate, steer, brake, and reverse on the same Rapier world', async () => {
  const physics = await Physics.create(20, 20, -140, 140, 140);
  const car = new Vehicle('coupe', physics.world, new Scene(), 0, 0, 0);
  const tick = (input, steps) => {
    for (let i = 0; i < steps; i++) physics.step(0, 0, () => car.step(input, STEP));
    car.sync();
  };
  assert.equal(Object.keys(carTypes).length, 3);
  tick(parked, 30);
  tick({ steer: 0, throttle: 1, handbrake: false }, 90);
  assert.ok(car.speed > 6, `speed after acceleration: ${car.speed}`);
  assert.ok(car.position.z > 4, `forward displacement: ${car.position.z}`);
  tick({ steer: 1, throttle: 1, handbrake: true }, 25);
  assert.ok(Math.abs(car.yaw) > .1, `steering angle: ${car.yaw}`);
  assert.ok(car.controller.wheelBrake(1) > car.controller.wheelBrake(0));
  const beforeBrake = car.speed;
  tick({ steer: 0, throttle: -1, handbrake: false }, 12);
  assert.ok(car.speed < beforeBrake);
  tick({ steer: 0, throttle: -1, handbrake: false }, 75);
  const velocity = car.body.linvel();
  const heading = car.forward();
  assert.ok(velocity.x * heading.x + velocity.z * heading.z < -1);
});

test('the player lands on the rendered roof rather than inside a parked car', async () => {
  const physics = await Physics.create(20, 20, -40, 40, 40);
  const car = new Vehicle('coupe', physics.world, new Scene(), 0, 0, 0);
  const step = () => physics.step(0, 0, () => car.step(parked, STEP));
  for (let i = 0; i < 30; i++) step();
  const { d, cabin } = carTypes.coupe;
  physics.setOnFoot({ x: 0, y: 3, z: -d * .1 });
  for (let i = 0; i < 90; i++) step();
  car.sync();
  const renderedRoof = car.position.y + .33 + cabin * .68 + .105 / 2;
  const feet = physics.translation().y - CAPSULE_BASE;
  assert.equal(physics.grounded, true);
  assert.ok(feet >= renderedRoof - .001 && feet < renderedRoof + .06, `feet: ${feet}, roof: ${renderedRoof}`);
});
