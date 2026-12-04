import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { Box3, PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three';
import { CAPSULE_BASE, Physics, STEP } from './physics.ts';
import { addCarColliders, ChaseCamera, Vehicle, carModel, carTypes, parked } from './vehicle.ts';

test('car variants have full-sized shells with shared batches and independent wheels', () => {
  for (const type of Object.keys(carTypes)) {
    const a = carModel(type);
    const b = carModel(type);
    const size = carTypes[type];
    const bounds = new Box3().setFromObject(a.group);
    assert.ok(bounds.max.z > size.d * .49 && bounds.min.z < -size.d * .49);
    assert.ok(Math.abs(bounds.max.y - (.33 + size.cabin * .68 + .105 / 2)) < 1e-5);
    assert.ok(a.group.children.length < 16);
    assert.equal(a.group.children[0].geometry, b.group.children[0].geometry);
    assert.equal(a.wheels.length, 4);
    assert.notEqual(a.wheels[0], b.wheels[0]);
    a.wheels[0].rotation.x = 1;
    assert.equal(b.wheels[0].rotation.x, 0);
  }
});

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

test('all car cabin colliders follow the windshield slope and preserve roof height', async () => {
  await RAPIER.init();
  const down = new Vector3(0, -1, 0);
  for (const [type, { d }] of Object.entries(carTypes)) {
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    try {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
      addCarColliders(world, body, type);
      world.step();
      const { group } = carModel(type);
      group.updateMatrixWorld(true);
      for (const point of [-.1, .12, .16]) {
        const origin = new Vector3(0, 2, d * point);
        const [surface] = new Raycaster(origin, down).intersectObject(group);
        const hit = world.castRay(new RAPIER.Ray(origin, down), 2, true);
        assert.ok(surface && hit);
        assert.ok(Math.abs(hit.timeOfImpact - surface.distance) < .005, `${type} at ${point}: collision ${hit.timeOfImpact}, mesh ${surface.distance}`);
      }
    } finally {
      world.free();
    }
  }
});

test('the seated player cannot block the car, and collision returns on exit', async () => {
  const physics = await Physics.create(0, 4, -40, 40, 40);
  const car = new Vehicle('wagon', physics.world, new Scene(), 0, 0, 0);
  const tick = (input, steps) => {
    for (let i = 0; i < steps; i++) physics.step(0, 0, () => car.step(input, STEP));
    car.sync();
  };
  const accelerate = { steer: 0, throttle: 1, handbrake: false };
  tick(parked, 30);
  physics.setOnFoot(null);
  tick(accelerate, 120);
  assert.ok(car.position.z > 8, `car stalled at ${car.position.z}`);

  car.reset();
  physics.setOnFoot({ x: 0, y: .18, z: 4 });
  tick(parked, 30);
  tick(accelerate, 120);
  assert.ok(car.position.z < 2, `car drove through the player to ${car.position.z}`);
});

test('exiting prefers a clear side, falls back to either end, and rejects a fully blocked car', async () => {
  const physics = await Physics.create(10, 10, -40, 40, 40);
  const car = new Vehicle('coupe', physics.world, new Scene(), 0, 0, 0);
  const box = (x, z) => ({ x, y: 1, z, w: .6, h: 2, d: .6 });
  const block = (solids) => {
    physics.syncChunks(new Map());
    physics.syncChunks(new Map([['parking', { solids }]]));
    physics.step(0, 0, () => car.step(parked, STEP));
    car.sync();
  };
  const sides = [box(-1.73, 0), box(1.73, 0)];
  const rear = box(0, -2.845), front = box(0, 2.845);
  block([]);
  assert.ok(car.exit(physics).x < -1);
  block(sides.slice(0, 1));
  assert.ok(car.exit(physics).x > 1);
  block(sides);
  assert.ok(car.exit(physics).z < -2);
  block([...sides, rear]);
  assert.ok(car.exit(physics).z > 2);
  block([...sides, rear, front]);
  assert.equal(car.exit(physics), null);
});

test('the chase camera orbits, looks behind, and smoothly recenters', async () => {
  const physics = await Physics.create(20, 20, -40, 40, 40);
  const car = new Vehicle('coupe', physics.world, new Scene(), 0, 0, 0);
  const camera = new PerspectiveCamera(54, 16 / 9, .2);
  const chase = new ChaseCamera();
  const update = (frames, turn = 0, dragging = false, behind = false) => {
    for (let i = 0; i < frames; i++) chase.update(camera, car, physics, STEP, { turn, dragging, behind });
  };
  update(1);
  const centered = camera.position.clone();
  update(40, -1);
  assert.ok(camera.position.x < -3, 'look left should orbit left like the on-foot camera');
  update(90);
  assert.ok(camera.position.distanceTo(centered) < .01);
  chase.look(.9, .25);
  update(40, 0, true);
  assert.ok(camera.position.x > 3 && camera.position.y > centered.y + 1, 'dragging right should orbit right like the on-foot camera');
  update(90);
  update(1, 0, false, true);
  assert.ok(camera.position.z < -5, 'look back should not flip in one frame');
  update(60, 0, false, true);
  assert.ok(camera.position.z > 5);
  update(1);
  assert.ok(camera.position.z > 5, 'releasing look back should not flip in one frame');
  update(90);
  assert.ok(camera.position.distanceTo(centered) < .01);
});

test('the chase camera takes the short path across the car heading wrap', async () => {
  const physics = await Physics.create(20, 20, -40, 40, 40);
  const car = new Vehicle('coupe', physics.world, new Scene(), 0, 0, Math.PI - .05);
  const camera = new PerspectiveCamera(54, 16 / 9, .2);
  const chase = new ChaseCamera();
  chase.update(camera, car, physics, STEP);
  const start = camera.position.clone();
  car.yaw = -Math.PI + .05;
  chase.update(camera, car, physics, STEP);
  assert.ok(camera.position.distanceTo(start) < .1);
});

test('the chase camera clears an off-center wall that a center ray misses', async () => {
  const physics = await Physics.create(0, -1, -40, 40, 40);
  const car = new Vehicle('coupe', physics.world, new Scene(), 0, 0, 0);
  const camera = new PerspectiveCamera(54, 16 / 9, .2);
  const chase = new ChaseCamera();
  const update = () => {
    physics.step(0, 0);
    chase.update(camera, car, physics, STEP);
  };
  update();
  assert.ok(camera.position.z < -6);
  const wall = { x: .2, y: 4, z: -6, w: .2, h: 4, d: 3 };
  physics.syncChunks(new Map([['camera', { solids: [wall] }]]));
  update();
  assert.ok(camera.position.z > -4.5, `camera was not shortened: ${camera.position.z}`);
  physics.syncChunks(new Map());
  update();
  assert.ok(camera.position.z < -6);
});

test('a rolling handbrake turns more sharply without using the parking brake force', async () => {
  const drive = { steer: 0, throttle: 1, handbrake: false };
  const run = async (handbrake) => {
    const physics = await Physics.create(130, 130, -140, 140, 140);
    const car = new Vehicle('compact', physics.world, new Scene(), 0, 0, 0);
    const step = (input, steps) => {
      for (let i = 0; i < steps; i++) physics.step(0, 0, () => car.step(input, STEP));
      car.sync();
    };
    step(parked, 30);
    assert.equal(car.controller.wheelBrake(1), 95);
    step(drive, 240);
    step({ ...drive, steer: 1, handbrake }, 50);
    if (handbrake) assert.ok(car.controller.wheelBrake(1) < 95);
    return car;
  };
  const regular = await run(false);
  const slide = await run(true);
  assert.ok(Math.abs(slide.yaw) > Math.abs(regular.yaw), `yaw: ${slide.yaw} vs ${regular.yaw}`);
  assert.ok(slide.speed > regular.speed * .57, `slide speed: ${slide.speed} vs ${regular.speed}`);
});

test('a wagon abandoned at exit speed uses the full parking hold immediately', async () => {
  const physics = await Physics.create(20, 20, -40, 40, 40);
  const car = new Vehicle('wagon', physics.world, new Scene(), 0, 0, 0);
  const tick = () => physics.step(0, 0, () => car.step(parked, STEP));
  for (let i = 0; i < 30; i++) tick();
  car.body.setLinvel({ x: 0, y: 0, z: 3.5 }, true);
  tick();
  assert.equal(car.controller.wheelBrake(1), 95);
  for (let i = 0; i < 89; i++) tick();
  car.sync();
  assert.ok(car.position.z < 1.9, `parked wagon rolled ${car.position.z} m`);
  assert.ok(car.speed < .2, `parked wagon still moving at ${car.speed} m/s`);
});
