export const TILE = 64;
export const CITY_EDGE = 512;
export const CHUNK = TILE * 2;
export const COAST = 449;

export const districts = {
  reef: { name: 'Glassreef Strand', kind: 'Oceanfront', colors: [0xffae9f, 0xa3dbcc, 0xf6db92, 0xf5ead9, 0xe6a9c1] },
  prism: { name: 'Prism Key', kind: 'City Center', colors: [0x5192a0, 0x839eae, 0xd8af95, 0xe9d6b8, 0x718b9b] },
  ember: { name: 'Emberhook Yards', kind: 'Industrial Port', colors: [0xaa7460, 0xe6ac65, 0x647e84, 0xb3aba6, 0x759684] },
  lago: { name: 'Lagoverde', kind: 'Garden District', colors: [0xe0aa79, 0xeac99b, 0xaac393, 0xb9cbce, 0xeabcad] },
} as const;

export type District = keyof typeof districts;

export function districtAt(x: number, z: number): District {
  if (x >= 256) return 'reef';
  if (z >= 192) return 'ember';
  if (x < -128) return 'lago';
  return 'prism';
}

const avenues = [
  'Sawleaf Ave', 'Pelican Cut', 'Marigold Way', 'Saltbrush Ave', 'Sunwake Blvd',
  'Prism Ave', 'Moon Shell Ave', 'Blue Heron Way', 'Mirage Ave', 'Tern Crossing',
  'Saffron Blvd', 'Sea Glass Ave', 'Coral Bell Ave', 'Daybreak Blvd', 'Glassreef Promenade',
];
const streets = [
  'Loquat St', 'Plover St', 'Copper Fern Dr', 'Kite St', 'Lemonwood Ln',
  'Dune Fern St', 'Saltlight Dr', 'Rosette St', 'Palm Lantern Dr', 'Egret St',
  'Gullwing Dr', 'Mangrove St', 'Spindrift Dr', 'Cargo Row', 'Emberhook Way', 'Keel St',
];

export function streetAt(x: number, z: number): string {
  if (x >= 422) return x >= COAST ? 'Glassreef Beach' : 'Tidewalk';
  const gridX = x + CITY_EDGE - 6;
  const gridZ = z + CITY_EDGE - 6;
  const col = Math.round(gridX / TILE);
  const row = Math.round(gridZ / TILE);
  return Math.abs(gridX - col * TILE) < Math.abs(gridZ - row * TILE)
    ? avenues[Math.min(avenues.length - 1, Math.max(0, col))]
    : streets[Math.min(streets.length - 1, Math.max(0, row))];
}

export function northUpBearing(x: number, z: number) {
  return Math.atan2(x, -z);
}

export function chunkWindow(x: number, z: number, radius = 2): [number, number][] {
  const col = Math.floor(x / CHUNK);
  const row = Math.floor(z / CHUNK);
  const extent = CITY_EDGE / CHUNK;
  const result: [number, number][] = [];
  for (let i = Math.max(-extent, col - radius); i <= Math.min(extent - 1, col + radius); i++) {
    for (let j = Math.max(-extent, row - radius); j <= Math.min(extent - 1, row + radius); j++) result.push([i, j]);
  }
  return result;
}

export function timeOfDay(hour: number) {
  const phase = ((hour % 24) + 24) % 24;
  const sunlight = Math.max(0, Math.sin(((phase - 6) / 12) * Math.PI));
  const twilight = Math.max(0, 1 - Math.min(Math.abs(phase - 6), Math.abs(phase - 18)) / 2.1);
  return { phase, sunlight, twilight };
}
