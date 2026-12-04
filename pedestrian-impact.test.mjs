import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { pedestrianContact } from './pedestrian-impact.ts';

const car = { x: 13, y: .6, z: -7 };
const hits = (x, z, yaw = 0, speed = 8, y = .13) =>
  pedestrianContact({ x, y, z }, car, yaw, 2, 4, speed);

test('moving cars contact pedestrians at either bumper and follow the car heading', () => {
  assert.ok(hits(13, -4.8));
  assert.ok(hits(13, -9.2));
  assert.ok(hits(15.2, -7, Math.PI / 2));
  assert.ok(!hits(15.2, -7));
  assert.ok(!hits(13, -4.5));
  assert.ok(!hits(14.2, -4.8));
});

test('a slow, stopped, or vertically separated car cannot knock a pedestrian down', () => {
  assert.ok(hits(13, -5, 0, 4));
  assert.ok(!hits(13, -5, 0, 3.9));
  assert.ok(!hits(13, -5, 0, 0));
  assert.ok(!hits(13, -5, 0, 8, -.5));
  assert.ok(!hits(13, -5, 0, 8, 2));
});
