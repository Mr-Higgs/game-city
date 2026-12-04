import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { dopplerPitch, engineRpm } from './audio.ts';

test('pass-by pitch rises on approach and drops on recession', () => {
  assert.ok(dopplerPitch(15) > 1);
  assert.equal(dopplerPitch(0), 1);
  assert.ok(dopplerPitch(-15) < 1);
});

test('synthetic RPM responds to engine load and falls at an upshift', () => {
  assert.ok(engineRpm(5, 1) > engineRpm(5, 0));
  assert.ok(engineRpm(8.9, 1) > engineRpm(9.1, 1));
});
