import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { minimapWaypoint } from './minimap.ts';

test('a distant waypoint stays above the district label and keeps its bearing', () => {
  assert.deepEqual(minimapWaypoint({ x: 50, z: 100 }, 192, 23, 11), { x: 127, y: 158 });
  assert.deepEqual(minimapWaypoint({ x: 50, z: -100 }, 192, 23, 11), { x: 138.5, y: 11 });
  assert.deepEqual(minimapWaypoint({ x: 12, z: 16 }, 192, 23, 11), { x: 108, y: 112 });
});
