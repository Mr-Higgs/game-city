import { CITY_EDGE, TILE } from './districts.ts';

export const airport = {
  name: 'Sunwake Airfield',
  x: 192, z: -CITY_EDGE, tiles: 3,
  runway: { x: 208, z: -475, w: 165, d: 16 },
};

export const helipads = [
  { name: 'Airfield Apron', x: 229, z: -494, yaw: Math.PI / 2, color: 0xe7a247 },
  { name: 'Glassreef Landing', x: 407, z: -97, yaw: -2.77, color: 0xee785b },
  { name: 'Prism Landing', x: 34, z: -28, yaw: 0, color: 0x65b6c5 },
  { name: 'Lagoverde Landing', x: -220, z: 163, yaw: Math.PI / 2, color: 0xf0cd79 },
] as const;

export function airportTile(x: number, z: number) {
  return z === airport.z && x >= airport.x && x < airport.x + airport.tiles * TILE;
}

export function airportContains(x: number, z: number) {
  return airportTile(Math.floor(x / TILE) * TILE, Math.floor(z / TILE) * TILE);
}

export function airportCutsRoad(x: number, z: number, nextX: number, nextZ: number) {
  return x === nextX && x >= airport.x + TILE && x < airport.x + airport.tiles * TILE
    && Math.min(z, nextZ) === airport.z + 6 && Math.abs(nextZ - z) === TILE;
}

export function padOnTile(x: number, z: number) {
  return helipads.find(pad => pad.x >= x && pad.x < x + TILE && pad.z >= z && pad.z < z + TILE);
}
