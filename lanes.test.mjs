import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { clearTurn, LaneDriver, LaneGraph, STOP_LINE, laneHeadway, lanePoint, sidewalkCrashDirection, sidewalkDirection } from './lanes.ts';

test('opposing traffic occupies separate lanes connected by intersections', () => {
  const graph = new LaneGraph(512, 64, 390);
  const coast = graph.nodes.find(n => n.x === 390 && n.z === -122);
  assert.equal(coast.exits.length, 3);
  const north = coast.exits.find(lane => lane.dz < 0);
  const south = north.to.exits.find(lane => lane.to === coast);
  assert.equal(lanePoint(north, 32, {}).x, 392.8);
  assert.equal(lanePoint(south, 32, {}).x, 387.2);
});

test('a car observes the stop line and crosses only when the intersection is free', () => {
  const graph = new LaneGraph(512, 64, 390);
  const lane = graph.lanes.find(l => l.to.x === 390 && l.to.z === -122);
  const reserve = new Set([lane.to.id]);
  const driver = new LaneDriver(lane, 20, 1);
  for (let i = 0; i < 360; i++) driver.step(1 / 60, Infinity, reserve, 1);
  assert.equal(driver.progress, lane.distance - STOP_LINE);
  assert.equal(driver.speed, 0);
  assert.equal(driver.crossing, null);
  assert.ok(driver.stopped > 0 && driver.stopped < .52);
  reserve.delete(lane.to.id);
  driver.step(1 / 60, Infinity, reserve, 1);
  assert.equal(driver.crossing, null);
  reserve.add(lane.to.id);
  for (let i = 0; i < 60; i++) driver.step(1 / 60, Infinity, reserve, 1);
  assert.equal(driver.crossing, null);
  reserve.delete(lane.to.id);
  driver.step(1 / 60, Infinity, reserve, 1);
  assert.ok(driver.crossing);
  assert.ok(reserve.has(lane.to.id));
  for (let i = 0; i < 210 && driver.crossing; i++) driver.step(1 / 60, Infinity, reserve, 1);
  assert.equal(driver.crossing, null);
  assert.equal(driver.lane.from, lane.to);
  assert.ok(!reserve.has(lane.to.id));
});

test('a pedestrian flees along the sidewalk away from a fast approach, not a parked car', () => {
  const point = { x: 426, z: -122 };
  assert.equal(sidewalkDirection(point, 'z', 1, [{ x: 422, z: -120, speed: 0 }]), 0);
  assert.equal(sidewalkDirection(point, 'z', 1, [{ x: 422, z: -120, speed: 8 }]), -1);
  assert.equal(sidewalkDirection(point, 'z', -1, [{ x: 422, z: -125, speed: 8 }]), 1);
  assert.equal(sidewalkDirection(point, 'z', 1, [{ x: 408, z: -120, speed: 8 }]), 0);
});

test('a nearby collision startles a walker even when the car has stopped', () => {
  const point = { x: 426, z: -122 };
  assert.equal(sidewalkCrashDirection(point, 'z', 1, { x: 416, z: -120 }), -1);
  assert.equal(sidewalkCrashDirection(point, 'z', -1, { x: 426, z: -124 }), 1);
  assert.equal(sidewalkCrashDirection(point, 'z', 1, { x: 413, z: -120 }), 0);
});

test('an approaching traffic car brakes for an on-foot player or a parked car ahead', () => {
  const graph = new LaneGraph(512, 64, 390);
  const lane = graph.lanes.find(l => l.from.x === 390 && l.from.z === -122 && l.dz === -1);
  const walker = lanePoint(lane, 35, {});
  const parked = lanePoint(lane, 42, {});
  const driver = new LaneDriver(lane, 15, 3);
  const reserved = new Set();
  assert.equal(laneHeadway(lane, driver.position, { ...walker, x: walker.x + 3 }, 1.5), Infinity);
  for (let i = 0; i < 360; i++) driver.step(1 / 60, laneHeadway(lane, driver.position, walker, 1.5), reserved, 0);
  assert.ok(driver.progress > 29 && driver.progress < 30);
  for (let i = 0; i < 360; i++) driver.step(1 / 60, laneHeadway(lane, driver.position, parked, 1.8), reserved, 0);
  assert.ok(driver.progress > 36 && driver.progress < 37);
});

test('a stopped driver waits for the exit lane or turn to clear before reserving a junction', () => {
  const graph = new LaneGraph(512, 64, 390);
  const lane = graph.lanes.find(l => l.to.x === 390 && l.to.z === -122);
  const exit = lane.to.exits.find(l => l.to !== lane.from);
  const out = lanePoint(exit, STOP_LINE + 5, {});
  const obstacles = [out];
  const allow = (next, across) => clearTurn(lane, next, across, obstacles, {});
  const driver = new LaneDriver(lane, lane.distance - STOP_LINE, 1);
  const reserve = new Set();
  for (let i = 0; i < 120; i++) driver.step(1 / 60, Infinity, reserve, 0, allow);
  assert.equal(driver.crossing, null);
  assert.ok(!reserve.has(lane.to.id));
  obstacles.length = 0;
  driver.step(1 / 60, Infinity, reserve, 0, allow);
  assert.equal(driver.crossing, exit);
  obstacles.push(out);
  driver.step(1 / 60, Infinity, reserve, 0, allow);
  assert.equal(driver.speed, 0);
});
