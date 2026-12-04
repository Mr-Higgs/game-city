import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Settings } from './settings.ts';

test('rebinds by swapping conflicting actions and reserves menu navigation keys', () => {
  const settings = new Settings();
  assert.equal(settings.bind('vehicle', 'KeyW'), true);
  assert.equal(settings.keys.vehicle, 'KeyW');
  assert.equal(settings.keys.forward, 'KeyF');
  assert.equal(settings.bind('vehicle', 'Escape'), false);
});

test('restores persisted settings and ignores malformed values', () => {
  const settings = new Settings();
  settings.quality = 'high';
  settings.audio = false;
  settings.bind('vehicle', 'KeyJ');
  const restored = new Settings();
  restored.restore(JSON.stringify(settings));
  assert.deepEqual(restored, settings);
  restored.restore('{');
  restored.restore('{"quality":"unknown","audio":1,"keys":{"time":"Escape"}}');
  assert.deepEqual(restored, settings);
});
