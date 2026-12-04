import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Box3 } from 'three';
import { airport, airportContains, airportCutsRoad, airportTile, helipads, padOnTile } from './aviation-sites.ts';
import { pier } from './boat.ts';
import { City } from './city.ts';
import { CITY_EDGE, COAST, TILE } from './districts.ts';
import { LaneGraph } from './lanes.ts';

test('the airfield reserves three inland tiles and removes only the roads across its runway', () => {
  for (let i = 0; i < 3; i++) assert.equal(airportTile(airport.x + i * TILE, airport.z), true);
  assert.equal(airportTile(airport.x + 3 * TILE, airport.z), false);
  assert.equal(airportContains(airport.x + 1, airport.z + TILE + 1), false);
  const graph = new LaneGraph(CITY_EDGE, TILE, 390, airportCutsRoad);
  const baseline = new LaneGraph(CITY_EDGE, TILE, 390);
  assert.equal(graph.lanes.length, baseline.lanes.length - 4);
  assert.ok(graph.lanes.some(({ from, to }) => from.x === airport.x + 6 && to.x === airport.x + 6
    && from.z === airport.z + 6 && to.z === airport.z + TILE + 6));
});

test('streamed scenery has an unobstructed runway and a level ground pad at every helicopter spawn', () => {
  const city = new City();
  const { runway } = airport;
  city.update(runway.x + runway.w / 2, runway.z, 0, 1);
  const solids = () => [...city.collisionChunks().values()].flatMap(chunk => chunk.solids);
  assert.ok(solids().some(box => airportContains(box.x, box.z) && box.h === 8));
  assert.ok(!solids().some(({ x, z, w, d }) => x + w / 2 > runway.x && x - w / 2 < runway.x + runway.w
    && Math.abs(z - runway.z) < (d + runway.d) / 2));
  for (const pad of helipads) {
    assert.equal(padOnTile(Math.floor(pad.x / TILE) * TILE, Math.floor(pad.z / TILE) * TILE), pad);
    city.update(pad.x, pad.z, 0, 1);
    const onPad = solids().filter(box => Math.abs(box.x - pad.x) < box.w / 2 && Math.abs(box.z - pad.z) < box.d / 2);
    assert.equal(onPad.length, 1);
    assert.equal(onPad[0].w, 21);
    assert.ok(onPad[0].y + onPad[0].h / 2 < .1);
  }
});

test('the airfield and full landing pads are inland from both the coast and Sunwake Pier', () => {
  const coastwardLimit = Math.min(COAST, pier.start);
  assert.ok(airport.x + airport.tiles * TILE < coastwardLimit);
  for (const pad of helipads) assert.ok(pad.x + 21 / 2 < coastwardLimit, pad.name);
});

test('the visual-only parked plane streams with its apron', () => {
  const city = new City();
  const findPlane = () => [...city.collisionChunks().values()].flatMap(chunk => chunk.group.children)
    .find(object => object.position.x === 311 && object.position.z === -490);
  city.update(311, -490, 0, 1);
  const plane = findPlane();
  assert.ok(plane);
  const bounds = new Box3().setFromObject(plane);
  assert.ok(bounds.max.x - bounds.min.x > 8);
  assert.ok(bounds.min.y >= 0 && bounds.min.y < .05);
  city.update(0, 0, 0, 1);
  assert.equal(findPlane(), undefined);
  city.update(311, -490, 0, 1);
  assert.equal(findPlane().children[0].geometry, plane.children[0].geometry);
});
