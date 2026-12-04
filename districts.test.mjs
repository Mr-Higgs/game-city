import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CHUNK, CITY_EDGE, chunkWindow, districtAt, northUpBearing, streetAt, timeOfDay } from './districts.ts';

test('the city map assigns four original districts and distinguishes the beach', () => {
  assert.equal(districtAt(400, -100), 'reef');
  assert.equal(districtAt(0, -100), 'prism');
  assert.equal(districtAt(80, 280), 'ember');
  assert.equal(districtAt(-280, -100), 'lago');
  assert.equal(streetAt(435, 0), 'Tidewalk');
  assert.equal(streetAt(452, 0), 'Glassreef Beach');
  assert.equal(streetAt(405, -185), 'Dune Fern St');
});

test('streaming follows the anchor and clips to the city boundary', () => {
  const before = chunkWindow(CHUNK - 1, 0);
  const after = chunkWindow(CHUNK + 1, 0);
  assert.equal(before.length, 25);
  assert.equal(after.length, 25);
  assert.ok(before.some(([x]) => x === -2));
  assert.ok(after.every(([x]) => x !== -2));
  assert.ok(after.some(([x]) => x === 3));
  assert.equal(chunkWindow(CITY_EDGE - 1, CITY_EDGE - 1).length, 9);
});

test('the north-up map points west for westbound movement and northwest for the survey view', () => {
  assert.equal(northUpBearing(0, -1), 0);
  assert.equal(northUpBearing(1, 0), Math.PI / 2);
  assert.equal(northUpBearing(-1, 0), -Math.PI / 2);
  assert.equal(northUpBearing(0, 1), Math.PI);
  assert.equal(northUpBearing(-1, -1), -Math.PI / 4);
});

test('light cycles through noon, sunset, and night across midnight', () => {
  assert.equal(timeOfDay(12).sunlight, 1);
  assert.equal(timeOfDay(18).twilight, 1);
  assert.equal(timeOfDay(23).sunlight, 0);
  assert.deepEqual(timeOfDay(25), timeOfDay(1));
});
