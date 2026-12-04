import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { qualityLevels, Settings } from './settings.ts';
import { gradeAt } from './render-look.ts';
import { canRenderHalfFloat, rendererChoice } from './renderer-choice.ts';
import { reflectionStrength } from './render-reflections.ts';
import { MeshPhysicalMaterial, MeshStandardMaterial } from 'three';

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

test('graphics presets default to High and migrate the legacy names', () => {
  const settings = new Settings();
  assert.equal(settings.quality, 'high');
  for (const [saved, expected] of [['performance', 'low'], ['balanced', 'medium'], ['high', 'high']]) {
    settings.restore(JSON.stringify({ quality: saved }));
    assert.equal(settings.quality, expected);
  }
  assert.deepEqual(Object.values(qualityLevels).map(({ cascades, shadowSize, npcCap, textureCap }) =>
    [cascades, shadowSize, npcCap, textureCap]), [[1, 1024, 30, 512], [2, 2048, 60, 1024], [3, 2048, 100, 2048], [3, 4096, 150, 2048]]);
});

test('renderer query overrides the rollout default only for supported backends', () => {
  assert.equal(rendererChoice(''), 'webgl');
  assert.equal(rendererChoice('?renderer=webgpu'), 'webgpu');
  assert.equal(rendererChoice('?renderer=webgl', 'webgpu'), 'webgl');
  assert.equal(rendererChoice('?renderer=unknown', 'webgpu'), 'webgpu');
});

test('WebGL node fallback checks framebuffer completeness and restores bindings', () => {
  const bindings = new Map([[1, 'previous framebuffer'], [2, 'previous renderbuffer']]);
  const disposed = [];
  let extension = false, status = 0;
  const gl = {
    DRAW_FRAMEBUFFER: 1, DRAW_FRAMEBUFFER_BINDING: 1, RENDERBUFFER: 2, RENDERBUFFER_BINDING: 2,
    RGBA16F: 3, COLOR_ATTACHMENT0: 4, FRAMEBUFFER_COMPLETE: 5,
    getExtension: name => extension && name === 'EXT_color_buffer_half_float',
    getParameter: key => bindings.get(key),
    createFramebuffer: () => 'probe framebuffer', createRenderbuffer: () => 'probe renderbuffer',
    bindFramebuffer: (target, value) => bindings.set(target, value),
    bindRenderbuffer: (target, value) => bindings.set(target, value),
    renderbufferStorage: () => {}, framebufferRenderbuffer: () => {},
    checkFramebufferStatus: () => status,
    deleteRenderbuffer: buffer => disposed.push(buffer), deleteFramebuffer: buffer => disposed.push(buffer),
  };
  assert.equal(canRenderHalfFloat(gl), false);
  assert.deepEqual(disposed, []);
  extension = true;
  assert.equal(canRenderHalfFloat(gl), false);
  assert.deepEqual([...bindings.values()], ['previous framebuffer', 'previous renderbuffer']);
  assert.deepEqual(disposed, ['probe renderbuffer', 'probe framebuffer']);
  status = gl.FRAMEBUFFER_COMPLETE;
  assert.equal(canRenderHalfFloat(gl), true);
});

test('shared reflection mask selects wet asphalt or opaque glossy surfaces', () => {
  const road = new MeshStandardMaterial({ name: 'road' });
  const paint = new MeshStandardMaterial({ name: 'paint' });
  const coat = new MeshPhysicalMaterial({ clearcoat: .7, roughness: .2 });
  assert.equal(reflectionStrength(road, .08, true), 0);
  assert.equal(reflectionStrength(road, .75, true), .75 * .8);
  assert.equal(reflectionStrength(paint, .75, true), 0);
  assert.equal(reflectionStrength(coat, 0, true), 0);
  assert.equal(reflectionStrength(coat, 0, false), 1);
  coat.transparent = true;
  assert.equal(reflectionStrength(coat, 0, false), 0);
});

test('effect options restore safely and selecting a preset resets overrides', () => {
  const settings = new Settings();
  settings.restore('{"quality":"ultra","effects":{"ao":"off","fog":"high","grain":false,"unknown":"low"}}');
  assert.deepEqual(settings.effects, { ao: 'off', fog: 'high' });
  assert.equal(settings.effect('ao'), 'off');
  assert.equal(settings.effect('reflections'), 'high');
  settings.selectQuality('medium');
  assert.deepEqual(settings.effects, {});
  assert.equal(settings.effect('ao'), 'low');
  assert.equal(settings.effect('reflections'), 'off');
});

test('grading blends through dawn, noon, golden hour and back into night', () => {
  assert.deepEqual([6, 12, 18, 22].map(hour => gradeAt(hour).to), [1, 2, 3, 0]);
  assert.deepEqual(gradeAt(9), { from: 1, to: 2, mix: .5 });
  assert.deepEqual(gradeAt(24), gradeAt(0));
});

test('High defaults to wet-road reflections and persists weather and ambience options', () => {
  const settings = new Settings();
  assert.equal(qualityLevels.high.reflections, 'wet');
  assert.equal(settings.effect('reflections'), 'low');
  assert.equal(settings.keys.weather, 'KeyY');
  settings.restore('{"weatherEffects":false,"ambience":false,"keys":{"weather":"KeyU"}}');
  assert.equal(settings.weatherEffects, false);
  assert.equal(settings.ambience, false);
  assert.equal(settings.keys.weather, 'KeyU');
});
