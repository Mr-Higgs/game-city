import type { Surface } from './city.ts';
import { airport, padOnTile } from './aviation-sites.ts';
import { TILE } from './districts.ts';

type Stamps = {
  box: (tint: number, x: number, y: number, z: number, w: number, h: number, d: number, detail?: boolean, surface?: Surface) => void;
  solid: (tint: number, x: number, y: number, z: number, w: number, h: number, d: number, surface?: Surface) => void;
  add: (shape: 'round' | 'trunk' | 'peak', tint: number, x: number, y: number, z: number, w: number, h: number,
    d: number, detail?: boolean, turn?: number, tilt?: number, surface?: Surface) => void;
};
const road = 0x3b4146;
const tarmac = 0x313a40;
const chalk = 0xf4ecd8;
const amber = 0xeab44f;

export function landingPad(s: Stamps, x: number, z: number) {
  s.solid(tarmac, x, .045, z, 21, .08, 21, 'asphalt');
  for (const edge of [-9.5, 9.5]) {
    s.box(amber, x + edge, .094, z, .26, .016, 19.25, false, 'concrete');
    s.box(amber, x, .094, z + edge, 19.25, .016, .26, false, 'concrete');
    for (const end of [-9.5, 0, 9.5]) s.box(0xb5fff2, x + edge, .17, z + end, .36, .2, .36, false, 'glow');
  }
  for (const side of [-2.25, 2.25]) s.box(chalk, x + side, .095, z, .9, .018, 6.8, false, 'concrete');
  s.box(chalk, x, .096, z, 4.5, .018, .9, false, 'concrete');
}

export function airportScenery(s: Stamps, x: number, z: number) {
  const runway = airport.runway;
  const strip = (color: number, left: number, right: number, centerZ: number, depth: number, y: number, surface: Surface = 'asphalt') => {
    const start = Math.max(x, left), end = Math.min(x + TILE, right);
    if (start < end) s.box(color, (start + end) / 2, y, centerZ, end - start, .02, depth, false, surface);
  };
  s.box(0x6f875e, x + 32, -.025, z + 32, TILE, .04, TILE, false, 'grass');
  s.box(road, x + 32, -.01, z + 6, TILE, .02, 12, false, 'asphalt');
  if (x === airport.x) s.box(road, x + 6, -.01, z + 38, 12, .02, 52, false, 'asphalt');
  s.box(chalk, x + 32, .009, z + 6, 5, .017, .22, false, 'concrete');
  strip(tarmac, runway.x, runway.x + runway.w, runway.z, runway.d, .018, 'asphalt');
  strip(0x525a5e, 250, 374, -490, 22, .016, 'concrete');
  strip(0x525a5e, 225, 374, -484, 5, .017, 'concrete');
  strip(amber, 243, 371, -484, .2, .029, 'concrete');
  for (const edge of [-7.3, 7.3]) strip(chalk, runway.x + 2, runway.x + runway.w - 2, runway.z + edge, .2, .031, 'concrete');
  for (let dash = runway.x + 14; dash < runway.x + runway.w - 10; dash += 12) {
    strip(chalk, dash, dash + 6, runway.z, .32, .031, 'concrete');
    if (dash >= x && dash < x + TILE) for (const side of [-1, 1]) {
      s.box(0xe7f6ff, dash, .12, runway.z + side * 8.45, .22, .2, .22, false, 'glow');
    }
  }
  for (const end of [runway.x + 4, runway.x + runway.w - 4]) {
    for (let i = -3; i <= 3; i++) strip(chalk, end - 1.5, end + 1.5, runway.z + i * 1.55, .52, .032, 'concrete');
  }

  const pad = padOnTile(x, z);
  if (pad) landingPad(s, pad.x, pad.z);
  if (x === airport.x + TILE) {
    s.solid(0xe4d7bd, 278, 1.7, -495, 27, 3.4, 9, 'solid');
    s.box(0x60888e, 278, 2.05, -490.45, 24, 1.15, .14, false, 'glass');
    s.box(0x36626e, 278, 3.48, -494, 29, .35, 12, false, 'metal');
    for (let i = 0; i < 5; i++) s.box(0xf1e5d4, 268 + i * 5, 2, -490.34, .14, 1.45, .13, true, 'metal');
    s.solid(0xcdc3ad, 300, 4, -494, 3.6, 8, 3.6, 'concrete');
    s.solid(0x53737b, 300, 8.65, -494, 5.3, 1.8, 5.3, 'metal');
    s.box(0x86b3bb, 300, 8.87, -491.31, 5.1, .98, .14, false, 'glass');
    s.box(0x30434c, 300, 9.64, -494, 5.8, .35, 5.8, false, 'metal');
    s.box(0xfb8e62, 300, 10.2, -494, .26, .78, .26, false, 'glow');
    s.add('round', 0xe9ede2, 311, .94, -490, 1.2, 1.15, 5.9, false, 0, 0, 'metal');
    s.box(0xebe5cf, 311, .94, -490.1, 7.8, .16, 1.24, false, 'metal');
    s.add('round', 0x527886, 311, 1.48, -490, .84, .57, 1.96, false, 0, 0, 'glass');
    s.box(0xd3674f, 311, 1.34, -492.76, .23, 1.14, .71, false, 'metal');
    s.box(0xe9ede2, 311, 1.02, -492.74, 2.5, .12, .62, false, 'metal');
    s.box(0x3b4347, 311, 1.03, -486.51, 1.48, .14, .16, false, 'metal');
    for (const side of [-1, 1]) s.add('round', 0x313739, 311 + side * .7, .23, -489.3, .28, .43, .48, false, 0, 0, 'asphalt');
  }
  if (x === airport.x + 2 * TILE) {
    s.solid(0x9aaba4, 349, 2.4, -494, 30, 4.8, 10, 'metal');
    s.box(0x465a5e, 349, 2.15, -488.95, 23, 4.25, .15, false, 'metal');
    s.box(0xd8bd90, 349, 4.88, -494, 31, .36, 11, false, 'metal');
    for (let i = -4; i <= 4; i++) s.box(0x708582, 349 + i * 2.6, 2.1, -488.83, .13, 4, .12, true, 'metal');
    s.add('trunk', 0xb8b8a6, 378, 2.6, -485, .24, 5.2, .24, false, 0, 0, 'metal');
    s.add('trunk', 0xe68a58, 376.65, 4.94, -485, .92, 2.7, .92, false, 0, -1.34, 'solid');
    s.add('trunk', chalk, 376.28, 4.86, -485, .81, .31, .81, false, 0, -1.34, 'solid');
  }
}
