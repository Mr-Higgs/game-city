import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { dopplerPitch, engineRpm, GameAudio } from './audio.ts';

test('pass-by pitch rises on approach and drops on recession', () => {
  assert.ok(dopplerPitch(15) > 1);
  assert.equal(dopplerPitch(0), 1);
  assert.ok(dopplerPitch(-15) < 1);
});

test('synthetic RPM responds to engine load and falls at an upshift', () => {
  assert.ok(engineRpm(5, 1) > engineRpm(5, 0));
  assert.ok(engineRpm(8.9, 1) > engineRpm(9.1, 1));
});

function audioFixture() {
  const param = () => ({ value: 0, setTargetAtTime(value) { this.value = value; } });
  const tone = () => ({ sound: { frequency: param() }, level: param() });
  const noise = () => ({ filter: { frequency: param() }, level: param() });
  const audio = new GameAudio();
  Object.assign(audio, {
    context: { currentTime: 0 }, engine: [tone(), tone(), tone()], pass: tone(), pan: { pan: param() }, tire: noise(),
    surf: noise(), traffic: noise(), rain: noise(), insects: tone(),
  });
  return audio;
}

test('city ambience and sound effects are independently enabled', () => {
  const audio = audioFixture();
  const ambience = { coast: 1, urban: 1, night: 1, rain: 1, seconds: 0 };
  let resumed = false;
  audio.context.state = 'suspended';
  audio.context.resume = async () => { resumed = true; };
  audio.enabled = false;
  audio.unlock();
  assert.equal(resumed, true);
  audio.update(true, 10, 1, 1, ambience);
  assert.equal(audio.engine[0].level.value, 0);
  assert.ok(audio.surf.level.value > 0);
  assert.ok(audio.rain.level.value > 0);
  audio.enabled = true;
  audio.ambienceEnabled = false;
  audio.update(true, 10, 1, 1, ambience);
  assert.ok(audio.engine[0].level.value > 0);
  assert.equal(audio.surf.level.value, 0);
  assert.equal(audio.rain.level.value, 0);
});

test('passing traffic fades with vertical distance and is silent above the audible range', () => {
  const audio = audioFixture();
  const ambience = { coast: 0, urban: 0, night: 0, rain: 0, seconds: 0 };
  const gainAt = height => {
    audio.samplePassingCar(10, -height, 0, 8, 0, 0, 0, 0, 1, 0, 0);
    audio.update(false, 0, 0, 0, ambience);
    return audio.pass.level.value;
  };
  const street = gainAt(0);
  const lowFlight = gainAt(30);
  assert.ok(street > lowFlight && lowFlight > 0);
  assert.equal(gainAt(52), 0);
});
