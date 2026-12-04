import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { MissionBook, missions } from './missions.ts';

test('delivery starts near dispatch and passes or fails at the deadline', () => {
  const book = new MissionBook();
  const { start, route, seconds, id } = missions[0];
  assert.equal(book.start({ x: 0, z: 0 }), false);
  assert.equal(book.start(start), true);
  assert.equal(book.select(missions[1].id), false);
  book.step(1, route[0], false, 0, false);
  assert.equal(book.phase, 'passed');
  book.select(id);
  book.start(start);
  book.step(seconds, start, false, 0, false);
  assert.equal(book.phase, 'failed');
});

test('the getaway requires zero heat and fails on detention', () => {
  const book = new MissionBook();
  book.select(missions[1].id);
  book.start(book.selected.start);
  book.step(1, book.selected.start, true, 2, false);
  assert.equal(book.phase, 'active');
  book.step(1, book.selected.start, true, 0, false);
  assert.equal(book.phase, 'passed');
  book.select(missions[1].id);
  book.start(book.selected.start);
  book.step(1, book.selected.start, true, 1, true);
  assert.equal(book.phase, 'failed');
});

test('the race requires a vehicle and gates in order', () => {
  const book = new MissionBook();
  book.select(missions[2].id);
  const { start } = book.selected;
  assert.equal(book.startStatus(start, false), 'needs-car');
  assert.equal(book.start(start, false), false);
  assert.equal(book.remaining, 0);
  assert.equal(book.target, start);
  assert.equal(book.startStatus(start, true), 'ready');
  assert.equal(book.start(start, true), true);
  const { route } = book.selected;
  book.step(1, route[0], false, 0, false);
  book.step(1, route[1], true, 0, false);
  assert.equal(book.target, route[0]);
  for (const gate of route) book.step(1, gate, true, 0, false);
  assert.equal(book.phase, 'passed');
});
