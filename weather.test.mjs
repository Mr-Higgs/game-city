import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { afternoonStorm, DRY_MINUTES, duskLights, gameHoursPerSecond, streetDensity, STORM_BUILD_MINUTES, Weather, weatherAt } from './weather.ts';

const advance = (weather, hour, minutes) => {
  for (let i = 0; i < 20; i++) weather.update(hour, 0, minutes / (60 * gameHoursPerSecond * 20));
};

test('local time selects clear, humid haze, a daily afternoon storm and night fog', () => {
  const { start, end } = afternoonStorm(0);
  assert.deepEqual([7, 12, start, end, 22, 2].map(hour => weatherAt(hour, 0)),
    ['clear', 'haze', 'storm', 'haze', 'nightFog', 'nightFog']);
  assert.notEqual(afternoonStorm(0).start, afternoonStorm(1).start);
});

test('storms build gradually, saturate pavement, and leave it wet for ten in-game minutes', () => {
  const storm = new Weather();
  const { start, end } = afternoonStorm(0);
  advance(storm, start, 1);
  assert.ok(storm.storm > 0 && storm.storm < .5);
  assert.ok(storm.rain > 0 && storm.rain < .1);
  advance(storm, start, STORM_BUILD_MINUTES - 1);
  assert.ok(storm.rain > .999);
  advance(storm, start, 4);
  assert.equal(storm.wetness, 1);
  advance(storm, end, 1);
  assert.equal(storm.rain, 0);
  assert.ok(storm.wetness > .94);
  advance(storm, end, DRY_MINUTES / 2);
  assert.ok(storm.wetness > .44 && storm.wetness < .51);
  advance(storm, end, DRY_MINUTES / 2);
  assert.equal(storm.wetness, 0);
});

test('debug override cycles through all weather modes and returns to automatic', () => {
  const weather = new Weather();
  const modes = [];
  for (let i = 0; i < 5; i++) {
    weather.cycle();
    modes.push(weather.update(12, 0, 0).mode);
  }
  assert.deepEqual(modes, ['clear', 'haze', 'storm', 'nightFog', 'haze']);
  assert.equal(weather.override, null);
});

test('lights warm up at dusk and clock density drops overnight', () => {
  assert.equal(duskLights(12), 0);
  assert.ok(duskLights(18) > .5 && duskLights(18) < 1);
  assert.equal(duskLights(22), 1);
  assert.equal(duskLights(1), 1);
  assert.equal(duskLights(8), 0);
  assert.ok(streetDensity(8).traffic > streetDensity(13).traffic);
  assert.ok(streetDensity(17.5).crowd > streetDensity(13).crowd);
  assert.ok(streetDensity(13).crowd > streetDensity(2).crowd);
});
