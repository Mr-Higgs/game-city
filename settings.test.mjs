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

test('reset restores only default bindings, including both sides of a swap', () => {
  const settings = new Settings();
  settings.quality = 'performance';
  settings.audio = false;
  settings.bind('vehicle', 'KeyW');
  settings.bind('jump', 'ArrowUp');
  assert.equal(settings.actionForKey('KeyW'), 'vehicle');

  settings.resetKeys();

  assert.deepEqual(settings.keys, new Settings().keys);
  assert.equal(settings.actionForKey('KeyW'), 'forward');
  assert.equal(settings.actionForKey('ArrowUp'), undefined);
  assert.equal(settings.quality, 'performance');
  assert.equal(settings.audio, false);
});
